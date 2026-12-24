import os
import json
import base64
import shutil
import tempfile
from datetime import date, datetime, timedelta
from typing import Any, Dict, List, Optional

from fastapi import Depends, FastAPI, File, HTTPException, Query, Request, Response, UploadFile
from fastapi.middleware.cors import CORSMiddleware
from fastapi.staticfiles import StaticFiles
from pydantic import BaseModel

from auth import (
    authenticate_credentials,
    build_role_scope_where,
    can_access_trap,
    create_jwt,
    get_current_user,
    get_optional_user,
    require_overall_admin,
)
from db import (
    ALL_DISTRICTS,
    ALL_STATES,
    DATA_DIR,
    DISTRICT_TO_STATE,
    DISTRICTS_BY_STATE,
    execute,
    fetch_all,
    fetch_one,
    get_conn,
    hash_password,
    init_db,
    is_postgres,
)
from etl import (
    ETL_CONSECUTIVE_DAYS,
    ETL_DAILY_THRESHOLD,
    IST,
    build_hourly_series,
    build_monthly_series,
    build_weekly_series,
    compute_sticky_delta,
    evaluate_etl_binary,
    get_consecutive_days_above_threshold,
    get_ist_now,
    get_trap_day,
    get_trap_hour_index,
)
from yolo_detector import detector

BASE_DIR = os.path.dirname(os.path.abspath(__file__))
UPLOADS_DIR = os.getenv("UPLOADS_DIR", os.path.join(BASE_DIR, "uploads"))
LOG_PATH = os.path.join(DATA_DIR, "incoming_raw.log")
os.makedirs(UPLOADS_DIR, exist_ok=True)
os.makedirs(DATA_DIR, exist_ok=True)

PRIMARY_TRAP_ID = "IMAI036CICRH0120"

app = FastAPI(
    title="ICAR-CICR AI Smart Trap Platform API",
    description="PostgreSQL + YOLO11m ONNX Pink Bollworm Detection + 6AM-6AM ETL + RBAC",
    version="2.0.0",
)

app.add_middleware(
    CORSMiddleware,
    allow_origins=["*"],
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)

app.mount("/uploads", StaticFiles(directory=UPLOADS_DIR), name="uploads")

init_db()


def log_raw_request(source: str, query: str, headers: dict, body_preview: str) -> None:
    try:
        with open(LOG_PATH, "a", encoding="utf-8") as f:
            t = get_ist_now().strftime("%Y-%m-%d %H:%M:%S")
            f.write(f"[{t}] [{source}] Query: {query} | Headers: {json.dumps(headers)} | Body: {body_preview}\n")
    except Exception:
        pass


def _parse_float_opt(val: Any) -> Optional[float]:
    if val is None or str(val).strip() == "":
        return None
    try:
        return float(val)
    except (ValueError, TypeError):
        return None


def _parse_int_opt(val: Any) -> Optional[int]:
    if val is None or str(val).strip() == "":
        return None
    try:
        return int(val)
    except (ValueError, TypeError):
        return None


def _load_daily_counts_for_trap(conn, trap_id: str) -> Dict[date, int]:
    rows = fetch_all(
        conn,
        """
        SELECT trap_day, COALESCE(SUM(net_new_moths), 0) AS total_new
        FROM trap_captures
        WHERE trap_id = %s
        GROUP BY trap_day
        ORDER BY trap_day ASC
        """,
        (trap_id,),
    )
    out: Dict[date, int] = {}
    for r in rows:
        try:
            d = date.fromisoformat(str(r["trap_day"])[:10])
            out[d] = int(r["total_new"] or 0)
        except Exception:
            continue
    return out


def _load_4day_sheet_summary(
    conn,
    trap_id: str,
    ref_day: date,
    daily_counts: Dict[date, int],
) -> Dict[str, Any]:
    """
    Build the exact 4-day cumulative sheet readings (d-3, d-2, d-1, d)
    paired with the 3 consecutive daily differences (d-2, d-1, d) used for ETL.

    Example matching the ICAR-CICR reference note:
      4-Day Sheet Count : 10 / 18 / 28 / 38
      3-Day ETL Diff    :  8 / 10 / 10
      ETL Status        : Reached
    """
    start_day = ref_day - timedelta(days=3)
    # Grab latest batch_max_after per day (and the most recent reading before start_day for carry-forward)
    prior_row = fetch_one(
        conn,
        """
        SELECT batch_id, batch_max_after
        FROM trap_captures
        WHERE trap_id = %s AND trap_day < %s
        ORDER BY trap_day DESC, id DESC
        LIMIT 1
        """,
        (trap_id, start_day.isoformat()),
    )
    rows = fetch_all(
        conn,
        """
        SELECT trap_day, batch_id, batch_max_after, raw_yolo_count
        FROM trap_captures
        WHERE trap_id = %s AND trap_day >= %s AND trap_day <= %s
        ORDER BY trap_day ASC, id ASC
        """,
        (trap_id, start_day.isoformat(), ref_day.isoformat()),
    )

    latest_by_day: Dict[date, int] = {}
    for r in rows:
        try:
            d = date.fromisoformat(str(r["trap_day"])[:10])
            # batch_max_after is monotonic high-water mark inside a batch (ignores glare dips)
            val = r.get("batch_max_after")
            if val is None:
                val = r.get("raw_yolo_count") or 0
            latest_by_day[d] = int(val)
        except Exception:
            continue

    carry = int(prior_row["batch_max_after"] or 0) if prior_row and prior_row.get("batch_max_after") is not None else 0
    sheet_4days: List[int] = []
    sheet_4days_labels: List[str] = []
    for offset in (3, 2, 1, 0):
        d = ref_day - timedelta(days=offset)
        if d in latest_by_day:
            carry = latest_by_day[d]
        sheet_4days.append(carry)
        sheet_4days_labels.append(d.strftime("%d %b"))

    diff_3days = [
        int(daily_counts.get(ref_day - timedelta(days=2), 0)),
        int(daily_counts.get(ref_day - timedelta(days=1), 0)),
        int(daily_counts.get(ref_day, 0)),
    ]
    diff_3days_labels = [
        (ref_day - timedelta(days=2)).strftime("%d %b"),
        (ref_day - timedelta(days=1)).strftime("%d %b"),
        ref_day.strftime("%d %b"),
    ]

    return {
        "sheet_4days": sheet_4days,
        "sheet_4days_labels": sheet_4days_labels,
        "sheet_4days_str": " / ".join(str(x) for x in sheet_4days),
        "diff_3days": diff_3days,
        "diff_3days_labels": diff_3days_labels,
        "diff_3days_str": " / ".join(str(x) for x in diff_3days),
    }


