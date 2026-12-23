"""
Lab 3-Day Continuous ETL Verification Helper (Safe, Reversible).

Commands (run inside ai-smart-trap-backend container):
  python3 lab_etl_check.py arm          -> Arms IMAI036CICRH0120 with Day-2=9, Day-1=11, Today=0 (Not Reached).
                                           Next REAL Pi Zero capture (>= 8 moths) flips ETL to Reached LIVE!
  python3 lab_etl_check.py not-reached  -> Creates LAB_TEST_01 with 10 / 12 / 5 -> verifies Not Reached.
  python3 lab_etl_check.py reached      -> Creates LAB_TEST_01 with 10 / 12 / 9 -> verifies Reached.
  python3 lab_etl_check.py clean        -> Removes LAB_TEST_01 and all seeded lab rows cleanly.
"""

import sys
from datetime import date, timedelta

from db import execute, fetch_all, fetch_one, get_conn, init_db
from etl import evaluate_etl_binary, get_ist_now, get_trap_day, get_trap_hour_index

PRIMARY_TRAP = "IMAI036CICRH0120"
DEMO_TRAP = "LAB_TEST_01"
SEED_MARKER = '["__LAB_ETL_SEED__"]'


def _refresh_trap(conn, trap_id: str) -> tuple:
    now = get_ist_now()
    today = get_trap_day(now)
    rows = fetch_all(
        conn,
        """
        SELECT trap_day, COALESCE(SUM(net_new_moths), 0) AS total_new
        FROM trap_captures
        WHERE trap_id = %s
        GROUP BY trap_day
        """,
        (trap_id,),
    )
    dmap = {date.fromisoformat(str(r["trap_day"])[:10]): int(r["total_new"] or 0) for r in rows}
    d2 = int(dmap.get(today - timedelta(days=2), 0))
    d1 = int(dmap.get(today - timedelta(days=1), 0))
    d0 = int(dmap.get(today, 0))
    etl_status = evaluate_etl_binary(dmap, today)
    execute(
        conn,
        "UPDATE traps SET daily_moth_count = %s, moths = %s, etl_status = %s WHERE id = %s",
        (d0, d0, etl_status, trap_id),
    )
    return (d2, d1, d0), etl_status


def cmd_arm() -> None:
    """Seed Day-2=9 and Day-1=11 on IMAI036CICRH0120 with Today=0 so a live trap photo flips ETL to Reached."""
    now = get_ist_now()
    today = get_trap_day(now)
    d_minus_2 = today - timedelta(days=2)
    d_minus_1 = today - timedelta(days=1)

    with get_conn() as conn:
        trap = fetch_one(conn, "SELECT * FROM traps WHERE id = %s", (PRIMARY_TRAP,))
        if not trap:
            execute(
                conn,
                """
                INSERT INTO traps (
                    id, device_sn, full_name, village, district, state,
                    temp, humidity, pressure, battery, last_sync,
                    current_batch_id, current_batch_max, status
                )
                VALUES (%s, %s, %s, 'Lab Bench', 'Hisar', 'Haryana', 28.0, 58.0, 965.0, 100, %s, 1, 0, 'Active')
                """,
                (PRIMARY_TRAP, PRIMARY_TRAP, f"Field Trap - {PRIMARY_TRAP}", now.strftime("%d-%m-%Y %H:%M:%S")),
            )
            cur_batch = 1
        else:
            cur_batch = int(trap.get("current_batch_id") or 1)

        # Remove any old lab seed rows and today's test captures on primary trap so Today starts cleanly at 0
        execute(
            conn,
            "DELETE FROM trap_captures WHERE trap_id = %s AND (detections_json = %s OR trap_day = %s)",
            (PRIMARY_TRAP, SEED_MARKER, today.isoformat()),
        )

        # Insert Day -2 (9 moths) and Day -1 (11 moths) marked with SEED_MARKER
        seed_batch = max(1, cur_batch)
        for offset, cnt, cum in [(2, 9, 9), (1, 11, 20)]:
            cap_dt = now - timedelta(days=offset)
            t_day = d_minus_2 if offset == 2 else d_minus_1
            execute(
                conn,
                """
                INSERT INTO trap_captures (
                    trap_id, batch_id, captured_at, trap_day, ist_hour, trap_hour_index,
                    raw_yolo_count, non_target_count, batch_max_after, net_new_moths,
                    detections_json, temp, humidity, pressure, battery
                )
                VALUES (%s, %s, %s, %s, %s, %s, %s, 0, %s, %s, %s, 28.5, 60.0, 965.0, 100)
                """,
                (
                    PRIMARY_TRAP,
                    seed_batch,
                    cap_dt.isoformat(),
                    t_day.isoformat(),
                    cap_dt.hour,
                    get_trap_hour_index(cap_dt),
                    cum,
                    cum,
                    cnt,
                    SEED_MARKER,
                ),
            )

        # Advance to a fresh batch (baseline = 0) so the next REAL trap photo counts full moths into Today!
        next_batch = seed_batch + 1
        execute(
            conn,
            """
            UPDATE traps
            SET current_batch_id = %s,
                current_batch_max = 0,
                raw_moth_count = 0,
                daily_moth_count = 0,
                moths = 0,
                etl_status = 'Not Reached'
            WHERE id = %s
            """,
            (next_batch, PRIMARY_TRAP),
        )
        last3, etl = _refresh_trap(conn, PRIMARY_TRAP)

    print(f"[ARMED] {PRIMARY_TRAP}: Last 3 Days = {last3[0]} / {last3[1]} / {last3[2]} | ETL = {etl}")
    print("Now capture a REAL photo on your Delta Trap (>= 8 PBW) and watch ETL flip to Reached live!")


