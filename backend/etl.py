"""
ICAR-CICR Pink Bollworm ETL Calculation Engine.

Locked Exact Rules:
1. Trap Day Window : 6:00 AM IST -> Next Day 5:59:59 AM IST
   Formula         : trap_day = (dt_ist - 6 hours).date()
2. Sticky-Liner Anti-Flicker Net New Moths per Capture:
   Within same batch_id:
     net_new = max(0, raw_yolo_count - prev_batch_max)
     new_batch_max = max(prev_batch_max, raw_yolo_count)
   On Sticky Liner Changed (new batch_id):
     net_new = raw_yolo_count
     new_batch_max = raw_yolo_count
3. Counts:
   - Hourly  : 24 slots from 6 AM -> 5 AM (next morning) inside each Trap Day
   - Daily   : Sum of net_new_moths inside that 6 AM -> 6 AM Trap Day
   - Weekly  : Last 7 Trap Days (date-by-date + 7-day sum)
   - Monthly : Calendar month sums (last 6 months + current month total)
4. Binary ETL Decision (ONLY 'Reached' or 'Not Reached'):
   Reached <=> daily[d] >= 8 AND daily[d - 1] >= 8 AND daily[d - 2] >= 8
"""

from datetime import date, datetime, timedelta, timezone
from typing import Any, Dict, List, Tuple

IST = timezone(timedelta(hours=5, minutes=30))
ETL_DAILY_THRESHOLD = 8
ETL_CONSECUTIVE_DAYS = 3

# 24-hour labels starting at 6:00 AM through 5:00 AM next morning
TRAP_HOUR_LABELS: List[str] = [
    "6 AM", "7 AM", "8 AM", "9 AM", "10 AM", "11 AM",
    "12 PM", "1 PM", "2 PM", "3 PM", "4 PM", "5 PM",
    "6 PM", "7 PM", "8 PM", "9 PM", "10 PM", "11 PM",
    "12 AM", "1 AM", "2 AM", "3 AM", "4 AM", "5 AM",
]


def get_ist_now() -> datetime:
    return datetime.now(IST)


def to_ist(dt: datetime) -> datetime:
    if dt.tzinfo is None:
        return dt.replace(tzinfo=IST)
    return dt.astimezone(IST)


def get_trap_day(dt_ist: datetime) -> date:
    """Map an IST timestamp to its exact 6:00 AM -> Next Day 6:00 AM Trap Day."""
    dt_ist = to_ist(dt_ist)
    return (dt_ist - timedelta(hours=6)).date()


def get_trap_hour_index(dt_ist: datetime) -> int:
    """Return 0..23 index inside a 6 AM -> 5 AM Trap Day (6 AM = 0, 5 AM = 23)."""
    dt_ist = to_ist(dt_ist)
    return (dt_ist.hour - 6) % 24


def compute_sticky_delta(
    raw_count: int,
    prev_batch_max: int,
    is_new_batch: bool = False,
) -> Tuple[int, int]:
    """
    Compute (net_new_moths, updated_batch_max) with anti-flicker high-water mark.
    Guarantees non-negative catch and ignores temporary YOLO shadow dips (e.g. 52 -> 51 -> 52 = +0).
    """
    clean_raw = max(0, int(raw_count))
    if is_new_batch:
        return clean_raw, clean_raw
    clean_prev = max(0, int(prev_batch_max))
    net_new = max(0, clean_raw - clean_prev)
    new_max = max(clean_prev, clean_raw)
    return net_new, new_max


def evaluate_etl_binary(daily_counts: Dict[date, int], target_day: date) -> str:
    """
    Official ICAR-CICR binary ETL rule:
    'Reached' iff target_day, target_day-1, and target_day-2 are all >= 8.
    Missing days default to 0 (breaking the continuous streak).
    """
    for offset in range(ETL_CONSECUTIVE_DAYS):
        d = target_day - timedelta(days=offset)
        if int(daily_counts.get(d, 0)) < ETL_DAILY_THRESHOLD:
            return "Not Reached"
    return "Reached"


def get_consecutive_days_above_threshold(daily_counts: Dict[date, int], target_day: date) -> int:
    """Count consecutive days ending on target_day that are >= 8 (capped at 30 for display)."""
    streak = 0
    for offset in range(30):
        d = target_day - timedelta(days=offset)
        if int(daily_counts.get(d, 0)) >= ETL_DAILY_THRESHOLD:
            streak += 1
        else:
            break
    return streak


def build_hourly_series(captures_for_day: List[Dict[str, Any]]) -> List[Dict[str, Any]]:
    """Aggregate captures inside a single 6 AM -> 6 AM Trap Day into 24 ordered hourly bars."""
    buckets = [0] * 24
    for cap in captures_for_day:
        idx = int(cap.get("trap_hour_index", 0))
        if 0 <= idx < 24:
            buckets[idx] += int(cap.get("net_new_moths", 0))

    running = 0
    result: List[Dict[str, Any]] = []
    for idx in range(24):
        running += buckets[idx]
        result.append({
            "slot": idx,
            "hour": TRAP_HOUR_LABELS[idx],
            "count": buckets[idx],
            "cumulative": running,
        })
    return result


def build_weekly_series(daily_counts: Dict[date, int], end_day: date, num_days: int = 7) -> Dict[str, Any]:
    """Build last `num_days` Trap Days series ending on end_day."""
    series: List[Dict[str, Any]] = []
    total = 0
    for offset in range(num_days - 1, -1, -1):
        d = end_day - timedelta(days=offset)
        cnt = int(daily_counts.get(d, 0))
        total += cnt
        series.append({
            "date": d.isoformat(),
            "label": d.strftime("%d %b"),
            "day": d.strftime("%d"),
            "month": d.strftime("%b"),
            "count": cnt,
            "etl_status": evaluate_etl_binary(daily_counts, d),
        })
    return {"days": series, "total": total}


def build_monthly_series(daily_counts: Dict[date, int], end_day: date, num_months: int = 6) -> Dict[str, Any]:
    """Build monthly PBW count series for the last `num_months` calendar months."""
    # Aggregate daily counts into YYYY-MM
    by_month: Dict[str, int] = {}
    etl_days_by_month: Dict[str, int] = {}
    for d, cnt in daily_counts.items():
        ym = d.strftime("%Y-%m")
        by_month[ym] = by_month.get(ym, 0) + int(cnt)
        if evaluate_etl_binary(daily_counts, d) == "Reached":
            etl_days_by_month[ym] = etl_days_by_month.get(ym, 0) + 1

    # Generate last num_months in chronological order
    months_list: List[Tuple[int, int]] = []
    y, m = end_day.year, end_day.month
    for _ in range(num_months):
        months_list.append((y, m))
        m -= 1
        if m == 0:
            m = 12
            y -= 1
    months_list.reverse()

    series: List[Dict[str, Any]] = []
    for yr, mo in months_list:
        ym = f"{yr:04d}-{mo:02d}"
        dt_first = date(yr, mo, 1)
        series.append({
            "month_key": ym,
            "label": dt_first.strftime("%b %Y"),
            "short_label": dt_first.strftime("%b"),
            "count": by_month.get(ym, 0),
            "etl_reached_days": etl_days_by_month.get(ym, 0),
        })

    current_ym = end_day.strftime("%Y-%m")
    return {
        "months": series,
        "current_month_total": by_month.get(current_ym, 0),
    }
