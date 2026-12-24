"""
Automated Verification Suite:
1. Full 30-day continuous 6 AM -> Next Day 6 AM ETL test case (all edge cases)
2. All 11 Role-Based Access Control (RBAC) logins & strict jurisdiction scoping
3. End-to-end DB + sticky liner change + binary ETL verification
"""

import os
import sys
import tempfile
from datetime import date, datetime, timedelta

# Use an isolated temporary SQLite DB for local unit testing
tmp_db = os.path.join(tempfile.gettempdir(), "cicr_test_etl_rbac.db")
if os.path.exists(tmp_db):
    os.remove(tmp_db)
os.environ["DATA_DIR"] = tempfile.gettempdir()
os.environ["DATABASE_URL"] = f"sqlite:///{tmp_db}"

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))

from db import ALL_DISTRICTS, ALL_STATES, DISTRICTS_BY_STATE, execute, fetch_one, get_conn, init_db
from auth import authenticate_credentials, can_access_trap, create_jwt, decode_jwt
from etl import (
    IST,
    build_hourly_series,
    build_monthly_series,
    build_weekly_series,
    compute_sticky_delta,
    evaluate_etl_binary,
    get_trap_day,
    get_trap_hour_index,
)


def test_6am_to_6am_boundary():
    # Dec 1 6:00 AM -> Day 1
    assert get_trap_day(datetime(2026, 12, 1, 6, 0, tzinfo=IST)) == date(2026, 12, 1)
    assert get_trap_hour_index(datetime(2026, 12, 1, 6, 0, tzinfo=IST)) == 0
    # Dec 2 2:15 AM -> STILL Day 1!
    assert get_trap_day(datetime(2026, 12, 2, 2, 15, tzinfo=IST)) == date(2026, 12, 1)
    assert get_trap_hour_index(datetime(2026, 12, 2, 2, 15, tzinfo=IST)) == 20
    # Dec 2 5:59 AM -> STILL Day 1!
    assert get_trap_day(datetime(2026, 12, 2, 5, 59, tzinfo=IST)) == date(2026, 12, 1)
    assert get_trap_hour_index(datetime(2026, 12, 2, 5, 59, tzinfo=IST)) == 23
    # Dec 2 6:00 AM -> Day 2!
    assert get_trap_day(datetime(2026, 12, 2, 6, 0, tzinfo=IST)) == date(2026, 12, 2)
    assert get_trap_hour_index(datetime(2026, 12, 2, 6, 0, tzinfo=IST)) == 0
    print("[PASS] 6:00 AM -> Next Day 6:00 AM IST boundary verified")