def _seed_demo_trap(counts_3days: tuple) -> None:
    d2_cnt, d1_cnt, d0_cnt = counts_3days
    now = get_ist_now()
    today = get_trap_day(now)
    cum_list = [
        (2, d2_cnt, d2_cnt),
        (1, d1_cnt, d2_cnt + d1_cnt),
        (0, d0_cnt, d2_cnt + d1_cnt + d0_cnt),
    ]
    dmap = {
        today - timedelta(days=2): d2_cnt,
        today - timedelta(days=1): d1_cnt,
        today: d0_cnt,
    }
    expected_etl = evaluate_etl_binary(dmap, today)
    total_sheet = d2_cnt + d1_cnt + d0_cnt

    with get_conn() as conn:
        execute(conn, "DELETE FROM trap_captures WHERE trap_id = %s", (DEMO_TRAP,))
        execute(conn, "DELETE FROM traps WHERE id = %s", (DEMO_TRAP,))
        execute(
            conn,
            """
            INSERT INTO traps (
                id, device_sn, full_name, village, district, state,
                temp, humidity, pressure, battery, last_sync,
                raw_moth_count, daily_moth_count, moths, etl_status,
                current_batch_id, current_batch_max, status
            )
            VALUES (%s, %s, 'Lab 3-Day ETL Test', 'Lab Bench', 'Hisar', 'Haryana',
                    28.5, 60.0, 965.0, 100, %s, %s, %s, %s, %s, 1, %s, 'Active')
            """,
            (
                DEMO_TRAP,
                DEMO_TRAP,
                now.strftime("%d-%m-%Y %H:%M:%S"),
                total_sheet,
                d0_cnt,
                d0_cnt,
                expected_etl,
                total_sheet,
            ),
        )
        for offset, cnt, cum in cum_list:
            cap_dt = now - timedelta(days=offset)
            t_day = today - timedelta(days=offset)
            execute(
                conn,
                """
                INSERT INTO trap_captures (
                    trap_id, batch_id, captured_at, trap_day, ist_hour, trap_hour_index,
                    raw_yolo_count, non_target_count, batch_max_after, net_new_moths,
                    detections_json, temp, humidity, pressure, battery
                )
                VALUES (%s, 1, %s, %s, %s, %s, %s, 0, %s, %s, %s, 28.5, 60.0, 965.0, 100)
                """,
                (
                    DEMO_TRAP,
                    cap_dt.isoformat(),
                    t_day.isoformat(),
                    cap_dt.hour,
                    get_trap_hour_index(cap_dt),
                    cum,
                    cum,
                    cnt,
                    SEED_MARKER,
                ),
            )
        last3, etl = _refresh_trap(conn, DEMO_TRAP)

    print(f"[OK] {DEMO_TRAP}: Last 3 Days = {last3[0]} / {last3[1]} / {last3[2]} | ETL = {etl}")