def _refresh_trap_etl_summary(conn, trap_id: str, ref_day: Optional[date] = None) -> Dict[str, Any]:
    """Recalculate trap's current 6 AM -> 6 AM daily count and binary Reached/Not Reached ETL."""
    today_trap_day = ref_day or get_trap_day(get_ist_now())
    daily_counts = _load_daily_counts_for_trap(conn, trap_id)
    today_count = int(daily_counts.get(today_trap_day, 0))
    etl_status = evaluate_etl_binary(daily_counts, today_trap_day)
    streak = get_consecutive_days_above_threshold(daily_counts, today_trap_day)

    execute(
        conn,
        """
        UPDATE traps
        SET daily_moth_count = %s,
            moths = %s,
            etl_status = %s
        WHERE id = %s
        """,
        (today_count, today_count, etl_status, trap_id),
    )
    return {
        "trap_day": today_trap_day.isoformat(),
        "daily_moth_count": today_count,
        "etl_status": etl_status,
        "consecutive_days": streak,
        "daily_counts": daily_counts,
    }


def _record_capture_and_run_etl(
    conn,
    trap_id: str,
    captured_at_ist: datetime,
    raw_yolo_count: int,
    non_target_count: int = 0,
    image_rel_url: str = "",
    annotated_rel_url: str = "",
    detections: Optional[List[Dict[str, Any]]] = None,
    temp: float = 0.0,
    humidity: float = 0.0,
    pressure: float = 0.0,
    battery: float = 0.0,
) -> Dict[str, Any]:
    """Insert capture row (with associated weather snapshot) using anti-flicker high-water mark & refresh binary ETL."""
    trap = fetch_one(
        conn,
        "SELECT current_batch_id, current_batch_max FROM traps WHERE id = %s",
        (trap_id,),
    )
    batch_id = int(trap["current_batch_id"]) if trap and trap["current_batch_id"] is not None else 1
    prev_max = int(trap["current_batch_max"]) if trap and trap["current_batch_max"] is not None else 0

    # Check whether this batch already has at least 1 capture
    prior_in_batch = fetch_one(
        conn,
        "SELECT id FROM trap_captures WHERE trap_id = %s AND batch_id = %s LIMIT 1",
        (trap_id, batch_id),
    )
    is_new_batch = prior_in_batch is None
    net_new, new_batch_max = compute_sticky_delta(raw_yolo_count, prev_max, is_new_batch=is_new_batch)

    t_day = get_trap_day(captured_at_ist)
    t_hour_idx = get_trap_hour_index(captured_at_ist)

    execute(
        conn,
        """
        INSERT INTO trap_captures (
            trap_id, batch_id, captured_at, trap_day, ist_hour, trap_hour_index,
            raw_yolo_count, non_target_count, batch_max_after, net_new_moths,
            image_url, annotated_image_url, detections_json,
            temp, humidity, pressure, battery
        )
        VALUES (%s, %s, %s, %s, %s, %s, %s, %s, %s, %s, %s, %s, %s, %s, %s, %s, %s)
        """,
        (
            trap_id,
            batch_id,
            captured_at_ist.isoformat(),
            t_day.isoformat(),
            captured_at_ist.hour,
            t_hour_idx,
            int(raw_yolo_count),
            int(non_target_count),
            int(new_batch_max),
            int(net_new),
            image_rel_url,
            annotated_rel_url,
            json.dumps(detections or []),
            float(temp),
            float(humidity),
            float(pressure),
            float(battery),
        ),
    )

    execute(
        conn,
        """
        UPDATE traps
        SET current_batch_max = %s,
            raw_moth_count = %s,
            non_target_count = %s,
            image_url = CASE WHEN %s <> '' THEN %s ELSE image_url END,
            annotated_image_url = CASE WHEN %s <> '' THEN %s ELSE annotated_image_url END
        WHERE id = %s
        """,
        (
            int(new_batch_max),
            int(raw_yolo_count),
            int(non_target_count),
            image_rel_url,
            image_rel_url,
            annotated_rel_url,
            annotated_rel_url,
            trap_id,
        ),
    )

    summary = _refresh_trap_etl_summary(conn, trap_id, ref_day=t_day)
    summary.update({
        "batch_id": batch_id,
        "raw_yolo_count": int(raw_yolo_count),
        "non_target_count": int(non_target_count),
        "net_new_moths": int(net_new),
        "batch_max_after": int(new_batch_max),
    })
    return summary


# ===================== PYDANTIC SCHEMAS =====================
class LoginRequest(BaseModel):
    username: str
    password: str


class ChangePasswordRequest(BaseModel):
    current_password: str
    new_password: str


class StickyLinerRequest(BaseModel):
    notes: Optional[str] = ""


class TrapUpdateRequest(BaseModel):
    full_name: Optional[str] = None
    village: Optional[str] = None
    state: Optional[str] = None
    district: Optional[str] = None
    issue: Optional[str] = None
    status: Optional[str] = None


class TrapRegisterRequest(BaseModel):
    id: str
    full_name: Optional[str] = None
    village: Optional[str] = "Field Station"
    state: str
    district: str


# ===================== HEALTH & METADATA =====================
@app.get("/api/health")
def health_check():
    return {
        "status": "online",
        "service": "ICAR-CICR AI Smart Trap Platform API",
        "version": "2.0.0",
        "database": "PostgreSQL 16" if is_postgres() else "SQLite",
        "yolo": detector.status(),
        "etl_rule": f">={ETL_DAILY_THRESHOLD} moths/trap/day (6 AM -> Next 6 AM) for {ETL_CONSECUTIVE_DAYS} continuous days",
        "states_districts": DISTRICTS_BY_STATE,
        "time_ist": get_ist_now().isoformat(),
    }


@app.get("/api/geography")
def get_geography():
    return {
        "states": ALL_STATES,
        "districts": ALL_DISTRICTS,
        "districts_by_state": DISTRICTS_BY_STATE,
    }


# ===================== AUTHENTICATION & RBAC =====================
@app.post("/api/auth/login")
def login(payload: LoginRequest):
    user = authenticate_credentials(payload.username, payload.password)
    if not user:
        raise HTTPException(status_code=401, detail="Invalid username or password.")
    token = create_jwt(user)
    return {
        "status": "OK",
        "token": token,
        "user": user,
    }


@app.get("/api/auth/me")
def auth_me(user: Dict[str, Any] = Depends(get_current_user)):
    return {"user": user}


