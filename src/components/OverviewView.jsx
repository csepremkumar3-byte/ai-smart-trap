import React, { useState, useMemo, useEffect, useRef } from 'react';
import { apiFetch } from '../api';
import { ALL_STATES, DISTRICTS_BY_STATE } from '../data/authRoles';

function computeYAxis(maxVal, minCeil = 20) {
  const ceilMax = Math.max(minCeil, Math.ceil(maxVal / 5) * 5);
  const step = ceilMax / 5;
  return {
    maxVal: ceilMax,
    steps: [
      ceilMax,
      Math.round(step * 4),
      Math.round(step * 3),
      Math.round(step * 2),
      Math.round(step * 1),
      0,
    ],
  };
}

export default function OverviewView({ currentUserRole }) {
  const availableStates = useMemo(() => {
    if (currentUserRole?.state) return [currentUserRole.state];
    return ['All', ...ALL_STATES];
  }, [currentUserRole]);

  const [selectedState, setSelectedState] = useState(
    currentUserRole?.state || 'All'
  );

  useEffect(() => {
    if (currentUserRole?.state) {
      setSelectedState(currentUserRole.state);
    } else {
      setSelectedState('All');
    }
  }, [currentUserRole]);

  const availableDistricts = useMemo(() => {
    if (currentUserRole?.district) return [currentUserRole.district];
    if (selectedState === 'All') {
      return ['All', ...Object.values(DISTRICTS_BY_STATE).flat()];
    }
    return ['All', ...(DISTRICTS_BY_STATE[selectedState] || [])];
  }, [selectedState, currentUserRole]);

  const [selectedDistrict, setSelectedDistrict] = useState(
    currentUserRole?.district || 'All'
  );

  useEffect(() => {
    if (currentUserRole?.district) {
      setSelectedDistrict(currentUserRole.district);
    } else if (!availableDistricts.includes(selectedDistrict)) {
      setSelectedDistrict('All');
    }
  }, [selectedState, currentUserRole, availableDistricts, selectedDistrict]);

  const [selectedTrapId, setSelectedTrapId] = useState('');
  const [trendMode, setTrendMode] = useState('weekly'); // 'weekly' | 'monthly'
  const [overview, setOverview] = useState(null);
  const [isLoading, setIsLoading] = useState(true);

  const [isStateOpen, setIsStateOpen] = useState(false);
  const [isDistrictOpen, setIsDistrictOpen] = useState(false);
  const stateRef = useRef(null);
  const districtRef = useRef(null);

  useEffect(() => {
    const handleClickOutside = (e) => {
      if (stateRef.current && !stateRef.current.contains(e.target)) {
        setIsStateOpen(false);
      }
      if (districtRef.current && !districtRef.current.contains(e.target)) {
        setIsDistrictOpen(false);
      }
    };
    document.addEventListener('mousedown', handleClickOutside);
    return () => document.removeEventListener('mousedown', handleClickOutside);
  }, []);

  // Poll live PostgreSQL overview analytics every 8 seconds
  useEffect(() => {
    let active = true;
    const loadOverview = async () => {
      try {
        const qs = new URLSearchParams();
        if (selectedState && selectedState !== 'All') qs.set('state', selectedState);
        if (selectedDistrict && selectedDistrict !== 'All') qs.set('district', selectedDistrict);
        if (selectedTrapId) qs.set('trap_id', selectedTrapId);
        const res = await apiFetch(`/api/analytics/overview?${qs.toString()}`);
        if (!res.ok) return;
        const data = await res.json();
        if (active) {
          setOverview(data);
          setIsLoading(false);
          if (data?.scope?.selected_trap_id && data.scope.selected_trap_id !== selectedTrapId) {
            setSelectedTrapId(data.scope.selected_trap_id);
          }
        }
      } catch (e) {
        if (active) setIsLoading(false);
      }
    };
    loadOverview();
    const timer = setInterval(loadOverview, 8000);
    return () => {
      active = false;
      clearInterval(timer);
    };
  }, [selectedState, selectedDistrict, selectedTrapId]);

  const liveTraps = overview?.traps || [];
  const dailyItems = overview?.daily_by_trap || [];
  const hourlyItems = overview?.hourly || [];
  const weeklyDays = overview?.weekly?.days || [];
  const weeklyTotal = overview?.weekly?.total || 0;
  const monthlyItems = overview?.monthly?.months || [];
  const monthlyTotal = overview?.monthly?.current_month_total || 0;
  const etlRows = overview?.etl_report || [];

  const dailyAxis = useMemo(
    () => computeYAxis(Math.max(...dailyItems.map((d) => d.count), 10), 20),
    [dailyItems]
  );
  const hourlyAxis = useMemo(
    () => computeYAxis(Math.max(...hourlyItems.map((d) => d.count), 5), 10),
    [hourlyItems]
  );
  const weeklyAxis = useMemo(
    () => computeYAxis(Math.max(...weeklyDays.map((d) => d.count), 10), 20),
    [weeklyDays]
  );
  const monthlyAxis = useMemo(
    () => computeYAxis(Math.max(...monthlyItems.map((d) => d.count), 20), 40),
    [monthlyItems]
  );

  // Display 12 evenly spaced labels (every 2 hours: 6 AM, 8 AM, ..., 4 AM) so 24 bars stay crisp
  const heroTrap = liveTraps[0] || null;

  return (
    <div className="space-y-5 select-none">
      {/* Real-Time Live IoT Trap Banner */}
      {heroTrap && (
        <div className="bg-[#145334] text-white rounded-2xl p-4 shadow-md border-2 border-emerald-500 flex flex-col md:flex-row items-start md:items-center justify-between gap-4 animate-fadeIn">
          <div className="flex items-center gap-3">
            <span className="relative flex h-3.5 w-3.5">
              <span className="animate-ping absolute inline-flex h-full w-full rounded-full bg-emerald-400 opacity-75"></span>
              <span className="relative inline-flex rounded-full h-3.5 w-3.5 bg-emerald-400"></span>
            </span>
            <div>
              <div className="flex flex-wrap items-center gap-2">
                <span className="text-xs font-black uppercase tracking-wider text-emerald-300">
                  Live IoT Trap Connected
                </span>
                <span className="text-[10px] font-bold px-2 py-0.5 rounded bg-emerald-900 text-emerald-200 border border-emerald-600">
                  PostgreSQL + YOLO11m
                </span>
                <span
                  className={`text-[10px] font-black px-2 py-0.5 rounded border ${
                    heroTrap.etl_status === 'Reached'
                      ? 'bg-red-600 text-white border-red-400'
                      : 'bg-emerald-800 text-emerald-100 border-emerald-500'
                  }`}
                >
                  ETL: {heroTrap.etl_status}
                </span>
              </div>
              <div className="text-lg font-black text-white mt-0.5">
                {heroTrap.id}{' '}
                <span className="text-xs font-normal text-emerald-200">
                  ({heroTrap.district}, {heroTrap.state})
                </span>
              </div>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2.5 text-xs">
            <div className="bg-emerald-900/80 px-3 py-1.5 rounded-xl border border-emerald-700/80">
              <span className="text-[10px] text-emerald-300 block font-semibold">Today (6AM-6AM)</span>
              <span className="text-sm font-black text-white">{heroTrap.daily_moth_count} PBW</span>
            </div>
            <div className="bg-emerald-900/80 px-3 py-1.5 rounded-xl border border-emerald-700/80">
              <span className="text-[10px] text-emerald-300 block font-semibold">Temperature</span>
              <span className="text-sm font-black text-white">{heroTrap.temp} °C</span>
            </div>
            <div className="bg-emerald-900/80 px-3 py-1.5 rounded-xl border border-emerald-700/80">
              <span className="text-[10px] text-emerald-300 block font-semibold">Humidity</span>
              <span className="text-sm font-black text-white">{heroTrap.humidity} %</span>
            </div>
            <div className="bg-emerald-900/80 px-3 py-1.5 rounded-xl border border-emerald-700/80">
              <span className="text-[10px] text-emerald-300 block font-semibold">Pressure</span>
              <span className="text-sm font-black text-white">{heroTrap.pressure} hPa</span>
            </div>
            <div className="bg-emerald-900/80 px-3 py-1.5 rounded-xl border border-emerald-700/80">
              <span className="text-[10px] text-emerald-300 block font-semibold">Last Cloud Sync</span>
              <span className="text-xs font-bold text-white">{heroTrap.last_sync || '—'}</span>
            </div>
          </div>
        </div>
      )}

      {/* Top Filter Bar (Role-Scoped 3 States & 7 Districts + 6AM-6AM Window Info) */}
      <div className="bg-white rounded-2xl p-3 border-2 border-[#dbe3d8] shadow-xs flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-3 text-xs font-semibold">
          {/* State Dropdown */}
          <div className="relative" ref={stateRef}>
            <button
              type="button"
              disabled={!!currentUserRole?.state}
              onClick={() => {
                setIsStateOpen(!isStateOpen);
                setIsDistrictOpen(false);
              }}
              className="flex items-center gap-2 pl-3.5 pr-2.5 py-1.5 rounded-full border-2 border-[#145334] bg-white text-xs font-bold text-[#145334] cursor-pointer shadow-xs hover:bg-[#f6f9f6] transition-colors disabled:opacity-60 disabled:cursor-not-allowed"
            >
              <span>State: {selectedState}</span>
              <span className="text-[10px] text-[#145334] font-bold">▼</span>
            </button>

            {isStateOpen && (
              <div className="absolute top-full mt-1.5 left-0 z-50 bg-white rounded-xl border border-[#cbd5c7] shadow-xl py-1 min-w-[160px] animate-fadeIn">
                {availableStates.map((st) => (
                  <button
                    key={st}
                    type="button"
                    onClick={() => {
                      setSelectedState(st);
                      setSelectedDistrict('All');
                      setIsStateOpen(false);
                    }}
                    className={`w-full text-left px-3.5 py-2 text-xs transition-colors cursor-pointer flex items-center justify-between ${
                      selectedState === st
                        ? 'text-[#145334] font-extrabold bg-[#eaf5ed]'
                        : 'text-[#1f2937] font-semibold hover:bg-[#f3f9f4]'
                    }`}
                  >
                    <span>{st}</span>
                    {selectedState === st && <span className="text-[#145334] text-xs">✓</span>}
                  </button>
                ))}
              </div>
            )}
          </div>

          {/* District Dropdown */}
          <div className="relative" ref={districtRef}>
            <button
              type="button"
              disabled={!!currentUserRole?.district}
              onClick={() => {
                setIsDistrictOpen(!isDistrictOpen);
                setIsStateOpen(false);
              }}
              className="flex items-center gap-2 pl-3.5 pr-2.5 py-1.5 rounded-full border border-[#cbd5c7] bg-white text-xs font-bold text-[#111827] cursor-pointer shadow-xs hover:bg-[#f8faf7] transition-colors disabled:opacity-60 disabled:cursor-not-allowed"
            >
              <span>District: {selectedDistrict}</span>
              <span className="text-[10px] text-gray-500 font-bold">▼</span>
            </button>

            {isDistrictOpen && (
              <div className="absolute top-full mt-1.5 left-0 z-50 bg-white rounded-xl border border-[#cbd5c7] shadow-xl py-1 min-w-[175px] animate-fadeIn max-h-60 overflow-y-auto">
                {availableDistricts.map((d) => (
                  <button
                    key={d}
                    type="button"
                    onClick={() => {
                      setSelectedDistrict(d);
                      setIsDistrictOpen(false);
                    }}
                    className={`w-full text-left px-3.5 py-2 text-xs transition-colors cursor-pointer flex items-center justify-between ${
                      selectedDistrict === d
                        ? 'text-[#145334] font-extrabold bg-[#eaf5ed]'
                        : 'text-[#1f2937] font-semibold hover:bg-[#f3f9f4]'
                    }`}
                  >
                    <span>{d}</span>
                    {selectedDistrict === d && <span className="text-[#145334] text-xs">✓</span>}
                  </button>
                ))}
              </div>
            )}
          </div>
        </div>

        <div className="text-[11px] font-bold text-[#55645a] bg-[#f4f8f5] px-3 py-1.5 rounded-xl border border-[#dbe3d8]">
          Trap Day Window: <span className="text-[#145334]">{overview?.trap_day_window || '6:00 AM → Next 6:00 AM IST'}</span>
        </div>
      </div>

      {/* 2x2 LIVE ANALYTICS GRID */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">
        {/* 1. TOP-LEFT: PBW Daily Count (6 AM -> Next Day 6 AM) */}
        <div className="bg-white rounded-2xl border-2 border-[#dbe3d8] shadow-xs overflow-hidden flex flex-col justify-between">
          <div className="bg-[#145334] px-5 py-3 text-white flex items-center justify-between">
            <h3 className="text-sm font-extrabold tracking-tight">PBW Daily Count (6 AM → 6 AM)</h3>
            <span className="text-[11px] font-semibold text-emerald-200">
              {overview?.trap_day || 'Today'}
            </span>
          </div>

          <div className="p-5 pt-6">
            {dailyItems.length === 0 ? (
              <div className="h-[320px] flex items-center justify-center text-xs font-semibold text-[#78887e]">
                {isLoading ? 'Loading live trap counts...' : 'No active traps in selected scope yet.'}
              </div>
            ) : (
              <div className="relative h-[320px] 2xl:h-[340px] flex items-stretch">
                <div className="w-6 flex items-center justify-center -ml-2">
                  <span className="text-[10px] text-[#55645a] font-bold -rotate-90 whitespace-nowrap">
                    PBW Count
                  </span>
                </div>

                <div className="absolute left-6 right-0 top-0 bottom-10 flex flex-col justify-between pointer-events-none">
                  {dailyAxis.steps.map((stepVal) => (
                    <div key={stepVal} className="flex items-center gap-2 w-full">
                      <span className="text-[10px] text-[#78887e] font-semibold w-6 text-right tnum">
                        {stepVal}
                      </span>
                      <div className="flex-1 border-b border-[#edf1ea]" />
                    </div>
                  ))}
                </div>

                <div className="flex-1 ml-7 mr-2 flex items-end justify-around gap-3 pb-10 pt-2 relative z-10">
                  {dailyItems.map((item) => {
                    const heightPct = Math.min(
                      100,
                      Math.round((item.count / dailyAxis.maxVal) * 100)
                    );
                    return (
                      <div
                        key={item.trap_id}
                        className="flex-1 flex flex-col items-center h-full justify-end group cursor-pointer relative"
                        onClick={() => setSelectedTrapId(item.trap_id)}
                      >
                        <div className="opacity-0 group-hover:opacity-100 transition-opacity absolute bottom-full mb-2 bg-[#145334] text-white px-2.5 py-1 rounded-md text-[11px] font-bold whitespace-nowrap pointer-events-none shadow-md z-30">
                          Today: {item.count} PBW | Sheet: {item.raw_sheet_count}
                        </div>
                        <div
                          style={{ height: `${Math.max(heightPct, item.count > 0 ? 3 : 1)}%` }}
                          className={`w-full max-w-[46px] rounded-t-xs transition-all duration-300 ${
                            item.etl_status === 'Reached'
                              ? 'bg-red-600 hover:bg-red-700'
                              : 'bg-[#1f7a42] hover:bg-[#165a39]'
                          }`}
                        />
                        <div className="absolute top-full mt-2 text-center text-[11px] font-bold text-[#111827] pointer-events-none whitespace-nowrap">
                          {item.label}
                        </div>
                      </div>
                    );
                  })}
                </div>
              </div>
            )}
          </div>
          <div className="h-2" />
        </div>

        {/* 2. TOP-RIGHT: Hourly PBW Count (6 AM -> 5 AM Next Morning) */}
        <div className="bg-white rounded-2xl border-2 border-[#dbe3d8] shadow-xs overflow-hidden flex flex-col justify-between">
          <div className="bg-[#145334] px-5 py-3 text-white flex items-center justify-between">
            <h3 className="text-sm font-extrabold tracking-tight">Hourly PBW Count (6 AM → 5 AM)</h3>
            <span className="text-[11px] font-semibold text-emerald-200">
              {selectedTrapId || 'No trap selected'}
            </span>
          </div>

          <div className="p-5 pt-6">
            <div className="relative h-[320px] 2xl:h-[340px] flex items-stretch">
              <div className="w-6 flex items-center justify-center -ml-2">
                <span className="text-[10px] text-[#55645a] font-bold -rotate-90 whitespace-nowrap">
                  New PBW / Hr
                </span>
              </div>

              <div className="absolute left-6 right-0 top-0 bottom-10 flex flex-col justify-between pointer-events-none">
                {hourlyAxis.steps.map((stepVal) => (
                  <div key={stepVal} className="flex items-center gap-2 w-full">
                    <span className="text-[10px] text-[#78887e] font-semibold w-6 text-right tnum">
                      {stepVal}
                    </span>
                    <div className="flex-1 border-b border-[#edf1ea]" />
                  </div>
                ))}
              </div>

              <div className="flex-1 ml-7 mr-1 flex items-end justify-between gap-1 pb-10 pt-2 relative z-10">
                {hourlyItems.map((item, idx) => {
                  const heightPct = Math.min(
                    100,
                    Math.round((item.count / hourlyAxis.maxVal) * 100)
                  );
                  return (
                    <div
                      key={item.slot}
                      className="flex-1 flex flex-col items-center h-full justify-end group cursor-pointer relative"
                    >
                      <div className="opacity-0 group-hover:opacity-100 transition-opacity absolute bottom-full mb-2 bg-[#145334] text-white px-2.5 py-1 rounded-md text-[11px] font-bold whitespace-nowrap pointer-events-none shadow-md z-30">
                        {item.hour}: +{item.count} PBW (Day Total: {item.cumulative})
                      </div>
                      <div
                        style={{ height: `${Math.max(heightPct, item.count > 0 ? 4 : 1)}%` }}
                        className="w-full max-w-[18px] bg-[#1f7a42] hover:bg-[#165a39] rounded-t-xs transition-all duration-300"
                      />
                      {idx % 3 === 0 && (
                        <div className="absolute top-full mt-2 text-center text-[10px] font-semibold text-[#374151] pointer-events-none whitespace-nowrap">
                          {item.hour}
                        </div>
                      )}
                    </div>
                  );
                })}
              </div>
            </div>
          </div>
          <div className="h-2" />
        </div>

        {/* 3. BOTTOM-LEFT: Weekly (7-Day) & Monthly PBW Count */}
        <div className="bg-white rounded-2xl border-2 border-[#dbe3d8] shadow-xs overflow-hidden flex flex-col justify-between">
          <div className="bg-[#145334] px-5 py-2.5 text-white flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <h3 className="text-sm font-extrabold tracking-tight">
                {trendMode === 'weekly' ? 'PBW Weekly Count' : 'PBW Monthly Count'}
              </h3>
              <span className="text-[11px] font-bold bg-emerald-900/90 text-emerald-200 px-2 py-0.5 rounded-md">
                Total: {trendMode === 'weekly' ? weeklyTotal : monthlyTotal}
              </span>
            </div>

            <div className="flex items-center gap-2">
              <div className="inline-flex rounded-lg bg-emerald-900/70 p-0.5 text-[11px] font-bold">
                <button
                  type="button"
                  onClick={() => setTrendMode('weekly')}
                  className={`px-2.5 py-1 rounded-md cursor-pointer transition-colors ${
                    trendMode === 'weekly' ? 'bg-white text-[#145334]' : 'text-emerald-100 hover:text-white'
                  }`}
                >
                  Weekly
                </button>
                <button
                  type="button"
                  onClick={() => setTrendMode('monthly')}
                  className={`px-2.5 py-1 rounded-md cursor-pointer transition-colors ${
                    trendMode === 'monthly' ? 'bg-white text-[#145334]' : 'text-emerald-100 hover:text-white'
                  }`}
                >
                  Monthly
                </button>
              </div>

              {liveTraps.length > 0 && (
                <select
                  value={selectedTrapId}
                  onChange={(e) => setSelectedTrapId(e.target.value)}
                  className="pl-2.5 pr-6 py-1 rounded-lg bg-white text-[#111827] font-bold text-xs focus:outline-none cursor-pointer"
                >
                  {liveTraps.map((t) => (
                    <option key={t.id} value={t.id}>
                      {t.id}
                    </option>
                  ))}
                </select>
              )}
            </div>
          </div>

          <div className="p-5 pt-6">
            <div className="relative h-[320px] 2xl:h-[340px] flex items-stretch">
              <div className="w-6 flex items-center justify-center -ml-2">
                <span className="text-[10px] text-[#55645a] font-bold -rotate-90 whitespace-nowrap">
                  PBW Count
                </span>
              </div>

              <div className="absolute left-6 right-0 top-0 bottom-10 flex flex-col justify-between pointer-events-none">
                {(trendMode === 'weekly' ? weeklyAxis : monthlyAxis).steps.map((stepVal) => (
                  <div key={stepVal} className="flex items-center gap-2 w-full">
                    <span className="text-[10px] text-[#78887e] font-semibold w-6 text-right tnum">
                      {stepVal}
                    </span>
                    <div className="flex-1 border-b border-[#edf1ea]" />
                  </div>
                ))}
              </div>

              <div className="flex-1 ml-7 mr-2 flex items-end justify-around gap-2 pb-10 pt-2 relative z-10">
                {trendMode === 'weekly'
                  ? weeklyDays.map((item) => {
                      const heightPct = Math.min(
                        100,
                        Math.round((item.count / weeklyAxis.maxVal) * 100)
                      );
                      return (
                        <div
                          key={item.date}
                          className="flex-1 flex flex-col items-center h-full justify-end group cursor-pointer relative"
                        >
                          <div className="opacity-0 group-hover:opacity-100 transition-opacity absolute bottom-full mb-2 bg-[#145334] text-white px-2.5 py-1 rounded-md text-[11px] font-bold whitespace-nowrap pointer-events-none shadow-md z-30">
                            {item.date}: {item.count} PBW (ETL: {item.etl_status})
                          </div>
                          <div
                            style={{ height: `${Math.max(heightPct, item.count > 0 ? 3 : 1)}%` }}
                            className={`w-full max-w-[38px] rounded-t-xs transition-all duration-300 ${
                              item.etl_status === 'Reached'
                                ? 'bg-red-600 hover:bg-red-700'
                                : 'bg-[#1f7a42] hover:bg-[#165a39]'
                            }`}
                          />
                          <div className="absolute top-full mt-2 flex flex-col items-center pointer-events-none">
                            <span className="text-xs font-bold text-[#111827] leading-tight">
                              {item.day}
                            </span>
                            <span className="text-[9.5px] font-semibold text-[#55645a] uppercase leading-none">
                              {item.month}
                            </span>
                          </div>
                        </div>
                      );
                    })
                  : monthlyItems.map((item) => {
                      const heightPct = Math.min(
                        100,
                        Math.round((item.count / monthlyAxis.maxVal) * 100)
                      );
                      return (
                        <div
                          key={item.month_key}
                          className="flex-1 flex flex-col items-center h-full justify-end group cursor-pointer relative"
                        >
                          <div className="opacity-0 group-hover:opacity-100 transition-opacity absolute bottom-full mb-2 bg-[#145334] text-white px-2.5 py-1 rounded-md text-[11px] font-bold whitespace-nowrap pointer-events-none shadow-md z-30">
                            {item.label}: {item.count} PBW ({item.etl_reached_days} ETL days)
                          </div>
                          <div
                            style={{ height: `${Math.max(heightPct, item.count > 0 ? 3 : 1)}%` }}
                            className="w-full max-w-[42px] bg-[#1f7a42] hover:bg-[#165a39] rounded-t-xs transition-all duration-300"
                          />
                          <div className="absolute top-full mt-2.5 text-center text-xs font-bold text-[#111827] pointer-events-none whitespace-nowrap">
                            {item.short_label}
                          </div>
                        </div>
                      );
                    })}
              </div>
            </div>
          </div>
          <div className="h-2" />
        </div>

        {/* 4. BOTTOM-RIGHT: Binary ETL Report (Reached / Not Reached Only) */}
        <div className="bg-white rounded-2xl border-2 border-[#dbe3d8] shadow-xs overflow-hidden flex flex-col justify-between">
          <div className="bg-[#145334] px-5 py-3 text-white flex items-center justify-between">
            <h3 className="text-sm font-extrabold tracking-tight">ETL Report (3 Continuous Days ≥ 8)</h3>
            <span className="text-[11px] font-semibold text-emerald-200">
              Binary: Reached / Not Reached
            </span>
          </div>

          <div className="overflow-x-auto flex-1 min-h-[320px] 2xl:min-h-[340px]">
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="bg-[#165a39] text-white font-extrabold text-xs uppercase tracking-wider sticky top-0 z-10">
                  <th className="py-3 px-4">Trap ID</th>
                  <th className="py-3 px-3">District / State</th>
                  <th className="py-3 px-3 text-center">Last 3 Days</th>
                  <th className="py-3 px-3 text-center">Daily Count</th>
                  <th className="py-3 px-3 text-center">ETL Status</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#edf1ea] bg-white">
                {etlRows.length === 0 ? (
                  <tr>
                    <td colSpan={5} className="py-12 text-center text-xs font-semibold text-[#78887e]">
                      No traps active in this scope yet.
                    </td>
                  </tr>
                ) : (
                  etlRows.map((row) => {
                    const isReached = row.etl_status === 'Reached';
                    return (
                      <tr key={row.trap_id} className="hover:bg-[#f6f9f6] transition-colors">
                        <td className="py-3.5 px-4 align-middle">
                          <div className="font-extrabold text-sm text-[#111827]">{row.trap_id}</div>
                          <div className="text-[11px] font-semibold text-[#55645a]">{row.village}</div>
                        </td>
                        <td className="py-3.5 px-3 align-middle">
                          <div className="font-bold text-xs text-[#374151]">{row.district}</div>
                          <div className="text-[11px] font-medium text-[#78887e]">{row.state}</div>
                        </td>
                        <td className="py-3.5 px-3 align-middle text-center font-bold text-xs text-[#374151] tnum">
                          {row.day_minus_2} → {row.day_minus_1} → {row.daily_count}
                        </td>
                        <td className="py-3.5 px-3 align-middle text-center font-black text-base text-[#111827] tnum">
                          {row.daily_count}
                        </td>
                        <td className="py-3.5 px-3 align-middle text-center">
                          <span
                            className={`inline-block px-3 py-1.5 rounded-lg text-xs font-extrabold ${
                              isReached
                                ? 'bg-red-100 text-red-700 border border-red-300'
                                : 'bg-emerald-100 text-[#145334] border border-emerald-200'
                            }`}
                          >
                            {row.etl_status}
                          </span>
                        </td>
                      </tr>
                    );
                  })
                )}
              </tbody>
            </table>
          </div>
        </div>
      </div>
    </div>
  );
}
