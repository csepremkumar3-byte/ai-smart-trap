import React, { useState, useMemo, useEffect, useRef } from 'react';
import {
  Activity,
  AlertTriangle,
  BarChart3,
  Bug,
  CalendarDays,
  CheckCircle2,
  ChevronDown,
  Clock,
  Droplets,
  Gauge,
  MapPin,
  Radio,
  ShieldCheck,
  Thermometer,
} from 'lucide-react';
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

  const heroTrap = useMemo(
    () => liveTraps.find((t) => t.id === selectedTrapId) || liveTraps[0] || null,
    [liveTraps, selectedTrapId]
  );

  const totalTodayCatch = useMemo(
    () => dailyItems.reduce((sum, item) => sum + (item.count || 0), 0),
    [dailyItems]
  );
  const etlReachedCount = useMemo(
    () => etlRows.filter((r) => r.etl_status === 'Reached').length,
    [etlRows]
  );

  const dailyEtlLinePct = Math.min(100, Math.round((8 / dailyAxis.maxVal) * 100));
  const weeklyEtlLinePct = Math.min(100, Math.round((8 / weeklyAxis.maxVal) * 100));

  return (
    <div className="space-y-6 animate-fadeIn">
      {/* Live Connected IoT Telemetry Strip */}
      {heroTrap && (
        <section
          aria-label="Live IoT Trap Telemetry"
          className="relative overflow-hidden rounded-2xl bg-gradient-to-r from-[#0e3c25] via-[#145334] to-[#1a6640] text-white p-5 shadow-[0_10px_28px_-10px_rgba(14,60,37,0.45)] border border-emerald-800/50"
        >
          <div className="relative z-10 flex flex-col xl:flex-row xl:items-center justify-between gap-5">
            <div className="flex items-start sm:items-center gap-3.5">
              <div className="mt-1 sm:mt-0 w-10 h-10 rounded-xl bg-white/10 border border-white/15 flex items-center justify-center shrink-0">
                <Radio className="w-5 h-5 text-emerald-300" aria-hidden="true" />
              </div>
              <div>
                <div className="flex flex-wrap items-center gap-2">
                  <span className="inline-flex items-center gap-1.5 text-[11px] font-semibold uppercase tracking-wider text-emerald-200">
                    <span className="relative flex h-2 w-2">
                      <span className="animate-ping absolute inline-flex h-full w-full rounded-full bg-emerald-400 opacity-75" />
                      <span className="relative inline-flex rounded-full h-2 w-2 bg-emerald-400" />
                    </span>
                    Live Trap Telemetry
                  </span>
                  <span className="text-[11px] font-medium px-2 py-0.5 rounded-md bg-white/10 text-emerald-100 border border-white/15">
                    YOLO11m Active
                  </span>
                  <span
                    className={`inline-flex items-center gap-1.5 text-[11px] font-semibold px-2.5 py-0.5 rounded-full border ${
                      heroTrap.etl_status === 'Reached'
                        ? 'bg-red-500/25 text-red-100 border-red-400/50'
                        : 'bg-emerald-400/20 text-emerald-100 border-emerald-300/40'
                    }`}
                  >
                    <span
                      className={`w-1.5 h-1.5 rounded-full ${
                        heroTrap.etl_status === 'Reached' ? 'bg-red-300' : 'bg-emerald-300'
                      }`}
                    />
                    ETL: {heroTrap.etl_status}
                  </span>
                </div>

                <div className="mt-1 flex flex-wrap items-baseline gap-2.5">
                  <h3 className="font-mono-code text-lg sm:text-xl font-semibold tracking-tight text-white">
                    {heroTrap.id}
                  </h3>
                  <span className="inline-flex items-center gap-1 text-xs font-medium text-emerald-100/85">
                    <MapPin className="w-3.5 h-3.5 text-emerald-300" aria-hidden="true" />
                    {heroTrap.district}, {heroTrap.state}
                  </span>
                </div>
              </div>
            </div>

            <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-5 gap-2.5">
              <div className="bg-black/20 backdrop-blur-xs px-3.5 py-2.5 rounded-xl border border-white/10">
                <div className="flex items-center gap-1.5 text-[11px] font-medium text-emerald-200/90">
                  <Bug className="w-3.5 h-3.5 text-emerald-300" aria-hidden="true" />
                  <span>Today PBW</span>
                </div>
                <div className="font-display text-base font-bold text-white mt-0.5 tnum">
                  {heroTrap.daily_moth_count} <span className="text-xs font-medium text-emerald-200">moths</span>
                </div>
              </div>

              <div className="bg-black/20 backdrop-blur-xs px-3.5 py-2.5 rounded-xl border border-white/10">
                <div className="flex items-center gap-1.5 text-[11px] font-medium text-emerald-200/90">
                  <Thermometer className="w-3.5 h-3.5 text-amber-300" aria-hidden="true" />
                  <span>Temperature</span>
                </div>
                <div className="font-display text-base font-bold text-white mt-0.5 tnum">
                  {heroTrap.temp} °C
                </div>
              </div>

              <div className="bg-black/20 backdrop-blur-xs px-3.5 py-2.5 rounded-xl border border-white/10">
                <div className="flex items-center gap-1.5 text-[11px] font-medium text-emerald-200/90">
                  <Droplets className="w-3.5 h-3.5 text-sky-300" aria-hidden="true" />
                  <span>Humidity</span>
                </div>
                <div className="font-display text-base font-bold text-white mt-0.5 tnum">
                  {heroTrap.humidity} %
                </div>
              </div>

              <div className="bg-black/20 backdrop-blur-xs px-3.5 py-2.5 rounded-xl border border-white/10">
                <div className="flex items-center gap-1.5 text-[11px] font-medium text-emerald-200/90">
                  <Gauge className="w-3.5 h-3.5 text-emerald-300" aria-hidden="true" />
                  <span>Pressure</span>
                </div>
                <div className="font-display text-base font-bold text-white mt-0.5 tnum">
                  {heroTrap.pressure} <span className="text-xs font-medium text-emerald-200">hPa</span>
                </div>
              </div>

              <div className="col-span-2 sm:col-span-1 bg-black/20 backdrop-blur-xs px-3.5 py-2.5 rounded-xl border border-white/10">
                <div className="flex items-center gap-1.5 text-[11px] font-medium text-emerald-200/90">
                  <Clock className="w-3.5 h-3.5 text-emerald-300" aria-hidden="true" />
                  <span>Last Sync</span>
                </div>
                <div className="font-mono-code text-xs font-semibold text-white mt-1 tnum truncate">
                  {heroTrap.last_sync || '—'}
                </div>
              </div>
            </div>
          </div>
        </section>
      )}

      {/* Clean Jurisdiction Filter Toolbar (No Trap Day Window pill) */}
      <div className="bg-white rounded-2xl px-4 py-3 border border-[#dce4dc] shadow-[0_1px_3px_rgba(16,40,28,0.04)] flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-2.5">
          {/* State Dropdown */}
          <div className="relative" ref={stateRef}>
            <button
              type="button"
              disabled={!!currentUserRole?.state}
              onClick={() => {
                setIsStateOpen(!isStateOpen);
                setIsDistrictOpen(false);
              }}
              className="inline-flex items-center gap-2 px-3.5 py-2 rounded-xl border border-[#145334]/30 bg-[#f4f8f5] text-xs font-semibold text-[#145334] cursor-pointer hover:bg-[#eaf3ed] transition-colors disabled:opacity-65 disabled:cursor-not-allowed focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#145334]"
            >
              <span className="text-[#52655a] font-medium">State:</span>
              <span className="font-semibold text-[#111c17]">{selectedState}</span>
              <ChevronDown className="w-3.5 h-3.5 text-[#145334]" aria-hidden="true" />
            </button>

            {isStateOpen && (
              <div className="absolute top-full mt-1.5 left-0 z-50 bg-white rounded-xl border border-[#d6dfd6] shadow-lg py-1.5 min-w-[170px] animate-fadeIn">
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
                        ? 'text-[#145334] font-semibold bg-[#eef7f1]'
                        : 'text-[#28352e] font-medium hover:bg-[#f6faf7]'
                    }`}
                  >
                    <span>{st}</span>
                    {selectedState === st && <CheckCircle2 className="w-3.5 h-3.5 text-[#145334]" />}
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
              className="inline-flex items-center gap-2 px-3.5 py-2 rounded-xl border border-[#d6dfd6] bg-white text-xs font-semibold text-[#15201b] cursor-pointer hover:bg-[#f8faf8] transition-colors disabled:opacity-65 disabled:cursor-not-allowed focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#145334]"
            >
              <span className="text-[#52655a] font-medium">District:</span>
              <span className="font-semibold text-[#111c17]">{selectedDistrict}</span>
              <ChevronDown className="w-3.5 h-3.5 text-[#5c6e63]" aria-hidden="true" />
            </button>

            {isDistrictOpen && (
              <div className="absolute top-full mt-1.5 left-0 z-50 bg-white rounded-xl border border-[#d6dfd6] shadow-lg py-1.5 min-w-[185px] animate-fadeIn max-h-64 overflow-y-auto">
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
                        ? 'text-[#145334] font-semibold bg-[#eef7f1]'
                        : 'text-[#28352e] font-medium hover:bg-[#f6faf7]'
                    }`}
                  >
                    <span>{d}</span>
                    {selectedDistrict === d && <CheckCircle2 className="w-3.5 h-3.5 text-[#145334]" />}
                  </button>
                ))}
              </div>
            )}
          </div>

          {/* Focused Trap Selector */}
          {liveTraps.length > 0 && (
            <div className="inline-flex items-center gap-2 px-3 py-1.5 rounded-xl border border-[#d6dfd6] bg-white">
              <label htmlFor="overview-trap-select" className="text-xs font-medium text-[#52655a]">
                Trap:
              </label>
              <select
                id="overview-trap-select"
                value={selectedTrapId}
                onChange={(e) => setSelectedTrapId(e.target.value)}
                className="font-mono-code text-xs font-semibold text-[#111c17] bg-transparent focus:outline-none cursor-pointer pr-1"
              >
                {liveTraps.map((t) => (
                  <option key={t.id} value={t.id}>
                    {t.id} ({t.district})
                  </option>
                ))}
              </select>
            </div>
          )}
        </div>

        <div className="inline-flex items-center gap-2 text-xs font-medium text-[#52655a]">
          <span className="w-2 h-2 rounded-full bg-emerald-500" />
          <span>Real-time sync active</span>
        </div>
      </div>

      {/* 4 Executive KPI Cards */}
      <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-4">
        <div className="bg-white rounded-2xl p-5 border border-[#dce4dc] shadow-[0_1px_3px_rgba(16,40,28,0.04)] flex items-start justify-between gap-3">
          <div>
            <p className="text-xs font-medium text-[#5c6e63]">Active Traps in Scope</p>
            <p className="font-display text-3xl font-extrabold tracking-tight text-[#111c17] mt-1.5 tnum">
              {liveTraps.length}
            </p>
            <p className="text-xs text-[#6e8075] mt-1">
              {selectedDistrict !== 'All'
                ? `${selectedDistrict} District`
                : selectedState !== 'All'
                  ? `${selectedState} State`
                  : 'All 3 States · 7 Districts'}
            </p>
          </div>
          <div className="w-10 h-10 rounded-xl bg-[#edf6f0] text-[#145334] flex items-center justify-center shrink-0">
            <Activity className="w-5 h-5" aria-hidden="true" />
          </div>
        </div>

        <div className="bg-white rounded-2xl p-5 border border-[#dce4dc] shadow-[0_1px_3px_rgba(16,40,28,0.04)] flex items-start justify-between gap-3">
          <div>
            <p className="text-xs font-medium text-[#5c6e63]">Today&apos;s Daily Catch</p>
            <p className="font-display text-3xl font-extrabold tracking-tight text-[#111c17] mt-1.5 tnum">
              {totalTodayCatch}
            </p>
            <p className="text-xs text-[#6e8075] mt-1">6:00 AM → Next Day 6:00 AM</p>
          </div>
          <div className="w-10 h-10 rounded-xl bg-emerald-50 text-emerald-700 flex items-center justify-center shrink-0">
            <Bug className="w-5 h-5" aria-hidden="true" />
          </div>
        </div>

        <div className="bg-white rounded-2xl p-5 border border-[#dce4dc] shadow-[0_1px_3px_rgba(16,40,28,0.04)] flex items-start justify-between gap-3">
          <div>
            <p className="text-xs font-medium text-[#5c6e63]">Weekly / Monthly Catch</p>
            <div className="mt-1.5 flex items-baseline gap-2">
              <span className="font-display text-3xl font-extrabold tracking-tight text-[#111c17] tnum">
                {weeklyTotal}
              </span>
              <span className="text-sm font-semibold text-[#6e8075] tnum">/ {monthlyTotal}</span>
            </div>
            <p className="text-xs text-[#6e8075] mt-1">7-Day rolling · Current month</p>
          </div>
          <div className="w-10 h-10 rounded-xl bg-blue-50 text-blue-700 flex items-center justify-center shrink-0">
            <CalendarDays className="w-5 h-5" aria-hidden="true" />
          </div>
        </div>

        <div className="bg-white rounded-2xl p-5 border border-[#dce4dc] shadow-[0_1px_3px_rgba(16,40,28,0.04)] flex items-start justify-between gap-3">
          <div>
            <p className="text-xs font-medium text-[#5c6e63]">ETL Threshold Alerts</p>
            <div className="mt-1.5 flex items-baseline gap-2">
              <span
                className={`font-display text-3xl font-extrabold tracking-tight tnum ${
                  etlReachedCount > 0 ? 'text-red-600' : 'text-[#145334]'
                }`}
              >
                {etlReachedCount}
              </span>
              <span className="text-xs font-semibold text-[#6e8075]">
                {etlReachedCount > 0 ? 'Reached' : 'Not Reached'}
              </span>
            </div>
            <p className="text-xs text-[#6e8075] mt-1">3 continuous days ≥ 8 moths</p>
          </div>
          <div
            className={`w-10 h-10 rounded-xl flex items-center justify-center shrink-0 ${
              etlReachedCount > 0
                ? 'bg-red-50 text-red-600'
                : 'bg-[#edf6f0] text-[#145334]'
            }`}
          >
            {etlReachedCount > 0 ? (
              <AlertTriangle className="w-5 h-5" aria-hidden="true" />
            ) : (
              <ShieldCheck className="w-5 h-5" aria-hidden="true" />
            )}
          </div>
        </div>
      </div>

      {/* 2x2 EXECUTIVE ANALYTICS GRID */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">
        {/* 1. TOP-LEFT: PBW Daily Count (6 AM -> Next Day 6 AM) */}
        <article className="bg-white rounded-2xl border border-[#dce4dc] shadow-[0_2px_8px_rgba(16,40,28,0.04)] overflow-hidden flex flex-col">
          <div className="px-5 py-4 border-b border-[#eaf0ea] flex items-center justify-between gap-3">
            <div className="flex items-center gap-2.5">
              <span className="w-1 h-5 rounded-full bg-[#145334]" />
              <div>
                <h3 className="font-display text-sm font-bold text-[#111c17] leading-snug">
                  PBW Daily Count
                </h3>
                <p className="text-[11px] font-medium text-[#6e8075]">
                  Per trap · 6:00 AM to Next Day 6:00 AM IST
                </p>
              </div>
            </div>
            <span className="font-mono-code text-[11px] font-medium px-2.5 py-1 rounded-lg bg-[#f3f7f4] text-[#3c5044] border border-[#e0e8e1] tnum">
              {overview?.trap_day || 'Today'}
            </span>
          </div>

          <div className="p-5 pt-6 flex-1">
            {dailyItems.length === 0 ? (
              <div className="h-[300px] flex flex-col items-center justify-center text-center gap-2 text-[#6e8075]">
                <BarChart3 className="w-8 h-8 text-[#b8c6bc]" aria-hidden="true" />
                <p className="text-xs font-medium">
                  {isLoading ? 'Loading live trap counts…' : 'No active traps in selected scope yet.'}
                </p>
              </div>
            ) : (
              <div className="relative h-[300px] flex items-stretch">
                <div className="w-6 flex items-center justify-center -ml-2">
                  <span className="text-[11px] text-[#64756b] font-medium -rotate-90 whitespace-nowrap">
                    PBW Count
                  </span>
                </div>

                {/* Gridlines */}
                <div className="absolute left-7 right-0 top-0 bottom-10 flex flex-col justify-between pointer-events-none">
                  {dailyAxis.steps.map((stepVal) => (
                    <div key={stepVal} className="flex items-center gap-2 w-full">
                      <span className="text-[11px] text-[#7a8b80] font-medium w-7 text-right tnum">
                        {stepVal}
                      </span>
                      <div className="flex-1 border-b border-dashed border-[#e8eee8]" />
                    </div>
                  ))}
                </div>

                {/* ETL = 8 Reference Line */}
                <div
                  style={{ bottom: `calc(40px + ${dailyEtlLinePct}% * 0.84)` }}
                  className="absolute left-16 right-0 border-t border-dashed border-amber-500/75 pointer-events-none z-10 flex justify-end"
                >
                  <span className="-mt-4 text-[10px] font-semibold px-1.5 py-0.5 rounded bg-amber-50 text-amber-700 border border-amber-200/80">
                    ETL ≥ 8
                  </span>
                </div>

                <div className="flex-1 ml-9 mr-2 flex items-end justify-around gap-4 pb-10 pt-2 relative z-20">
                  {dailyItems.map((item) => {
                    const heightPct = Math.min(
                      100,
                      Math.round((item.count / dailyAxis.maxVal) * 100)
                    );
                    const isReached = item.etl_status === 'Reached';
                    return (
                      <div
                        key={item.trap_id}
                        className="flex-1 flex flex-col items-center h-full justify-end group cursor-pointer relative"
                        onClick={() => setSelectedTrapId(item.trap_id)}
                      >
                        <div className="opacity-0 group-hover:opacity-100 transition-opacity absolute bottom-full mb-2 bg-[#111c17] text-white px-3 py-1.5 rounded-lg text-[11px] font-medium whitespace-nowrap pointer-events-none shadow-lg z-30 tnum">
                          Today: <strong className="font-bold">{item.count}</strong> PBW · Sheet:{' '}
                          <strong className="font-bold">{item.raw_sheet_count}</strong>
                        </div>
                        {item.count > 0 && (
                          <span className="text-[11px] font-bold text-[#1f2e26] mb-1 tnum">
                            {item.count}
                          </span>
                        )}
                        <div
                          style={{ height: `${Math.max(heightPct, item.count > 0 ? 4 : 1.5)}%` }}
                          className={`w-full max-w-[44px] rounded-t-md transition-all duration-300 ${
                            isReached
                              ? 'bg-gradient-to-t from-red-700 to-red-500 group-hover:from-red-800 group-hover:to-red-600'
                              : 'bg-gradient-to-t from-[#145334] to-[#248a54] group-hover:from-[#0f4028] group-hover:to-[#1d7546]'
                          }`}
                        />
                        <div className="absolute top-full mt-2.5 text-center text-xs font-semibold text-[#23322a] pointer-events-none whitespace-nowrap">
                          {item.label}
                        </div>
                      </div>
                    );
                  })}
                </div>
              </div>
            )}
          </div>
        </article>

        {/* 2. TOP-RIGHT: Hourly PBW Count (6 AM -> 5 AM Next Morning) */}
        <article className="bg-white rounded-2xl border border-[#dce4dc] shadow-[0_2px_8px_rgba(16,40,28,0.04)] overflow-hidden flex flex-col">
          <div className="px-5 py-4 border-b border-[#eaf0ea] flex items-center justify-between gap-3">
            <div className="flex items-center gap-2.5">
              <span className="w-1 h-5 rounded-full bg-[#1f7a42]" />
              <div>
                <h3 className="font-display text-sm font-bold text-[#111c17] leading-snug">
                  Hourly PBW Catch
                </h3>
                <p className="text-[11px] font-medium text-[#6e8075]">
                  24-hour distribution · 6:00 AM to 5:00 AM
                </p>
              </div>
            </div>
            <span className="font-mono-code text-[11px] font-medium px-2.5 py-1 rounded-lg bg-[#f3f7f4] text-[#3c5044] border border-[#e0e8e1]">
              {selectedTrapId || 'No trap'}
            </span>
          </div>

          <div className="p-5 pt-6 flex-1">
            <div className="relative h-[300px] flex items-stretch">
              <div className="w-6 flex items-center justify-center -ml-2">
                <span className="text-[11px] text-[#64756b] font-medium -rotate-90 whitespace-nowrap">
                  New PBW / Hr
                </span>
              </div>

              <div className="absolute left-7 right-0 top-0 bottom-10 flex flex-col justify-between pointer-events-none">
                {hourlyAxis.steps.map((stepVal) => (
                  <div key={stepVal} className="flex items-center gap-2 w-full">
                    <span className="text-[11px] text-[#7a8b80] font-medium w-7 text-right tnum">
                      {stepVal}
                    </span>
                    <div className="flex-1 border-b border-dashed border-[#e8eee8]" />
                  </div>
                ))}
              </div>

              <div className="flex-1 ml-9 mr-1 flex items-end justify-between gap-1 pb-10 pt-2 relative z-10">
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
                      <div className="opacity-0 group-hover:opacity-100 transition-opacity absolute bottom-full mb-2 bg-[#111c17] text-white px-2.5 py-1.5 rounded-lg text-[11px] font-medium whitespace-nowrap pointer-events-none shadow-lg z-30 tnum">
                        {item.hour}: <strong className="font-bold">+{item.count}</strong> PBW · Total:{' '}
                        <strong className="font-bold">{item.cumulative}</strong>
                      </div>
                      <div
                        style={{ height: `${Math.max(heightPct, item.count > 0 ? 4 : 1.5)}%` }}
                        className="w-full max-w-[16px] bg-gradient-to-t from-[#145334] to-[#2a965c] group-hover:from-[#0f4028] group-hover:to-[#1d7546] rounded-t-sm transition-all duration-300"
                      />
                      {idx % 3 === 0 && (
                        <div className="absolute top-full mt-2.5 text-center text-[10.5px] font-medium text-[#52655a] pointer-events-none whitespace-nowrap">
                          {item.hour}
                        </div>
                      )}
                    </div>
                  );
                })}
              </div>
            </div>
          </div>
        </article>

        {/* 3. BOTTOM-LEFT: Weekly (7-Day) & Monthly PBW Count */}
        <article className="bg-white rounded-2xl border border-[#dce4dc] shadow-[0_2px_8px_rgba(16,40,28,0.04)] overflow-hidden flex flex-col">
          <div className="px-5 py-3.5 border-b border-[#eaf0ea] flex flex-wrap items-center justify-between gap-3">
            <div className="flex items-center gap-2.5">
              <span className="w-1 h-5 rounded-full bg-[#145334]" />
              <div>
                <h3 className="font-display text-sm font-bold text-[#111c17] leading-snug">
                  {trendMode === 'weekly' ? 'PBW Weekly Count' : 'PBW Monthly Count'}
                </h3>
                <p className="text-[11px] font-medium text-[#6e8075] tnum">
                  Total:{' '}
                  <span className="font-semibold text-[#145334]">
                    {trendMode === 'weekly' ? weeklyTotal : monthlyTotal} PBW
                  </span>
                </p>
              </div>
            </div>

            <div
              role="tablist"
              aria-label="Trend period"
              className="inline-flex rounded-xl bg-[#eef3ef] p-1 border border-[#dce4dc]"
            >
              <button
                type="button"
                role="tab"
                aria-selected={trendMode === 'weekly'}
                onClick={() => setTrendMode('weekly')}
                className={`px-3 py-1 rounded-lg text-xs font-semibold cursor-pointer transition-all ${
                  trendMode === 'weekly'
                    ? 'bg-[#145334] text-white shadow-xs'
                    : 'text-[#4c5e53] hover:text-[#111c17]'
                }`}
              >
                Weekly
              </button>
              <button
                type="button"
                role="tab"
                aria-selected={trendMode === 'monthly'}
                onClick={() => setTrendMode('monthly')}
                className={`px-3 py-1 rounded-lg text-xs font-semibold cursor-pointer transition-all ${
                  trendMode === 'monthly'
                    ? 'bg-[#145334] text-white shadow-xs'
                    : 'text-[#4c5e53] hover:text-[#111c17]'
                }`}
              >
                Monthly
              </button>
            </div>
          </div>

          <div className="p-5 pt-6 flex-1">
            <div className="relative h-[300px] flex items-stretch">
              <div className="w-6 flex items-center justify-center -ml-2">
                <span className="text-[11px] text-[#64756b] font-medium -rotate-90 whitespace-nowrap">
                  PBW Count
                </span>
              </div>

              <div className="absolute left-7 right-0 top-0 bottom-10 flex flex-col justify-between pointer-events-none">
                {(trendMode === 'weekly' ? weeklyAxis : monthlyAxis).steps.map((stepVal) => (
                  <div key={stepVal} className="flex items-center gap-2 w-full">
                    <span className="text-[11px] text-[#7a8b80] font-medium w-7 text-right tnum">
                      {stepVal}
                    </span>
                    <div className="flex-1 border-b border-dashed border-[#e8eee8]" />
                  </div>
                ))}
              </div>

              {trendMode === 'weekly' && (
                <div
                  style={{ bottom: `calc(40px + ${weeklyEtlLinePct}% * 0.84)` }}
                  className="absolute left-16 right-0 border-t border-dashed border-amber-500/75 pointer-events-none z-10 flex justify-end"
                >
                  <span className="-mt-4 text-[10px] font-semibold px-1.5 py-0.5 rounded bg-amber-50 text-amber-700 border border-amber-200/80">
                    ETL ≥ 8
                  </span>
                </div>
              )}

              <div className="flex-1 ml-9 mr-2 flex items-end justify-around gap-2.5 pb-10 pt-2 relative z-20">
                {trendMode === 'weekly'
                  ? weeklyDays.map((item) => {
                      const heightPct = Math.min(
                        100,
                        Math.round((item.count / weeklyAxis.maxVal) * 100)
                      );
                      const isReached = item.etl_status === 'Reached';
                      return (
                        <div
                          key={item.date}
                          className="flex-1 flex flex-col items-center h-full justify-end group cursor-pointer relative"
                        >
                          <div className="opacity-0 group-hover:opacity-100 transition-opacity absolute bottom-full mb-2 bg-[#111c17] text-white px-3 py-1.5 rounded-lg text-[11px] font-medium whitespace-nowrap pointer-events-none shadow-lg z-30 tnum">
                            {item.date}: <strong className="font-bold">{item.count}</strong> PBW · ETL:{' '}
                            <strong className="font-bold">{item.etl_status}</strong>
                          </div>
                          {item.count > 0 && (
                            <span className="text-[11px] font-bold text-[#1f2e26] mb-1 tnum">
                              {item.count}
                            </span>
                          )}
                          <div
                            style={{ height: `${Math.max(heightPct, item.count > 0 ? 4 : 1.5)}%` }}
                            className={`w-full max-w-[36px] rounded-t-md transition-all duration-300 ${
                              isReached
                                ? 'bg-gradient-to-t from-red-700 to-red-500'
                                : 'bg-gradient-to-t from-[#145334] to-[#248a54]'
                            }`}
                          />
                          <div className="absolute top-full mt-2 flex flex-col items-center pointer-events-none">
                            <span className="text-xs font-semibold text-[#1f2e26] leading-tight tnum">
                              {item.day}
                            </span>
                            <span className="text-[10px] font-medium text-[#6e8075] uppercase leading-tight">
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
                          <div className="opacity-0 group-hover:opacity-100 transition-opacity absolute bottom-full mb-2 bg-[#111c17] text-white px-3 py-1.5 rounded-lg text-[11px] font-medium whitespace-nowrap pointer-events-none shadow-lg z-30 tnum">
                            {item.label}: <strong className="font-bold">{item.count}</strong> PBW ({item.etl_reached_days} ETL days)
                          </div>
                          {item.count > 0 && (
                            <span className="text-[11px] font-bold text-[#1f2e26] mb-1 tnum">
                              {item.count}
                            </span>
                          )}
                          <div
                            style={{ height: `${Math.max(heightPct, item.count > 0 ? 4 : 1.5)}%` }}
                            className="w-full max-w-[40px] bg-gradient-to-t from-[#145334] to-[#248a54] rounded-t-md transition-all duration-300"
                          />
                          <div className="absolute top-full mt-2.5 text-center text-xs font-semibold text-[#1f2e26] pointer-events-none whitespace-nowrap">
                            {item.short_label}
                          </div>
                        </div>
                      );
                    })}
              </div>
            </div>
          </div>
        </article>

        {/* 4. BOTTOM-RIGHT: Accessible Binary ETL Report (Reached / Not Reached Only) */}
        <article className="bg-white rounded-2xl border border-[#dce4dc] shadow-[0_2px_8px_rgba(16,40,28,0.04)] overflow-hidden flex flex-col">
          <div className="px-5 py-4 border-b border-[#eaf0ea] flex items-center justify-between gap-3">
            <div className="flex items-center gap-2.5">
              <span className="w-1 h-5 rounded-full bg-[#145334]" />
              <div>
                <h3 id="overview-etl-heading" className="font-display text-sm font-bold text-[#111c17] leading-snug">
                  ETL Status Report
                </h3>
                <p className="text-[11px] font-medium text-[#6e8075]">
                  3 continuous trap days ≥ 8 moths/day
                </p>
              </div>
            </div>
            <span className="text-[11px] font-semibold px-2.5 py-1 rounded-lg bg-[#f3f7f4] text-[#3c5044] border border-[#e0e8e1]">
              {etlRows.length} Trap{etlRows.length === 1 ? '' : 's'}
            </span>
          </div>

          <div
            tabIndex={0}
            role="region"
            aria-labelledby="overview-etl-heading"
            className="overflow-x-auto flex-1 min-h-[300px] focus-visible:outline-2 focus-visible:outline-inset focus-visible:outline-[#145334]"
          >
            <table className="w-full min-w-[520px] text-left border-collapse">
              <caption className="sr-only">
                Trap-wise Economic Threshold Level status over the last three continuous days
              </caption>
              <thead className="sticky top-0 z-10 bg-[#f7faf8] border-b border-[#e4ece5]">
                <tr className="text-[11px] font-semibold text-[#52655a] uppercase tracking-wider">
                  <th scope="col" className="py-3 px-4">Trap ID</th>
                  <th scope="col" className="py-3 px-3">Location</th>
                  <th scope="col" className="py-3 px-3 text-center">Last 3 Days</th>
                  <th scope="col" className="py-3 px-3 text-right">Today</th>
                  <th scope="col" className="py-3 px-4 text-center">ETL Status</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#edf2ed] bg-white text-sm">
                {etlRows.length === 0 ? (
                  <tr>
                    <td colSpan={5} className="py-16 text-center text-xs font-medium text-[#6e8075]">
                      No traps active in this scope yet.
                    </td>
                  </tr>
                ) : (
                  etlRows.map((row) => {
                    const isReached = row.etl_status === 'Reached';
                    return (
                      <tr key={row.trap_id} className="hover:bg-[#f8fbf9] transition-colors">
                        <th scope="row" className="py-3.5 px-4 align-middle font-normal text-left">
                          <div className="font-mono-code text-xs font-semibold text-[#111c17]">
                            {row.trap_id}
                          </div>
                          <div className="text-[11px] font-medium text-[#6e8075] mt-0.5">
                            {row.village}
                          </div>
                        </th>
                        <td className="py-3.5 px-3 align-middle">
                          <div className="text-xs font-semibold text-[#23322a]">{row.district}</div>
                          <div className="text-[11px] font-medium text-[#75877c]">{row.state}</div>
                        </td>
                        <td className="py-3.5 px-3 align-middle text-center">
                          <span className="inline-flex items-center gap-1.5 font-mono-code text-xs font-medium text-[#37483e] bg-[#f4f7f5] px-2.5 py-1 rounded-lg border border-[#e5ede6] tnum">
                            <span>{row.day_minus_2}</span>
                            <span className="text-[#95a69b]">→</span>
                            <span>{row.day_minus_1}</span>
                            <span className="text-[#95a69b]">→</span>
                            <span className="font-semibold text-[#111c17]">{row.daily_count}</span>
                          </span>
                        </td>
                        <td className="py-3.5 px-3 align-middle text-right font-display font-bold text-base text-[#111c17] tnum">
                          {row.daily_count}
                        </td>
                        <td className="py-3.5 px-4 align-middle text-center">
                          <span
                            className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full text-xs font-semibold ${
                              isReached
                                ? 'bg-red-50 text-red-700 border border-red-200'
                                : 'bg-emerald-50 text-[#145334] border border-emerald-200'
                            }`}
                          >
                            <span
                              className={`w-1.5 h-1.5 rounded-full ${
                                isReached ? 'bg-red-500' : 'bg-emerald-500'
                              }`}
                            />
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
        </article>
      </div>
    </div>
  );
}