@app.post("/api/auth/change-password")
def change_password(
    payload: ChangePasswordRequest,
    user: Dict[str, Any] = Depends(get_current_user),
):
    if len(payload.new_password.strip()) < 6:
        raise HTTPException(status_code=400, detail="New password must be at least 6 characters.")
    verified = authenticate_credentials(user["username"], payload.current_password)
    if not verified:
        raise HTTPException(status_code=400, detail="Current password is incorrect.")
    with get_conn() as conn:
        execute(
            conn,
            "UPDATE users SET password_hash = %s WHERE username = %s",
            (hash_password(payload.new_password.strip()), user["username"]),
        )
    return {"status": "OK", "message": "Password updated successfully."}


@app.get("/api/users")
def list_users(admin: Dict[str, Any] = Depends(require_overall_admin)):
    with get_conn() as conn:
        rows = fetch_all(
            conn,
            "SELECT id, username, name, designation, department, role_level, state, district, jurisdiction FROM users ORDER BY role_level, state, district",
        )
    return {"count": len(rows), "users": rows}


# ===================== NATIVE IOT INGESTION (ESP8266 + PI ZERO) =====================
@app.api_route("/Mycamera.aspx", methods=["GET", "POST"])
@app.api_route("/CICRAIIO.aspx", methods=["GET", "POST"])
@app.api_route("/api/upload", methods=["GET", "POST"])
async def universal_trap_upload(request: Request):
    """
    Universal ingestion endpoint supporting:
    1. GET  /CICRAIIO.aspx  (ESP8266 v2.4 Pro weather telemetry)
    2. POST /Mycamera.aspx  (Raspberry Pi Zero photo -> auto YOLO11m ONNX -> 6AM-6AM ETL)
    3. POST /api/upload     (REST JSON / multipart upload)
    """
    now = get_ist_now()
    timestamp_str = now.strftime("%d-%m-%Y %H:%M:%S")
    file_timestamp = now.strftime("%Y%m%d_%H%M%S")

    qp = dict(request.query_params)
    qp_lower = {k.lower(): v for k, v in qp.items()}
    raw_query = str(request.url.query)

    trap_id = (
        qp.get("C")
        or qp.get("C&")
        or qp.get("")
        or qp_lower.get("sn")
        or qp_lower.get("trap_id")
        or qp_lower.get("id")
        or qp_lower.get("did")
        or qp_lower.get("device_sn")
        or qp_lower.get("deviceid")
    )

    if "C&=" in raw_query:
        try:
            val_after_c = raw_query.split("C&=", 1)[1].split("&", 1)[0]
            if val_after_c:
                trap_id = val_after_c
        except Exception:
            pass

    device_sn = qp_lower.get("device_sn") or qp_lower.get("sn") or trap_id
    temp = qp.get("C1") or qp_lower.get("c1") or qp_lower.get("temp") or qp_lower.get("temperature") or qp_lower.get("t")
    humidity = qp.get("C2") or qp_lower.get("c2") or qp_lower.get("humidity") or qp_lower.get("hum") or qp_lower.get("h")
    pressure = qp.get("C3") or qp_lower.get("c3") or qp_lower.get("pressure") or qp_lower.get("press") or qp_lower.get("p")
    battery = qp.get("C4") or qp_lower.get("c4") or qp_lower.get("battery") or qp_lower.get("bat") or qp_lower.get("b")
    moths = qp_lower.get("moths") or qp_lower.get("count")

    saved_image_disk_path: Optional[str] = None
    image_rel_url: Optional[str] = None
    content_type = request.headers.get("content-type", "")

    # Helper to determine normalized trap ID early for clean filenames
    def normalize_id(raw_id: Any) -> str:
        s = str(raw_id or "").strip()
        aliases = {"", "None", "DEMO-TRAP-01", "IMAI036CICRH0120", "IMAI036CICR0120", "IMAI036CICRH0002"}
        if s in aliases:
            return PRIMARY_TRAP_ID
        return s

    if "application/json" in content_type:
        try:
            body = await request.json()
            trap_id = body.get("trap_id") or body.get("sn") or body.get("id") or trap_id
            device_sn = body.get("device_sn") or body.get("sn") or device_sn or trap_id
            temp = body.get("temp") if body.get("temp") is not None else (body.get("temperature") if body.get("temperature") is not None else temp)
            humidity = body.get("humidity") if body.get("humidity") is not None else (body.get("hum") if body.get("hum") is not None else humidity)
            pressure = body.get("pressure") if body.get("pressure") is not None else (body.get("press") if body.get("press") is not None else pressure)
            battery = body.get("battery") if body.get("battery") is not None else (body.get("bat") if body.get("bat") is not None else battery)
            moths = body.get("moths") if body.get("moths") is not None else (body.get("count") if body.get("count") is not None else moths)

            base64_img = body.get("image") or body.get("photo") or body.get("file") or body.get("img")
            if base64_img and isinstance(base64_img, str):
                if "," in base64_img:
                    base64_img = base64_img.split(",", 1)[1]
                norm_id = normalize_id(trap_id)
                filename = f"trap_{norm_id}_{file_timestamp}.jpg"
                saved_image_disk_path = os.path.join(UPLOADS_DIR, filename)
                with open(saved_image_disk_path, "wb") as f:
                    f.write(base64.b64decode(base64_img))
                image_rel_url = f"/uploads/{filename}"
            log_raw_request("JSON", raw_query or str(qp), dict(request.headers), str(body)[:200])
        except Exception:
            pass
    elif "multipart/form-data" in content_type or "application/x-www-form-urlencoded" in content_type:
        try:
            form = await request.form()
            trap_id = form.get("trap_id") or form.get("sn") or form.get("device_sn") or form.get("id") or trap_id
            device_sn = form.get("device_sn") or form.get("sn") or device_sn or trap_id
            temp = form.get("temp") or form.get("temperature") or form.get("t") or temp
            humidity = form.get("humidity") or form.get("hum") or form.get("h") or humidity
            pressure = form.get("pressure") or form.get("press") or form.get("p") or pressure
            battery = form.get("battery") or form.get("bat") or form.get("b") or battery
            moths = form.get("moths") or form.get("count") or moths

            for field_name in ["file", "image", "photo", "pic", "img", "upload"]:
                val = form.get(field_name)
                if val and hasattr(val, "filename") and val.filename:
                    orig_base = os.path.splitext(val.filename)[0]
                    if orig_base and ("CICR" in orig_base or "IM" in orig_base or "TRAP" in orig_base):
                        trap_id = orig_base
                        device_sn = orig_base
                    norm_id = normalize_id(trap_id)
                    clean_filename = f"trap_{norm_id}_{file_timestamp}.jpg"
                    saved_image_disk_path = os.path.join(UPLOADS_DIR, clean_filename)
                    with open(saved_image_disk_path, "wb") as buffer:
                        shutil.copyfileobj(val.file, buffer)
                    image_rel_url = f"/uploads/{clean_filename}"
                    break
            log_raw_request("FORM", raw_query or str(qp), dict(request.headers), str(form.keys())[:200])
        except Exception:
            pass
    else:
        raw_bytes = await request.body()
        if raw_bytes and len(raw_bytes) > 100:
            if raw_bytes[:3] == b"\xff\xd8\xff" or raw_bytes[:4] == b"\x89PNG":
                norm_id = normalize_id(trap_id)
                clean_filename = f"trap_{norm_id}_{file_timestamp}.jpg"
                saved_image_disk_path = os.path.join(UPLOADS_DIR, clean_filename)
                with open(saved_image_disk_path, "wb") as f:
                    f.write(raw_bytes)
                image_rel_url = f"/uploads/{clean_filename}"
            log_raw_request("RAW_BYTES", raw_query or str(qp), dict(request.headers), f"Length: {len(raw_bytes)}")
        else:
            log_raw_request(request.method, f"{request.url.path}?{raw_query}", dict(request.headers), "")

    trap_id = normalize_id(trap_id)
    device_sn = trap_id if trap_id == PRIMARY_TRAP_ID else str(device_sn or trap_id)

    temp_val = _parse_float_opt(temp)
    humidity_val = _parse_float_opt(humidity)
    pressure_val = _parse_float_opt(pressure)
    battery_val = _parse_float_opt(battery)
    explicit_moths_val = _parse_int_opt(moths)

    # Run YOLO11m ONNX automatically whenever a real photo was uploaded!
    yolo_result: Optional[Dict[str, Any]] = None
    annotated_rel_url = ""
    if saved_image_disk_path and os.path.exists(saved_image_disk_path):
        ann_filename = f"annotated_{os.path.basename(saved_image_disk_path)}"
        ann_disk_path = os.path.join(UPLOADS_DIR, ann_filename)
        yolo_result = detector.detect(saved_image_disk_path, annotated_output_path=ann_disk_path)
        if yolo_result.get("ok") and yolo_result.get("annotated_path"):
            annotated_rel_url = f"/uploads/{ann_filename}"

    etl_summary: Optional[Dict[str, Any]] = None
    is_image_update = bool(image_rel_url or explicit_moths_val is not None)
    has_weather = any(v is not None for v in (temp_val, humidity_val, pressure_val, battery_val))
    synced_weather: Optional[Dict[str, float]] = None

    with get_conn() as conn:
        existing = fetch_one(
            conn,
            "SELECT * FROM traps WHERE id = %s",
            (trap_id,),
        )
        latest_tel = fetch_one(
            conn,
            """
            SELECT temp, humidity, pressure, battery
            FROM telemetry_logs
            WHERE trap_id = %s
            ORDER BY id DESC
            LIMIT 1
            """,
            (trap_id,),
        )

        # 1. Buffer any incoming ESP8266 weather reading silently into telemetry_logs
        if has_weather:
            buf_temp = temp_val if temp_val is not None else (
                float(latest_tel["temp"]) if latest_tel and latest_tel.get("temp") is not None
                else (float(existing["temp"]) if existing and existing.get("temp") is not None else 0.0)
            )
            buf_humidity = humidity_val if humidity_val is not None else (
                float(latest_tel["humidity"]) if latest_tel and latest_tel.get("humidity") is not None
                else (float(existing["humidity"]) if existing and existing.get("humidity") is not None else 0.0)
            )
            buf_pressure = pressure_val if pressure_val is not None else (
                float(latest_tel["pressure"]) if latest_tel and latest_tel.get("pressure") is not None
                else (float(existing["pressure"]) if existing and existing.get("pressure") is not None else 0.0)
            )
            buf_battery = battery_val if battery_val is not None else (
                float(latest_tel["battery"]) if latest_tel and latest_tel.get("battery") is not None
                else (float(existing["battery"]) if existing and existing.get("battery") is not None else 0.0)
            )
            execute(
                conn,
                """
                INSERT INTO telemetry_logs (trap_id, temp, humidity, pressure, battery, recorded_at)
                VALUES (%s, %s, %s, %s, %s, %s)
                """,
                (trap_id, buf_temp, buf_humidity, buf_pressure, buf_battery, now.isoformat()),
            )
            latest_tel = {
                "temp": buf_temp,
                "humidity": buf_humidity,
                "pressure": buf_pressure,
                "battery": buf_battery,
            }

        # 2. Weather-only ESP8266 ping (no photo): do NOT overwrite displayed website trap values!
        #    Only register a brand-new trap row if it does not exist yet; wait for hourly photo to publish weather + photo together.
        if not is_image_update:
            if not existing:
                execute(
                    conn,
                    """
                    INSERT INTO traps (
                        id, device_sn, full_name, village, district, state,
                        temp, humidity, pressure, battery, issue, last_sync,
                        image_url, annotated_image_url, status
                    )
                    VALUES (%s, %s, %s, %s, %s, %s, %s, %s, %s, %s, %s, %s, %s, %s, %s)
                    """,
                    (
                        trap_id,
                        device_sn,
                        f"Field Trap - {trap_id}",
                        "Field Station",
                        "Hisar",
                        "Haryana",
                        float(latest_tel["temp"]) if latest_tel else 0.0,
                        float(latest_tel["humidity"]) if latest_tel else 0.0,
                        float(latest_tel["pressure"]) if latest_tel else 0.0,
                        float(latest_tel["battery"]) if latest_tel else 0.0,
                        "None",
                        "",
                        "",
                        "",
                        "Active",
                    ),
                )
        else:
            # 3. Hourly Image Update arrived: attach latest buffered ESP8266 weather & update website atomically!
            final_temp = temp_val if temp_val is not None else (
                float(latest_tel["temp"]) if latest_tel and latest_tel.get("temp") is not None
                else (float(existing["temp"]) if existing and existing.get("temp") is not None else 0.0)
            )
            final_humidity = humidity_val if humidity_val is not None else (
                float(latest_tel["humidity"]) if latest_tel and latest_tel.get("humidity") is not None
                else (float(existing["humidity"]) if existing and existing.get("humidity") is not None else 0.0)
            )
            final_pressure = pressure_val if pressure_val is not None else (
                float(latest_tel["pressure"]) if latest_tel and latest_tel.get("pressure") is not None
                else (float(existing["pressure"]) if existing and existing.get("pressure") is not None else 0.0)
            )
            final_battery = battery_val if battery_val is not None else (
                float(latest_tel["battery"]) if latest_tel and latest_tel.get("battery") is not None
                else (float(existing["battery"]) if existing and existing.get("battery") is not None else 0.0)
            )
            synced_weather = {
                "temp": final_temp,
                "humidity": final_humidity,
                "pressure": final_pressure,
                "battery": final_battery,
            }

            existing_img = (
                existing["image_url"]
                if existing and existing.get("image_url") and not str(existing["image_url"]).startswith("/trap-inspection-images/")
                else ""
            )
            final_image = image_rel_url if image_rel_url else existing_img
            final_annotated = annotated_rel_url if annotated_rel_url else (existing["annotated_image_url"] if existing else "")

            if not existing:
                execute(
                    conn,
                    """
                    INSERT INTO traps (
                        id, device_sn, full_name, village, district, state,
                        temp, humidity, pressure, battery, issue, last_sync,
                        image_url, annotated_image_url, status
                    )
                    VALUES (%s, %s, %s, %s, %s, %s, %s, %s, %s, %s, %s, %s, %s, %s, %s)
                    """,
                    (
                        trap_id,
                        device_sn,
                        f"Field Trap - {trap_id}",
                        "Field Station",
                        "Hisar",
                        "Haryana",
                        final_temp,
                        final_humidity,
                        final_pressure,
                        final_battery,
                        "None",
                        timestamp_str,
                        final_image,
                        final_annotated,
                        "Active",
                    ),
                )
            else:
                execute(
                    conn,
                    """
                    UPDATE traps
                    SET temp = %s,
                        humidity = %s,
                        pressure = %s,
                        battery = %s,
                        issue = 'None',
                        last_sync = %s,
                        image_url = %s,
                        annotated_image_url = %s,
                        status = 'Active'
                    WHERE id = %s
                    """,
                    (
                        final_temp,
                        final_humidity,
                        final_pressure,
                        final_battery,
                        timestamp_str,
                        final_image,
                        final_annotated,
                        trap_id,
                    ),
                )

            raw_pbw = (
                int(yolo_result["pbw_count"])
                if yolo_result and yolo_result.get("ok")
                else int(explicit_moths_val or 0)
            )
            non_target = int(yolo_result.get("non_target_count", 0)) if yolo_result and yolo_result.get("ok") else 0
            detections = yolo_result.get("detections", []) if yolo_result and yolo_result.get("ok") else []
            etl_summary = _record_capture_and_run_etl(
                conn,
                trap_id=trap_id,
                captured_at_ist=now,
                raw_yolo_count=raw_pbw,
                non_target_count=non_target,
                image_rel_url=image_rel_url or "",
                annotated_rel_url=annotated_rel_url,
                detections=detections,
                temp=final_temp,
                humidity=final_humidity,
                pressure=final_pressure,
                battery=final_battery,
            )

    if "CICRAIIO.aspx" in request.url.path:
        return Response(content="OK", media_type="text/plain")

    resp: Dict[str, Any] = {
        "status": "OK",
        "code": 1,
        "response": "SUCCESS",
        "trap_id": trap_id,
    }
    if etl_summary:
        resp["yolo_pbw_count"] = etl_summary["raw_yolo_count"]
        resp["non_target_count"] = etl_summary["non_target_count"]
        resp["net_new_moths"] = etl_summary["net_new_moths"]
        resp["daily_moth_count"] = etl_summary["daily_moth_count"]
        resp["etl_status"] = etl_summary["etl_status"]
        resp["annotated_image_url"] = annotated_rel_url
    if synced_weather:
        resp["weather"] = synced_weather
    return resp