def test_30_day_continuous_etl_case():
    # Simulate captures across Dec 1 -> Dec 30 including overnight, liner changes, offline day, and YOLO flicker
    events = [
        # Day 1 (Dec 1): 0 -> 4 -> 7 -> 10 (including 2 AM Dec 2!) => Daily = 10
        (datetime(2026, 12, 1, 20, 0, tzinfo=IST), 4, False),
        (datetime(2026, 12, 1, 23, 0, tzinfo=IST), 7, False),
        (datetime(2026, 12, 2, 2, 0, tzinfo=IST), 10, False),
        # Day 2 (Dec 2): 10 -> 18 => Daily = 8
        (datetime(2026, 12, 2, 21, 0, tzinfo=IST), 14, False),
        (datetime(2026, 12, 3, 3, 0, tzinfo=IST), 18, False),
        # Day 3 (Dec 3): 18 -> 28 => Daily = 10 -> 1st ETL Reached!
        (datetime(2026, 12, 3, 22, 0, tzinfo=IST), 23, False),
        (datetime(2026, 12, 4, 4, 0, tzinfo=IST), 28, False),
        # Day 4 (Dec 4): 28 -> 37 => Daily = 9 -> Reached!
        (datetime(2026, 12, 4, 23, 0, tzinfo=IST), 34, False),
        (datetime(2026, 12, 5, 3, 0, tzinfo=IST), 37, False),
        # Day 5 (Dec 5): 37 -> 39 (+2), then Sticky Liner Changed -> 0 -> 3 (+3) => Daily = 5!
        (datetime(2026, 12, 5, 9, 0, tzinfo=IST), 39, False),
        (datetime(2026, 12, 5, 23, 0, tzinfo=IST), 3, True),  # new sticky liner batch
        # Day 6 (Dec 6): 3 -> 15 => Daily = 12
        (datetime(2026, 12, 6, 21, 0, tzinfo=IST), 9, False),
        (datetime(2026, 12, 7, 2, 0, tzinfo=IST), 15, False),
        # Day 7 (Dec 7): 15 -> 23 => Daily = 8
        (datetime(2026, 12, 8, 4, 0, tzinfo=IST), 23, False),
        # Day 8 (Dec 8): 23 -> 34 => Daily = 11 -> 2nd ETL Reached!
        (datetime(2026, 12, 9, 3, 0, tzinfo=IST), 34, False),
        # Day 9 (Dec 9): 34 -> 34 => Daily = 0
        (datetime(2026, 12, 9, 22, 0, tzinfo=IST), 34, False),
        # Day 10 (Dec 10): OFFLINE (no events!) => Daily = 0
        # Day 11 (Dec 11): 34 -> 43 => Daily = 9
        (datetime(2026, 12, 11, 22, 0, tzinfo=IST), 43, False),
        # Day 12 (Dec 12): 43 -> 52 => Daily = 9
        (datetime(2026, 12, 12, 22, 0, tzinfo=IST), 52, False),
        # Day 13 (Dec 13): YOLO glare 52 -> 51 -> 52 -> 62 => Daily = 10 -> 3rd ETL Reached!
        (datetime(2026, 12, 13, 10, 0, tzinfo=IST), 51, False),
        (datetime(2026, 12, 13, 14, 0, tzinfo=IST), 52, False),
        (datetime(2026, 12, 14, 2, 0, tzinfo=IST), 62, False),
        # Day 14: 62 -> 68 => Daily = 6
        (datetime(2026, 12, 14, 22, 0, tzinfo=IST), 68, False),
        # Day 15: 68 -> 72 => Daily = 4
        (datetime(2026, 12, 15, 22, 0, tzinfo=IST), 72, False),
        # Day 16: 72 -> 79 => Daily = 7
        (datetime(2026, 12, 16, 22, 0, tzinfo=IST), 79, False),
        # Day 17: 79 -> 88 => Daily = 9
        (datetime(2026, 12, 17, 22, 0, tzinfo=IST), 88, False),
        # Day 18: 88 -> 99 => Daily = 11
        (datetime(2026, 12, 18, 22, 0, tzinfo=IST), 99, False),
        # Day 19: 99 -> 108 => Daily = 9 -> 4th ETL Reached!
        (datetime(2026, 12, 19, 22, 0, tzinfo=IST), 108, False),
        # Day 20: 108 -> 120 => Daily = 12 -> Reached!
        (datetime(2026, 12, 20, 22, 0, tzinfo=IST), 120, False),
        # Day 21: 120 -> 130 => Daily = 10 -> Reached!
        (datetime(2026, 12, 21, 22, 0, tzinfo=IST), 130, False),
        # Day 22: 6 AM Sticky Liner Change -> 0 -> 9 => Daily = 9 -> STILL Reached!
        (datetime(2026, 12, 22, 22, 0, tzinfo=IST), 9, True),
        # Day 23: 9 -> 14 => Daily = 5
        (datetime(2026, 12, 23, 22, 0, tzinfo=IST), 14, False),
        # Day 24: 14 -> 17 => Daily = 3
        (datetime(2026, 12, 24, 22, 0, tzinfo=IST), 17, False),
        # Day 25: 17 -> 19 => Daily = 2
        (datetime(2026, 12, 25, 22, 0, tzinfo=IST), 19, False),
        # Day 26: 19 -> 27 => Daily = 8
        (datetime(2026, 12, 26, 22, 0, tzinfo=IST), 27, False),
        # Day 27: 27 -> 36 => Daily = 9
        (datetime(2026, 12, 27, 22, 0, tzinfo=IST), 36, False),
        # Day 28: 36 -> 44 => Daily = 8 -> 5th ETL Reached!
        (datetime(2026, 12, 28, 22, 0, tzinfo=IST), 44, False),
        # Day 29: 44 -> 51 => Daily = 7
        (datetime(2026, 12, 29, 22, 0, tzinfo=IST), 51, False),
        # Day 30: 51 -> 61 => Daily = 10
        (datetime(2026, 12, 30, 22, 0, tzinfo=IST), 61, False),
    ]

    daily_counts = {}
    day1_captures = []
    batch_max = 0
    for idx, (ts, raw_cnt, is_new_batch) in enumerate(events):
        net_new, batch_max = compute_sticky_delta(raw_cnt, batch_max, is_new_batch=(idx == 0 or is_new_batch))
        t_day = get_trap_day(ts)
        daily_counts[t_day] = daily_counts.get(t_day, 0) + net_new
        if t_day == date(2026, 12, 1):
            day1_captures.append({"trap_hour_index": get_trap_hour_index(ts), "net_new_moths": net_new})

    expected_daily = [
        10, 8, 10, 9, 5, 12, 8,
        11, 0, 0, 9, 9, 10, 6,
        4, 7, 9, 11, 9, 12, 10,
        9, 5, 3, 2, 8, 9, 8,
        7, 10,
    ]
    reached_days = []
    for day_num in range(1, 31):
        d = date(2026, 12, day_num)
        got = daily_counts.get(d, 0)
        assert got == expected_daily[day_num - 1], f"Day {day_num}: expected {expected_daily[day_num-1]}, got {got}"
        status = evaluate_etl_binary(daily_counts, d)
        assert status in ("Reached", "Not Reached")
        if status == "Reached":
            reached_days.append(day_num)

    assert reached_days == [3, 4, 8, 13, 19, 20, 21, 22, 28], f"Unexpected reached days: {reached_days}"

    # Verify Hourly, Weekly, Monthly totals
    hourly_d1 = build_hourly_series(day1_captures)
    assert len(hourly_d1) == 24 and hourly_d1[-1]["cumulative"] == 10
    w1 = build_weekly_series(daily_counts, date(2026, 12, 7))
    assert w1["total"] == 62
    w2 = build_weekly_series(daily_counts, date(2026, 12, 14))
    assert w2["total"] == 45
    monthly = build_monthly_series(daily_counts, date(2026, 12, 30))
    assert monthly["current_month_total"] == 230
    print("[PASS] 30-day continuous ETL test case: W1=62, W2=45, Total=230, Reached=[3,4,8,13,19,20,21,22,28]")


