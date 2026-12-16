import os
import sqlite3
import datetime
import shutil
import base64
import json
from typing import Optional
from fastapi import FastAPI, UploadFile, File, Form, Request, HTTPException, Response
from fastapi.middleware.cors import CORSMiddleware
from fastapi.staticfiles import StaticFiles

BASE_DIR = os.path.dirname(os.path.abspath(__file__))
UPLOADS_DIR = os.path.join(BASE_DIR, "uploads")
DATA_DIR = os.path.join(BASE_DIR, "data")
DB_PATH = os.path.join(DATA_DIR, "traps.db")
LOG_PATH = os.path.join(DATA_DIR, "incoming_raw.log")

os.makedirs(UPLOADS_DIR, exist_ok=True)
os.makedirs(DATA_DIR, exist_ok=True)

app = FastAPI(
    title="AI Smart Trap Ingestion API",
    description="Receives real-time camera captures and weather telemetry from AI Smart Traps",
    version="1.1.0"
)

# Enable CORS for frontend requests
app.add_middleware(
    CORSMiddleware,
    allow_origins=["*"],
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)

# Mount uploads directory to serve images statically
app.mount("/uploads", StaticFiles(directory=UPLOADS_DIR), name="uploads")

def get_db():
    conn = sqlite3.connect(DB_PATH)
    conn.row_factory = sqlite3.Row
    return conn

def get_ist_now():
    return datetime.datetime.now(datetime.timezone(datetime.timedelta(hours=5, minutes=30)))

PRIMARY_TRAP_ID = "IMAI036CICRH0120"

def init_db():
    with get_db() as conn:
        cursor = conn.cursor()
        cursor.execute('''
            CREATE TABLE IF NOT EXISTS traps (
                id TEXT PRIMARY KEY,
                device_sn TEXT,
                full_name TEXT,
                district TEXT,
                state TEXT,
                temp REAL,
                humidity REAL,
                pressure REAL,
                battery REAL,
                issue TEXT DEFAULT 'None',
                last_sync TEXT,
                image_url TEXT,
                moths INTEGER DEFAULT 0,
                status TEXT DEFAULT 'Active'
            )
        ''')
        cursor.execute('''
            CREATE TABLE IF NOT EXISTS readings_history (
                id INTEGER PRIMARY KEY AUTOINCREMENT,
                trap_id TEXT,
                temp REAL,
                humidity REAL,
                pressure REAL,
                battery REAL,
                image_url TEXT,
                timestamp TEXT,
                moths INTEGER DEFAULT 0
            )
        ''')
        # Migrate existing IMAI036CICR0120 data & latest photo into official ID IMAI036CICRH0120
        cursor.execute("SELECT * FROM traps WHERE id = ?", (PRIMARY_TRAP_ID,))
        has_primary = cursor.fetchone() is not None
        if not has_primary:
            cursor.execute(
                "UPDATE traps SET id = ?, device_sn = ?, full_name = ? WHERE id = 'IMAI036CICR0120'",
                (PRIMARY_TRAP_ID, PRIMARY_TRAP_ID, f"Field Trap - {PRIMARY_TRAP_ID}")
            )
        cursor.execute(
            "UPDATE readings_history SET trap_id = ? WHERE trap_id = 'IMAI036CICR0120'",
            (PRIMARY_TRAP_ID,)
        )
        # Keep only the official active physical field trap card (IMAI036CICRH0120)
        cursor.execute("DELETE FROM traps WHERE id != ?", (PRIMARY_TRAP_ID,))
        cursor.execute("DELETE FROM readings_history WHERE trap_id != ?", (PRIMARY_TRAP_ID,))
        # Clear legacy placeholder photo URL so only real camera uploads are shown
        cursor.execute("UPDATE traps SET image_url = '' WHERE image_url LIKE '/trap-inspection-images/%'")
        conn.commit()

init_db()

def log_raw_request(source: str, query: str, headers: dict, body_preview: str):
    try:
        with open(LOG_PATH, "a", encoding="utf-8") as f:
            t = get_ist_now().strftime("%Y-%m-%d %H:%M:%S")
            f.write(f"[{t}] [{source}] Query: {query} | Headers: {json.dumps(headers)} | Body: {body_preview}\n")
    except Exception:
        pass