# ===================== TRAPS CRUD & ACTIONS =====================
@app.get("/api/traps")
def get_all_traps(user: Optional[Dict[str, Any]] = Depends(get_optional_user)):
    where_sql, params = build_role_scope_where(user)
    today_trap_day = get_trap_day(get_ist_now())
    with get_conn() as conn:
        rows = fetch_all(
            conn,
            f"SELECT * FROM traps WHERE {where_sql} ORDER BY last_sync DESC, id ASC",
            params,
        )
        enriched = []
        for r in rows:
            daily_counts = _load_daily_counts_for_trap(conn, r["id"])
            daily_cnt = int(daily_counts.get(today_trap_day, 0))
            etl_st = evaluate_etl_binary(daily_counts, today_trap_day)
            streak = get_consecutive_days_above_threshold(daily_counts, today_trap_day)
            latest_cap = fetch_one(
                conn,
                "SELECT detections_json, captured_at FROM trap_captures WHERE trap_id = %s ORDER BY id DESC LIMIT 1",
                (r["id"],),
            )
            detections = []
            if latest_cap and latest_cap.get("detections_json"):
                try:
                    detections = json.loads(latest_cap["detections_json"])
                except Exception:
                    detections = []

            r["daily_moth_count"] = daily_cnt
            r["moths"] = daily_cnt
            r["etl_status"] = etl_st
            r["consecutive_days"] = streak
            r["trap_day"] = today_trap_day.isoformat()
            r["detections"] = detections
            enriched.append(r)

    return {"count": len(enriched), "traps": enriched}