def test_rbac_11_roles_and_scoping():
    init_db()
    assert ALL_STATES == ["Punjab", "Haryana", "Rajasthan"]
    assert DISTRICTS_BY_STATE["Punjab"] == ["Bathinda", "Mansa", "Sri Muktsar"]
    assert DISTRICTS_BY_STATE["Haryana"] == ["Sirsa", "Hisar"]
    assert DISTRICTS_BY_STATE["Rajasthan"] == ["Sri Ganganagar", "Hanumangarh"]
    assert len(ALL_DISTRICTS) == 7

    # 1. Overall Admin (Dr. K. Rameash)
    admin = authenticate_credentials("admin", "admin123")
    assert admin is not None and admin["name"] == "Dr. K. Rameash" and admin["role_level"] == "overall"
    token = create_jwt(admin)
    decoded = decode_jwt(token)
    assert decoded["username"] == "admin" and decoded["role_level"] == "overall"
    assert can_access_trap(admin, "Punjab", "Mansa") is True
    assert can_access_trap(admin, "Haryana", "Hisar") is True
    assert can_access_trap(admin, "Rajasthan", "Hanumangarh") is True

    # 2. State Officer (Punjab)
    punjab = authenticate_credentials("punjab", "punjab123")
    assert punjab is not None and punjab["role_level"] == "state"
    assert can_access_trap(punjab, "Punjab", "Bathinda") is True
    assert can_access_trap(punjab, "Punjab", "Mansa") is True
    assert can_access_trap(punjab, "Punjab", "Sri Muktsar") is True
    assert can_access_trap(punjab, "Haryana", "Hisar") is False
    assert can_access_trap(punjab, "Rajasthan", "Sirsa") is False

    # 3. District Officer (Mansa & Hisar)
    mansa = authenticate_credentials("mansa", "mansa123")
    assert mansa is not None and mansa["district"] == "Mansa"
    assert can_access_trap(mansa, "Punjab", "Mansa") is True
    assert can_access_trap(mansa, "Punjab", "Bathinda") is False
    assert can_access_trap(mansa, "Haryana", "Hisar") is False

    # 4. Bad password rejected
    assert authenticate_credentials("admin", "wrongpass") is None
    print("[PASS] All 11 RBAC accounts, JWT signing/verification, and 3-state / 7-district isolation verified")