@app.get("/api/health")
def health_check():
    return {
        "status": "online",
        "service": "AI Smart Trap Ingestion API",
        "endpoints": ["/api/upload", "/CICRAIIO.aspx", "/api/traps"],
        "time": datetime.datetime.now().isoformat()
    }

@app.api_route("/Mycamera.aspx", methods=["GET", "POST"])
@app.api_route("/CICRAIIO.aspx", methods=["GET", "POST"])
@app.api_route("/api/upload", methods=["GET", "POST"])
async def universal_trap_upload(request: Request):
    """
    Universal ingestion endpoint supporting:
    1. /CICRAIIO.aspx (Native ESP8266 weather telemetry: ?C&=ID&C1=TEMP&C2=HUM&C3=PRESS&C4=NOISE)
    2. /Mycamera.aspx (Native Raspberry Pi camera upload from imiot.py: multipart 'image')
    3. /api/upload (Modern REST API)
    """
    now = get_ist_now()
    timestamp_str = now.strftime("%d-%m-%Y %H:%M:%S")
    file_timestamp = now.strftime("%Y%m%d_%H%M%S")

    # Extract all possible query parameters (case-insensitive + Indianmark native C, C1, C2, C3, C4)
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

    # Parse Indianmark ?C&=DEVICEID syntax directly from raw query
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

    image_rel_url = None
    content_type = request.headers.get("content-type", "")

    # Parse Body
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
                filename = f"trap_{PRIMARY_TRAP_ID}_{file_timestamp}.jpg"
                filepath = os.path.join(UPLOADS_DIR, filename)
                with open(filepath, "wb") as f:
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

            # Check for uploaded file
            for field_name in ["file", "image", "photo", "pic", "img", "upload"]:
                val = form.get(field_name)
                if val and hasattr(val, "filename") and val.filename:
                    orig_base = os.path.splitext(val.filename)[0]
                    if orig_base and ("CICR" in orig_base or "IM" in orig_base or "TRAP" in orig_base):
                        trap_id = orig_base
                        device_sn = orig_base
                    clean_filename = f"trap_{PRIMARY_TRAP_ID}_{file_timestamp}.jpg"
                    filepath = os.path.join(UPLOADS_DIR, clean_filename)
                    with open(filepath, "wb") as buffer:
                        shutil.copyfileobj(val.file, buffer)
                    image_rel_url = f"/uploads/{clean_filename}"
                    break
            log_raw_request("FORM", raw_query or str(qp), dict(request.headers), str(form.keys())[:200])
        except Exception:
            pass
    else:
        # Plain GET / raw POST from ESP8266 or camera
        raw_bytes = await request.body()
        if raw_bytes and len(raw_bytes) > 100:
            if raw_bytes[:3] == b'\xff\xd8\xff' or raw_bytes[:4] == b'\x89PNG':
                clean_filename = f"trap_{PRIMARY_TRAP_ID}_{file_timestamp}.jpg"
                filepath = os.path.join(UPLOADS_DIR, clean_filename)
                with open(filepath, "wb") as f:
                    f.write(raw_bytes)
                image_rel_url = f"/uploads/{clean_filename}"
            log_raw_request("RAW_BYTES", raw_query or str(qp), dict(request.headers), f"Length: {len(raw_bytes)}")
        else:
            log_raw_request(request.method, f"{request.url.path}?{raw_query}", dict(request.headers), "")

    # Normalize all telemetry & camera uploads for this hardware unit onto PRIMARY_TRAP_ID
    known_aliases = {"", "None", "DEMO-TRAP-01", "IMAI036CICRH0120", "IMAI036CICR0120", "IMAI036CICRH0002"}
    if not trap_id or str(trap_id).strip() in known_aliases:
        trap_id = PRIMARY_TRAP_ID
    else:
        trap_id = str(trap_id).strip()
    device_sn = PRIMARY_TRAP_ID if trap_id == PRIMARY_TRAP_ID else str(device_sn or trap_id)

    def parse_float_opt(val):
        if val is None or str(val).strip() == "":
            return None
        try:
            return float(val)
        except (ValueError, TypeError):
            return None

    def parse_int_opt(val):
        if val is None or str(val).strip() == "":
            return None
        try:
            return int(val)
        except (ValueError, TypeError):
            return None

    temp_val = parse_float_opt(temp)
    humidity_val = parse_float_opt(humidity)
    pressure_val = parse_float_opt(pressure)
    battery_val = parse_float_opt(battery)
    moths_val = parse_int_opt(moths)

    # Save to SQLite Database without overwriting real weather on photo-only uploads (or vice versa)
    with get_db() as conn:
        cursor = conn.cursor()
        cursor.execute("SELECT temp, humidity, pressure, battery, image_url, moths FROM traps WHERE id = ?", (trap_id,))
        existing = cursor.fetchone()

        final_temp = temp_val if temp_val is not None else (existing["temp"] if existing and existing["temp"] is not None else 0.0)
        final_humidity = humidity_val if humidity_val is not None else (existing["humidity"] if existing and existing["humidity"] is not None else 0.0)
        final_pressure = pressure_val if pressure_val is not None else (existing["pressure"] if existing and existing["pressure"] is not None else 0.0)
        final_battery = battery_val if battery_val is not None else (existing["battery"] if existing and existing["battery"] is not None else 0.0)
        final_moths = moths_val if moths_val is not None else (existing["moths"] if existing and existing["moths"] is not None else 0)
        existing_img = existing["image_url"] if existing and existing["image_url"] and not str(existing["image_url"]).startswith("/trap-inspection-images/") else ""
        final_image = image_rel_url if image_rel_url else existing_img

        cursor.execute('''
            INSERT INTO traps (id, device_sn, full_name, district, state, temp, humidity, pressure, battery, issue, last_sync, image_url, moths, status)
            VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
            ON CONFLICT(id) DO UPDATE SET
                temp=excluded.temp,
                humidity=excluded.humidity,
                pressure=excluded.pressure,
                battery=excluded.battery,
                issue='None',
                last_sync=excluded.last_sync,
                image_url=excluded.image_url,
                moths=excluded.moths,
                status='Active'
        ''', (
            trap_id,
            device_sn,
            f"Field Trap - {trap_id}",
            "Hisar",
            "Haryana",
            final_temp,
            final_humidity,
            final_pressure,
            final_battery,
            "None",
            timestamp_str,
            final_image,
            final_moths,
            "Active"
        ))

        cursor.execute('''
            INSERT INTO readings_history (trap_id, temp, humidity, pressure, battery, image_url, timestamp, moths)
            VALUES (?, ?, ?, ?, ?, ?, ?, ?)
        ''', (trap_id, final_temp, final_humidity, final_pressure, final_battery, final_image, timestamp_str, final_moths))
        conn.commit()

    # Returns response containing OK, SUCCESS, and 1 to satisfy any firmware check
    return Response(
        content='{"status":"OK","code":1,"response":"SUCCESS","trap_id":"' + trap_id + '"}',
        media_type="application/json",
        status_code=200
    )