@app.get("/api/traps/{trap_id}")
def get_single_trap(trap_id: str, user: Optional[Dict[str, Any]] = Depends(get_optional_user)):
    with get_conn() as conn:
        trap = fetch_one(conn, "SELECT * FROM traps WHERE id = %s", (trap_id,))
        if not trap:
            raise HTTPException(status_code=404, detail="Trap not found")
        if user and not can_access_trap(user, trap["state"], trap["district"]):
            raise HTTPException(status_code=403, detail="Access denied for this district/state.")
        today_trap_day = get_trap_day(get_ist_now())
        daily_counts = _load_daily_counts_for_trap(conn, trap_id)
        trap["daily_moth_count"] = int(daily_counts.get(today_trap_day, 0))
        trap["etl_status"] = evaluate_etl_binary(daily_counts, today_trap_day)
        trap["consecutive_days"] = get_consecutive_days_above_threshold(daily_counts, today_trap_day)
        captures = fetch_all(
            conn,
            "SELECT * FROM trap_captures WHERE trap_id = %s ORDER BY id DESC LIMIT 30",
            (trap_id,),
        )
        liner_history = fetch_all(
            conn,
            "SELECT * FROM sticky_liner_changes WHERE trap_id = %s ORDER BY id DESC LIMIT 10",
            (trap_id,),
        )
    return {"trap": trap, "captures": captures, "sticky_liner_changes": liner_history}