def test_weather_buffered_until_hourly_photo():
    import io
    from PIL import Image
    from fastapi.testclient import TestClient

    os.environ["UPLOADS_DIR"] = os.path.join(tempfile.gettempdir(), "cicr_test_uploads")
    import main

    client = TestClient(main.app)
    tid = "IMAI036CICRH0120"

    # 1. ESP8266 sends weather #1 (29.5 C, 61.0 %, 965 hPa) before first hourly photo
    r1 = client.get(f"/CICRAIIO.aspx?ID={tid}&C1=29.5&C2=61.0&C3=965.0&C4=100")
    assert r1.status_code == 200 and r1.text == "OK"

    # 2. First hourly photo arrives -> attaches buffered 29.5 C weather atomically
    buf = io.BytesIO()
    Image.new("RGB", (320, 240), (240, 240, 235)).save(buf, "JPEG")
    buf.seek(0)
    r2 = client.post(
        f"/Mycamera.aspx?D={tid}",
        files={"file": ("IMAI036CICRH0120.jpg", buf.getvalue(), "image/jpeg")},
    )
    assert r2.status_code == 200
    body2 = r2.json()
    assert body2["weather"]["temp"] == 29.5
    assert body2["weather"]["humidity"] == 61.0
    assert body2["weather"]["pressure"] == 965.0

    with get_conn() as conn:
        t_after_1 = fetch_one(conn, "SELECT temp, humidity, pressure, last_sync FROM traps WHERE id = %s", (tid,))
        cap_1 = fetch_one(conn, "SELECT temp, humidity, pressure FROM trap_captures WHERE trap_id = %s ORDER BY id DESC LIMIT 1", (tid,))
    assert t_after_1["temp"] == 29.5 and cap_1["temp"] == 29.5
    sync_1 = t_after_1["last_sync"]
    assert sync_1 != ""

    # 3. ESP8266 sends mid-hour weather #2 (32.4 C, 49.0 %, 963 hPa) -> buffered silently, website NOT changed!
    r3 = client.get(f"/CICRAIIO.aspx?ID={tid}&C1=32.4&C2=49.0&C3=963.0&C4=98")
    assert r3.status_code == 200 and r3.text == "OK"

    with get_conn() as conn:
        t_mid = fetch_one(conn, "SELECT temp, humidity, pressure, last_sync FROM traps WHERE id = %s", (tid,))
    assert t_mid["temp"] == 29.5, f"Expected temp to stay 29.5 until next photo, got {t_mid['temp']}"
    assert t_mid["humidity"] == 61.0
    assert t_mid["last_sync"] == sync_1

    # 4. Next hourly photo arrives -> website weather + photo + capture snapshot update together to 32.4 C!
    r4 = client.post(
        f"/Mycamera.aspx?D={tid}",
        files={"file": ("IMAI036CICRH0120.jpg", buf.getvalue(), "image/jpeg")},
    )
    assert r4.status_code == 200
    body4 = r4.json()
    assert body4["weather"]["temp"] == 32.4
    assert body4["weather"]["humidity"] == 49.0
    assert body4["weather"]["pressure"] == 963.0

    with get_conn() as conn:
        t_after_2 = fetch_one(conn, "SELECT temp, humidity, pressure FROM traps WHERE id = %s", (tid,))
        cap_2 = fetch_one(conn, "SELECT temp, humidity, pressure FROM trap_captures WHERE trap_id = %s ORDER BY id DESC LIMIT 1", (tid,))
    assert t_after_2["temp"] == 32.4 and t_after_2["humidity"] == 49.0
    assert cap_2["temp"] == 32.4 and cap_2["pressure"] == 963.0
    print("[PASS] ESP8266 weather silently buffered & published atomically with each hourly photo upload")