@app.get("/api/traps")
def list_traps():
    """
    Returns all live traps recorded in the database.
    """
    with get_db() as conn:
        cursor = conn.cursor()
        cursor.execute("SELECT * FROM traps ORDER BY last_sync DESC")
        rows = cursor.fetchall()
        traps = [dict(row) for row in rows]
        return {"count": len(traps), "traps": traps}

@app.get("/api/traps/{trap_id}")
def get_trap_detail(trap_id: str):
    with get_db() as conn:
        cursor = conn.cursor()
        cursor.execute("SELECT * FROM traps WHERE id = ?", (trap_id,))
        row = cursor.fetchone()
        if not row:
            raise HTTPException(status_code=404, detail="Trap not found")
        
        cursor.execute("SELECT * FROM readings_history WHERE trap_id = ? ORDER BY id DESC LIMIT 24", (trap_id,))
        history = [dict(h) for h in cursor.fetchall()]
        
        data = dict(row)
        data["history"] = history
        return data

@app.delete("/api/traps/{trap_id}")
def delete_trap(trap_id: str):
    with get_db() as conn:
        cursor = conn.cursor()
        cursor.execute("DELETE FROM traps WHERE id = ?", (trap_id,))
        cursor.execute("DELETE FROM readings_history WHERE trap_id = ?", (trap_id,))
        conn.commit()
    return {"status": "deleted", "trap_id": trap_id}

@app.get("/api/logs")
def view_incoming_logs():
    """
    Diagnostic endpoint to view raw incoming requests from physical traps.
    """
    if os.path.exists(LOG_PATH):
        with open(LOG_PATH, "r", encoding="utf-8") as f:
            lines = f.readlines()[-50:]
        return {"recent_logs": lines}
    return {"recent_logs": []}