@app.post("/api/traps/register")
def register_trap(
    payload: TrapRegisterRequest,
    admin: Dict[str, Any] = Depends(require_overall_admin),
):
    clean_id = payload.id.strip()
    if not clean_id:
        raise HTTPException(status_code=400, detail="Trap ID is required.")
    if payload.district not in DISTRICT_TO_STATE:
        raise HTTPException(status_code=400, detail=f"District must be one of: {', '.join(ALL_DISTRICTS)}")
    expected_state = DISTRICT_TO_STATE[payload.district]
    if payload.state != expected_state:
        raise HTTPException(status_code=400, detail=f"{payload.district} belongs to {expected_state}.")

    with get_conn() as conn:
        existing = fetch_one(conn, "SELECT id FROM traps WHERE id = %s", (clean_id,))
        if existing:
            execute(
                conn,
                "UPDATE traps SET full_name = %s, village = %s, state = %s, district = %s WHERE id = %s",
                (payload.full_name or f"Field Trap - {clean_id}", payload.village or "Field Station", expected_state, payload.district, clean_id),
            )
        else:
            execute(
                conn,
                """
                INSERT INTO traps (id, device_sn, full_name, village, district, state, last_sync, status)
                VALUES (%s, %s, %s, %s, %s, %s, %s, 'Active')
                """,
                (
                    clean_id,
                    clean_id,
                    payload.full_name or f"Field Trap - {clean_id}",
                    payload.village or "Field Station",
                    payload.district,
                    expected_state,
                    "",
                ),
            )
    return {"status": "OK", "trap_id": clean_id, "state": expected_state, "district": payload.district}


@app.put("/api/traps/{trap_id}")
def update_trap(
    trap_id: str,
    payload: TrapUpdateRequest,
    admin: Dict[str, Any] = Depends(require_overall_admin),
):
    with get_conn() as conn:
        trap = fetch_one(conn, "SELECT * FROM traps WHERE id = %s", (trap_id,))
        if not trap:
            raise HTTPException(status_code=404, detail="Trap not found")

        new_district = payload.district if payload.district is not None else trap["district"]
        new_state = payload.state if payload.state is not None else trap["state"]
        if new_district in DISTRICT_TO_STATE:
            new_state = DISTRICT_TO_STATE[new_district]
        elif payload.district is not None:
            raise HTTPException(status_code=400, detail=f"Invalid district. Valid: {', '.join(ALL_DISTRICTS)}")

        execute(
            conn,
            """
            UPDATE traps
            SET full_name = %s,
                village = %s,
                state = %s,
                district = %s,
                issue = %s,
                status = %s
            WHERE id = %s
            """,
            (
                payload.full_name if payload.full_name is not None else trap["full_name"],
                payload.village if payload.village is not None else trap["village"],
                new_state,
                new_district,
                payload.issue if payload.issue is not None else trap["issue"],
                payload.status if payload.status is not None else trap["status"],
                trap_id,
            ),
        )
    return {"status": "OK", "trap_id": trap_id, "state": new_state, "district": new_district}


@app.post("/api/traps/{trap_id}/sticky-liner-change")
def sticky_liner_change(
    trap_id: str,
    payload: StickyLinerRequest,
    user: Dict[str, Any] = Depends(get_current_user),
):
    """Reset sticky-liner batch baseline to 0 so fresh moths start counting cleanly."""
    now = get_ist_now()
    with get_conn() as conn:
        trap = fetch_one(conn, "SELECT * FROM traps WHERE id = %s", (trap_id,))
        if not trap:
            raise HTTPException(status_code=404, detail="Trap not found")
        if not can_access_trap(user, trap["state"], trap["district"]):
            raise HTTPException(status_code=403, detail="Access denied for this trap.")

        old_batch = int(trap.get("current_batch_id") or 1)
        new_batch = old_batch + 1
        prev_sheet = int(trap.get("raw_moth_count") or 0)

        execute(
            conn,
            """
            UPDATE traps
            SET current_batch_id = %s,
                current_batch_max = 0,
                raw_moth_count = 0
            WHERE id = %s
            """,
            (new_batch, trap_id),
        )
        execute(
            conn,
            """
            INSERT INTO sticky_liner_changes (trap_id, old_batch_id, new_batch_id, previous_sheet_count, changed_by, notes, changed_at)
            VALUES (%s, %s, %s, %s, %s, %s, %s)
            """,
            (trap_id, old_batch, new_batch, prev_sheet, user["username"], payload.notes or "", now.isoformat()),
        )

    return {
        "status": "OK",
        "trap_id": trap_id,
        "old_batch_id": old_batch,
        "new_batch_id": new_batch,
        "changed_by": user["username"],
        "changed_at": now.strftime("%d-%m-%Y %H:%M:%S"),
    }


@app.post("/api/traps/{trap_id}/reanalyze")
def reanalyze_trap_photo(
    trap_id: str,
    user: Dict[str, Any] = Depends(get_current_user),
):
    """Re-run YOLO11m ONNX on the trap's current uploaded photo on demand."""
    with get_conn() as conn:
        trap = fetch_one(conn, "SELECT * FROM traps WHERE id = %s", (trap_id,))
        if not trap:
            raise HTTPException(status_code=404, detail="Trap not found")
        if not can_access_trap(user, trap["state"], trap["district"]):
            raise HTTPException(status_code=403, detail="Access denied for this trap.")

        img_url = (trap.get("image_url") or "").strip()
        if not img_url.startswith("/uploads/"):
            raise HTTPException(status_code=400, detail="No live uploaded photo available to analyze.")
        filename = os.path.basename(img_url)
        disk_path = os.path.join(UPLOADS_DIR, filename)
        if not os.path.exists(disk_path):
            raise HTTPException(status_code=404, detail="Uploaded image file not found on disk.")

        ann_filename = f"annotated_{filename}"
        ann_path = os.path.join(UPLOADS_DIR, ann_filename)
        result = detector.detect(disk_path, annotated_output_path=ann_path)
        if not result.get("ok"):
            raise HTTPException(status_code=500, detail=f"YOLO inference failed: {result.get('error')}")

        ann_rel = f"/uploads/{ann_filename}"
        summary = _record_capture_and_run_etl(
            conn,
            trap_id=trap_id,
            captured_at_ist=get_ist_now(),
            raw_yolo_count=result["pbw_count"],
            non_target_count=result["non_target_count"],
            image_rel_url=img_url,
            annotated_rel_url=ann_rel,
            detections=result["detections"],
            temp=float(trap.get("temp") or 0.0),
            humidity=float(trap.get("humidity") or 0.0),
            pressure=float(trap.get("pressure") or 0.0),
            battery=float(trap.get("battery") or 0.0),
        )

    return {
        "status": "OK",
        "trap_id": trap_id,
        "pbw_count": result["pbw_count"],
        "non_target_count": result["non_target_count"],
        "annotated_image_url": ann_rel,
        "detections": result["detections"],
        "etl": summary,
    }