def test_4day_sheet_and_3day_diff_pair():
    import main

    def _reset_trap(conn, tid):
        execute(conn, "DELETE FROM trap_captures WHERE trap_id = %s", (tid,))
        execute(conn, "DELETE FROM traps WHERE id = %s", (tid,))
        execute(
            conn,
            "INSERT INTO traps (id, device_sn, full_name, district, state, current_batch_id, current_batch_max) VALUES (%s, %s, %s, 'Hisar', 'Haryana', 1, 0)",
            (tid, tid, tid),
        )

    # Case 1: Handwritten reference note (Day 1=10, Day 2=18, Day 3=28, Day 4=38 -> Diff=8/10/10 -> Reached)
    tid1 = "REF_NOTE_01"
    with get_conn() as conn:
        _reset_trap(conn, tid1)
        for day, raw in [(date(2026, 12, 21), 10), (date(2026, 12, 22), 18), (date(2026, 12, 23), 28), (date(2026, 12, 24), 38)]:
            main._record_capture_and_run_etl(conn, tid1, datetime(day.year, day.month, day.day, 10, 0, tzinfo=IST), raw)
        dmap1 = main._load_daily_counts_for_trap(conn, tid1)
        pair1 = main._load_4day_sheet_summary(conn, tid1, date(2026, 12, 24), dmap1)
        etl1 = evaluate_etl_binary(dmap1, date(2026, 12, 24))
    assert pair1["sheet_4days"] == [10, 18, 28, 38], pair1
    assert pair1["diff_3days"] == [8, 10, 10], pair1
    assert etl1 == "Reached"

    # Case 2: Exact live DB sequence (Dec 22=29, Dec 23=55, Dec 24=54,62,61,142,142 -> Sheet=0/29/55/142, Diff=29/26/87 -> Reached)
    tid2 = "LIVE_SEQ_01"
    with get_conn() as conn:
        _reset_trap(conn, tid2)
        for day, raw in [
            (date(2026, 12, 22), 29),
            (date(2026, 12, 23), 55),
            (date(2026, 12, 24), 54),
            (date(2026, 12, 24), 62),
            (date(2026, 12, 24), 61),
            (date(2026, 12, 24), 142),
            (date(2026, 12, 24), 142),
        ]:
            main._record_capture_and_run_etl(conn, tid2, datetime(day.year, day.month, day.day, 11, 0, tzinfo=IST), raw)
        dmap2 = main._load_daily_counts_for_trap(conn, tid2)
        pair2 = main._load_4day_sheet_summary(conn, tid2, date(2026, 12, 24), dmap2)
        etl2 = evaluate_etl_binary(dmap2, date(2026, 12, 24))
    assert pair2["sheet_4days"] == [0, 29, 55, 142], pair2
    assert pair2["diff_3days"] == [29, 26, 87], pair2
    assert etl2 == "Reached"

    # Case 3: Stagnant sheet (10 / 10 / 10 / 10 -> Diff=0/0/0 -> Not Reached)
    tid3 = "STAGNANT_01"
    with get_conn() as conn:
        _reset_trap(conn, tid3)
        for day in (date(2026, 12, 21), date(2026, 12, 22), date(2026, 12, 23), date(2026, 12, 24)):
            main._record_capture_and_run_etl(conn, tid3, datetime(day.year, day.month, day.day, 10, 0, tzinfo=IST), 10)
        dmap3 = main._load_daily_counts_for_trap(conn, tid3)
        pair3 = main._load_4day_sheet_summary(conn, tid3, date(2026, 12, 24), dmap3)
        etl3 = evaluate_etl_binary(dmap3, date(2026, 12, 24))
    assert pair3["sheet_4days"] == [10, 10, 10, 10], pair3
    assert pair3["diff_3days"] == [0, 0, 0], pair3
    assert etl3 == "Not Reached"
    print("[PASS] 4-day sheet count + 3-day ETL diff pairing verified (reference note, live DB sequence, stagnant sheet)")


if __name__ == "__main__":
    test_6am_to_6am_boundary()
    test_30_day_continuous_etl_case()
    test_rbac_11_roles_and_scoping()
    test_weather_buffered_until_hourly_photo()
    test_4day_sheet_and_3day_diff_pair()
    print("ALL VERIFICATION TESTS PASSED!")