def cmd_clean() -> None:
    """Remove LAB_TEST_01 and any __LAB_ETL_SEED__ test rows, restoring real trap ETL status."""
    with get_conn() as conn:
        execute(conn, "DELETE FROM trap_captures WHERE trap_id = %s", (DEMO_TRAP,))
        execute(conn, "DELETE FROM sticky_liner_changes WHERE trap_id = %s", (DEMO_TRAP,))
        execute(conn, "DELETE FROM traps WHERE id = %s", (DEMO_TRAP,))
        execute(
            conn,
            "DELETE FROM trap_captures WHERE trap_id = %s AND detections_json = %s",
            (PRIMARY_TRAP, SEED_MARKER),
        )
        if fetch_one(conn, "SELECT id FROM traps WHERE id = %s", (PRIMARY_TRAP,)):
            last3, etl = _refresh_trap(conn, PRIMARY_TRAP)
            print(f"[CLEANED] {DEMO_TRAP} removed. {PRIMARY_TRAP} restored: {last3[0]} / {last3[1]} / {last3[2]} | ETL = {etl}")
        else:
            print(f"[CLEANED] {DEMO_TRAP} removed.")


def cmd_reset_all() -> None:
    """Clear all old test captures, telemetry, and dummy traps for a 100% fresh Day-1 real-moth start (preserves 11 RBAC users)."""
    with get_conn() as conn:
        execute(conn, "DELETE FROM trap_captures")
        execute(conn, "DELETE FROM sticky_liner_changes")
        execute(conn, "DELETE FROM telemetry_logs")
        execute(conn, "DELETE FROM traps WHERE id = %s", (DEMO_TRAP,))
        execute(
            conn,
            """
            UPDATE traps
            SET temp = 0.0,
                humidity = 0.0,
                pressure = 0.0,
                battery = 0.0,
                issue = 'None',
                last_sync = '',
                image_url = '',
                annotated_image_url = '',
                moths = 0,
                raw_moth_count = 0,
                daily_moth_count = 0,
                non_target_count = 0,
                etl_status = 'Not Reached',
                current_batch_id = 1,
                current_batch_max = 0,
                status = 'Active'
            """,
        )
    print("[RESET COMPLETE] All captures, telemetry, and test data cleared. Ready for Day 1 real-moth test!")


def cmd_shift_last(days_back: int) -> None:
    """Shift ONLY the latest real capture's date back by N days (keeps real photo, real YOLO count & real delta intact)."""
    from datetime import datetime

    with get_conn() as conn:
        cap = fetch_one(
            conn,
            """
            SELECT id, captured_at, trap_day, raw_yolo_count, net_new_moths
            FROM trap_captures
            WHERE trap_id = %s
            ORDER BY id DESC
            LIMIT 1
            """,
            (PRIMARY_TRAP,),
        )
        if not cap:
            print(f"[ERROR] No real capture found for {PRIMARY_TRAP} yet. Take a photo first!")
            sys.exit(1)

        old_dt = datetime.fromisoformat(str(cap["captured_at"]))
        old_day = date.fromisoformat(str(cap["trap_day"])[:10])
        new_dt = old_dt - timedelta(days=days_back)
        new_day = old_day - timedelta(days=days_back)

        execute(
            conn,
            "UPDATE trap_captures SET captured_at = %s, trap_day = %s WHERE id = %s",
            (new_dt.isoformat(), new_day.isoformat(), cap["id"]),
        )
        last3, etl = _refresh_trap(conn, PRIMARY_TRAP)

    print(
        f"[SHIFTED] Real Capture #{cap['id']} (sheet={cap['raw_yolo_count']}, +{cap['net_new_moths']} new) "
        f"moved {old_day.isoformat()} -> {new_day.isoformat()}"
    )
    print(f"          Last 3 Days = {last3[0]} / {last3[1]} / {last3[2]} | ETL = {etl}")


if __name__ == "__main__":
    init_db()
    action = sys.argv[1].strip().lower() if len(sys.argv) > 1 else ""
    if action == "arm":
        cmd_arm()
    elif action == "not-reached":
        _seed_demo_trap((10, 12, 5))
    elif action == "reached":
        _seed_demo_trap((10, 12, 9))
    elif action == "clean":
        cmd_clean()
    elif action == "reset-all":
        cmd_reset_all()
    elif action == "shift-last":
        n = int(sys.argv[2]) if len(sys.argv) > 2 else 1
        cmd_shift_last(n)
    else:
        print("Usage: python3 lab_etl_check.py [arm | not-reached | reached | clean | reset-all | shift-last <days>]")
        sys.exit(1)