@app.post("/api/verify-image")
async def verify_uploaded_image(
    file: UploadFile = File(...),
    user: Dict[str, Any] = Depends(get_current_user),
):
    """Run YOLO11m ONNX on a user-uploaded photo for on-demand verification without modifying trap ETL."""
    raw_bytes = await file.read()
    if not raw_bytes:
        raise HTTPException(status_code=400, detail="Uploaded image file is empty.")
    if len(raw_bytes) > 25 * 1024 * 1024:
        raise HTTPException(status_code=413, detail="Image size must be under 25 MB.")

    with tempfile.TemporaryDirectory() as tmp_dir:
        raw_path = os.path.join(tmp_dir, "upload_input.jpg")
        ann_path = os.path.join(tmp_dir, "upload_detected.jpg")
        with open(raw_path, "wb") as f:
            f.write(raw_bytes)

        try:
            result = detector.detect(raw_path, annotated_output_path=ann_path)
        except Exception as exc:
            raise HTTPException(status_code=400, detail=f"Invalid image file: {exc}")

        if not result.get("ok"):
            raise HTTPException(status_code=500, detail=f"Detection failed: {result.get('error')}")

        with open(ann_path, "rb") as af:
            ann_b64 = base64.b64encode(af.read()).decode("ascii")

    return {
        "status": "OK",
        "filename": file.filename or "uploaded_image.jpg",
        "pbw_count": result["pbw_count"],
        "non_target_count": result["non_target_count"],
        "detections": result["detections"],
        "annotated_image_data_url": f"data:image/jpeg;base64,{ann_b64}",
    }


@app.delete("/api/traps/{trap_id}")
def delete_trap(trap_id: str, admin: Dict[str, Any] = Depends(require_overall_admin)):
    with get_conn() as conn:
        execute(conn, "DELETE FROM traps WHERE id = %s", (trap_id,))
        execute(conn, "DELETE FROM trap_captures WHERE trap_id = %s", (trap_id,))
        execute(conn, "DELETE FROM telemetry_logs WHERE trap_id = %s", (trap_id,))
    return {"status": "deleted", "trap_id": trap_id}


# ===================== LIVE ANALYTICS & ETL ENDPOINTS =====================
@app.get("/api/analytics/overview")
def analytics_overview(
    state: Optional[str] = Query(default=None),
    district: Optional[str] = Query(default=None),
    trap_id: Optional[str] = Query(default=None),
    user: Dict[str, Any] = Depends(get_current_user),
):
    """
    Role-scoped Live Analytics for Overview dashboard:
    - PBW Daily Count (6 AM -> Next Day 6 AM) per trap
    - PBW Hourly Count (6 AM -> 5 AM next morning, 24 bars)
    - PBW Weekly Count (last 7 Trap Days) & Monthly Count (last 6 months)
    - Binary ETL Report ('Reached' / 'Not Reached' strictly from 3 continuous days >= 8)
    """
    # Enforce role locks on filters
    eff_state = user["state"] if user.get("state") else (state if state and state != "All" else None)
    eff_district = user["district"] if user.get("district") else (district if district and district != "All" else None)

    clauses = ["1=1"]
    params: List[Any] = []
    if eff_state:
        clauses.append("LOWER(state) = LOWER(%s)")
        params.append(eff_state)
    if eff_district:
        clauses.append("LOWER(district) = LOWER(%s)")
        params.append(eff_district)

    today_trap_day = get_trap_day(get_ist_now())
    today_iso = today_trap_day.isoformat()

    with get_conn() as conn:
        traps = fetch_all(
            conn,
            f"SELECT * FROM traps WHERE {' AND '.join(clauses)} ORDER BY id ASC",
            tuple(params),
        )

        daily_by_trap = []
        etl_report = []
        combined_daily: Dict[date, int] = {}
        trap_daily_map: Dict[str, Dict[date, int]] = {}

        for t in traps:
            tid = t["id"]
            dmap = _load_daily_counts_for_trap(conn, tid)
            trap_daily_map[tid] = dmap
            for d, c in dmap.items():
                combined_daily[d] = combined_daily.get(d, 0) + c

            today_cnt = int(dmap.get(today_trap_day, 0))
            etl_status = evaluate_etl_binary(dmap, today_trap_day)
            streak = get_consecutive_days_above_threshold(dmap, today_trap_day)
            etl_pair = _load_4day_sheet_summary(conn, tid, today_trap_day, dmap)

            daily_by_trap.append({
                "trap_id": tid,
                "label": tid,
                "village": t.get("village") or "Field Station",
                "district": t["district"],
                "state": t["state"],
                "count": today_cnt,
                "raw_sheet_count": int(t.get("raw_moth_count") or 0),
                "etl_status": etl_status,
            })

            etl_report.append({
                "trap_id": tid,
                "village": t.get("village") or "Field Station",
                "district": t["district"],
                "state": t["state"],
                "daily_count": today_cnt,
                "day_minus_1": int(dmap.get(today_trap_day - timedelta(days=1), 0)),
                "day_minus_2": int(dmap.get(today_trap_day - timedelta(days=2), 0)),
                "sheet_4days": etl_pair["sheet_4days"],
                "sheet_4days_labels": etl_pair["sheet_4days_labels"],
                "sheet_4days_str": etl_pair["sheet_4days_str"],
                "diff_3days": etl_pair["diff_3days"],
                "diff_3days_labels": etl_pair["diff_3days_labels"],
                "diff_3days_str": etl_pair["diff_3days_str"],
                "consecutive_days": streak,
                "etl_status": etl_status,  # Strictly 'Reached' or 'Not Reached'
                "last_sync": t.get("last_sync") or "—",
            })

        # Sort ETL report: Reached first, then highest daily_count descending
        etl_report.sort(key=lambda r: (r["etl_status"] != "Reached", -r["daily_count"], r["trap_id"]))

        # Pick active trap for Weekly/Monthly/Hourly charts
        selected_tid = trap_id if (trap_id and any(t["id"] == trap_id for t in traps)) else (traps[0]["id"] if traps else None)

        if selected_tid:
            captures_today = fetch_all(
                conn,
                "SELECT trap_hour_index, net_new_moths FROM trap_captures WHERE trap_id = %s AND trap_day = %s",
                (selected_tid, today_iso),
            )
            sel_daily = trap_daily_map.get(selected_tid, {})
        else:
            captures_today = []
            sel_daily = {}

        hourly_series = build_hourly_series(captures_today)
        weekly_data = build_weekly_series(sel_daily, today_trap_day, num_days=7)
        monthly_data = build_monthly_series(sel_daily, today_trap_day, num_months=6)

    return {
        "trap_day": today_iso,
        "trap_day_window": f"{today_trap_day.strftime('%d %b')} 6:00 AM -> {(today_trap_day + timedelta(days=1)).strftime('%d %b')} 6:00 AM IST",
        "etl_rule": f">={ETL_DAILY_THRESHOLD} moths/trap/day for {ETL_CONSECUTIVE_DAYS} continuous days",
        "scope": {
            "role_level": user["role_level"],
            "state": eff_state or "All",
            "district": eff_district or "All",
            "selected_trap_id": selected_tid,
        },
        "traps": [
            {
                "id": t["id"],
                "full_name": t["full_name"],
                "village": t.get("village") or "Field Station",
                "district": t["district"],
                "state": t["state"],
                "temp": t["temp"],
                "humidity": t["humidity"],
                "pressure": t["pressure"],
                "battery": t["battery"],
                "last_sync": t["last_sync"],
                "daily_moth_count": int(trap_daily_map.get(t["id"], {}).get(today_trap_day, 0)),
                "raw_moth_count": int(t.get("raw_moth_count") or 0),
                "etl_status": evaluate_etl_binary(trap_daily_map.get(t["id"], {}), today_trap_day),
            }
            for t in traps
        ],
        "daily_by_trap": daily_by_trap,
        "hourly": hourly_series,
        "weekly": weekly_data,
        "monthly": monthly_data,
        "etl_report": etl_report,
    }


@app.get("/api/analytics/reports")
def analytics_reports(
    state: Optional[str] = Query(default=None),
    district: Optional[str] = Query(default=None),
    trap_id: Optional[str] = Query(default=None),
    from_date: Optional[str] = Query(default=None),
    to_date: Optional[str] = Query(default=None),
    user: Dict[str, Any] = Depends(get_current_user),
):
    """Role-scoped Reports API returning live PostgreSQL metrics, daily trend, and trap-wise table."""
    eff_state = user["state"] if user.get("state") else (state if state and state not in ("All", "All States") else None)
    eff_district = user["district"] if user.get("district") else (district if district and district not in ("All", "All Districts") else None)

    today_trap_day = get_trap_day(get_ist_now())
    try:
        end_d = date.fromisoformat(to_date) if to_date else today_trap_day
    except ValueError:
        end_d = today_trap_day
    try:
        start_d = date.fromisoformat(from_date) if from_date else (end_d - timedelta(days=6))
    except ValueError:
        start_d = end_d - timedelta(days=6)
    if start_d > end_d:
        start_d, end_d = end_d, start_d

    clauses = ["1=1"]
    params: List[Any] = []
    if eff_state:
        clauses.append("LOWER(state) = LOWER(%s)")
        params.append(eff_state)
    if eff_district:
        clauses.append("LOWER(district) = LOWER(%s)")
        params.append(eff_district)
    if trap_id and trap_id != "All Traps":
        clauses.append("id = %s")
        params.append(trap_id)

    with get_conn() as conn:
        traps = fetch_all(
            conn,
            f"SELECT * FROM traps WHERE {' AND '.join(clauses)} ORDER BY id ASC",
            tuple(params),
        )

        rows_out = []
        trend_map: Dict[date, int] = {}
        total_moths_range = 0
        etl_reached_traps = 0

        for t in traps:
            dmap = _load_daily_counts_for_trap(conn, t["id"])
            range_sum = 0
            cur_d = start_d
            while cur_d <= end_d:
                cnt = int(dmap.get(cur_d, 0))
                range_sum += cnt
                trend_map[cur_d] = trend_map.get(cur_d, 0) + cnt
                cur_d += timedelta(days=1)

            today_cnt = int(dmap.get(end_d, 0))
            weekly = build_weekly_series(dmap, end_d, num_days=7)
            monthly = build_monthly_series(dmap, end_d, num_months=1)
            etl_status = evaluate_etl_binary(dmap, end_d)
            etl_pair = _load_4day_sheet_summary(conn, t["id"], end_d, dmap)
            if etl_status == "Reached":
                etl_reached_traps += 1

            total_moths_range += range_sum
            rows_out.append({
                "id": t["id"],
                "district": t["district"],
                "state": t["state"],
                "daily_count": today_cnt,
                "weekly_count": weekly["total"],
                "monthly_count": monthly["current_month_total"],
                "range_moths": range_sum,
                "sheet_4days": etl_pair["sheet_4days"],
                "sheet_4days_labels": etl_pair["sheet_4days_labels"],
                "sheet_4days_str": etl_pair["sheet_4days_str"],
                "diff_3days": etl_pair["diff_3days"],
                "diff_3days_labels": etl_pair["diff_3days_labels"],
                "diff_3days_str": etl_pair["diff_3days_str"],
                "etl_status": etl_status,
                "status": t["status"],
                "last_sync": t.get("last_sync") or "—",
            })

    daily_trend = []
    peak_day_str = "—"
    peak_day_count = 0
    cur_d = start_d
    while cur_d <= end_d:
        cnt = int(trend_map.get(cur_d, 0))
        if cnt >= peak_day_count and cnt > 0:
            peak_day_count = cnt
            peak_day_str = cur_d.strftime("%d %b")
        daily_trend.append({
            "date": cur_d.isoformat(),
            "label": cur_d.strftime("%d %b"),
            "count": cnt,
        })
        cur_d += timedelta(days=1)

    avg_per_trap = round(total_moths_range / len(rows_out), 1) if rows_out else 0.0

    return {
        "from_date": start_d.isoformat(),
        "to_date": end_d.isoformat(),
        "summary": {
            "total_moths": total_moths_range,
            "peak_day": peak_day_str,
            "peak_day_count": peak_day_count,
            "etl_reached_traps": etl_reached_traps,
            "total_traps": len(rows_out),
            "avg_per_trap": avg_per_trap,
        },
        "daily_trend": daily_trend,
        "rows": rows_out,
    }


@app.get("/api/logs")
def get_raw_logs():
    if not os.path.exists(LOG_PATH):
        return {"recent_logs": []}
    with open(LOG_PATH, "r", encoding="utf-8") as f:
        lines = f.readlines()
    return {"recent_logs": lines[-40:]}


if __name__ == "__main__":
    import uvicorn
    uvicorn.run("main:app", host="0.0.0.0", port=8000, reload=True)
