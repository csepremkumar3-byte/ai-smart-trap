import React, { useState, useMemo, useEffect, useRef } from 'react';
import { Check, ChevronDown } from 'lucide-react';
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
    <div className="space-y-5 animate-fadeIn">
      {/* Clean Filter Bar */}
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
            className="inline-flex items-center gap-2 px-3.5 py-2 rounded-xl border border-[#d4ddd5] bg-white text-xs text-[#15201b] cursor-pointer hover:border-[#145334]/50 transition-colors disabled:opacity-65 disabled:cursor-not-allowed focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#145334]"
          >
            <span className="text-[#5c6e63] font-medium">State</span>
            <span className="font-semibold text-[#111c17]">{selectedState}</span>
            <ChevronDown className="w-3.5 h-3.5 text-[#5c6e63]" aria-hidden="true" />
          </button>

          {isStateOpen && (
            <div className="absolute top-full mt-1.5 left-0 z-50 bg-white rounded-xl border border-[#d6dfd6] shadow-lg py-1 min-w-[165px] animate-fadeIn">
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
                  {selectedState === st && <Check className="w-3.5 h-3.5 text-[#145334]" aria-hidden="true" />}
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
            className="inline-flex items-center gap-2 px-3.5 py-2 rounded-xl border border-[#d4ddd5] bg-white text-xs text-[#15201b] cursor-pointer hover:border-[#145334]/50 transition-colors disabled:opacity-65 disabled:cursor-not-allowed focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#145334]"
          >
            <span className="text-[#5c6e63] font-medium">District</span>
            <span className="font-semibold text-[#111c17]">{selectedDistrict}</span>
            <ChevronDown className="w-3.5 h-3.5 text-[#5c6e63]" aria-hidden="true" />
          </button>

          {isDistrictOpen && (
            <div className="absolute top-full mt-1.5 left-0 z-50 bg-white rounded-xl border border-[#d6dfd6] shadow-lg py-1 min-w-[180px] animate-fadeIn max-h-64 overflow-y-auto">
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
                  {selectedDistrict === d && <Check className="w-3.5 h-3.5 text-[#145334]" aria-hidden="true" />}
                </button>
              ))}
            </div>
          )}
        </div>

        {/* Trap Selector */}
        {liveTraps.length > 0 && (
          <div className="inline-flex items-center gap-2 px-3.5 py-2 rounded-xl border border-[#d4ddd5] bg-white">
            <label htmlFor="overview-trap-select" className="text-xs font-medium text-[#5c6e63]">
              Trap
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

      {/* 4 Clean KPI Cards (Typography-First, Zero Icon Clutter) */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
        <div className="bg-white rounded-2xl p-5 border border-[#dce4dc] shadow-[0_1px_2px_rgba(16,40,28,0.03)]">
          <p className="text-xs font-medium text-[#5c6e63]">Active Traps</p>
          <p className="font-display text-3xl font-bold tracking-tight text-[#111c17] mt-1.5 tnum">
            {liveTraps.length}
          </p>
          <p className="text-xs text-[#73857a] mt-1">
            {selectedDistrict !== 'All'
              ? selectedDistrict
              : selectedState !== 'All'
                ? selectedState
                : '3 States · 7 Districts'}
          </p>
        </div>

        <div className="bg-white rounded-2xl p-5 border border-[#dce4dc] shadow-[0_1px_2px_rgba(16,40,28,0.03)]">
          <p className="text-xs font-medium text-[#5c6e63]">Daily Catch</p>
          <p className="font-display text-3xl font-bold tracking-tight text-[#111c17] mt-1.5 tnum">
            {totalTodayCatch}
          </p>
          <p className="text-xs text-[#73857a] mt-1">6 AM – 6 AM IST</p>
        </div>

        <div className="bg-white rounded-2xl p-5 border border-[#dce4dc] shadow-[0_1px_2px_rgba(16,40,28,0.03)]">
          <p className="text-xs font-medium text-[#5c6e63]">Weekly / Monthly</p>
          <div className="mt-1.5 flex items-baseline gap-1.5">
            <span className="font-display text-3xl font-bold tracking-tight text-[#111c17] tnum">
              {weeklyTotal}
            </span>
            <span className="text-sm font-semibold text-[#73857a] tnum">/ {monthlyTotal}</span>
          </div>
          <p className="text-xs text-[#73857a] mt-1">7-day · Current month</p>
        </div>

        <div className="bg-white rounded-2xl p-5 border border-[#dce4dc] shadow-[0_1px_2px_rgba(16,40,28,0.03)]">
          <p className="text-xs font-medium text-[#5c6e63]">ETL Status</p>
          <div className="mt-1.5 flex items-baseline gap-2">
            <span
              className={`font-display text-3xl font-bold tracking-tight tnum ${
                etlReachedCount > 0 ? 'text-red-600' : 'text-[#145334]'
              }`}
            >
              {etlReachedCount}
            </span>
            <span
              className={`text-xs font-semibold ${
                etlReachedCount > 0 ? 'text-red-600' : 'text-[#145334]'
              }`}
            >
              {etlReachedCount > 0 ? 'Reached' : 'Not Reached'}
            </span>
          </div>
          <p className="text-xs text-[#73857a] mt-1">3 continuous days ≥ 8</p>
        </div>
      </div>

      {/* 2x2 ANALYTICS GRID */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">
        {/* 1. PBW Daily Count */}
        <article className="bg-white rounded-2xl border border-[#dce4dc] shadow-[0_1px_3px_rgba(16,40,28,0.04)] overflow-hidden flex flex-col">
          <div className="px-5 py-4 border-b border-[#edf2ed] flex items-center justify-between gap-3">
            <h3 className="font-display text-sm font-bold text-[#111c17]">
              PBW Daily Count
            </h3>
            <span className="font-mono-code text-xs font-medium text-[#64756b] tnum">
              {overview?.trap_day || 'Today'}
            </span>
          </div>

          <div className="p-5 pt-6 flex-1">
            {dailyItems.length === 0 ? (
              <div className="h-[290px] flex items-center justify-center text-xs font-medium text-[#73857a]">
                {isLoading ? 'Loading trap counts…' : 'No active traps in selected scope.'}
              </div>
            ) : (
              <div className="relative h-[290px] flex items-stretch">
                <div className="w-5 flex items-center justify-center -ml-1">
                  <span className="text-[11px] text-[#73857a] font-medium -rotate-90 whitespace-nowrap">
                    PBW Count
                  </span>
                </div>

                <div className="absolute left-6 right-0 top-0 bottom-10 flex flex-col justify-between pointer-events-none">
                  {dailyAxis.steps.map((stepVal) => (
                    <div key={stepVal} className="flex items-center gap-2 w-full">
                      <span className="text-[11px] text-[#7a8b80] font-medium w-7 text-right tnum">
                        {stepVal}
                      </span>
                      <div className="flex-1 border-b border-dashed border-[#eaeFEA]" />
                    </div>
                  ))}
                </div>

                <div
                  style={{ bottom: `calc(40px + ${dailyEtlLinePct}% * 0.84)` }}
                  className="absolute left-16 right-0 border-t border-dashed border-amber-500/70 pointer-events-none z-10 flex justify-end"
                >
                  <span className="-mt-4 text-[10px] font-semibold px-1.5 py-0.5 rounded bg-amber-50 text-amber-700">
                    ETL 8
                  </span>
                </div>

                <div className="flex-1 ml-8 mr-2 flex items-end justify-around gap-4 pb-10 pt-2 relative z-20">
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
                        <div className="opacity-0 group-hover:opacity-100 transition-opacity absolute bottom-full mb-2 bg-[#111c17] text-white px-2.5 py-1.5 rounded-lg text-[11px] font-medium whitespace-nowrap pointer-events-none shadow-md z-30 tnum">
                          Today: {item.count} · Sheet: {item.raw_sheet_count}
                        </div>
                        {item.count > 0 && (
                          <span className="text-[11px] font-semibold text-[#1f2e26] mb-1 tnum">
                            {item.count}
                          </span>
                        )}
                        <div
                          style={{ height: `${Math.max(heightPct, item.count > 0 ? 4 : 1.5)}%` }}
                          className={`w-full max-w-[42px] rounded-t-md transition-all duration-300 ${
                            isReached
                              ? 'bg-red-600 group-hover:bg-red-700'
                              : 'bg-[#145334] group-hover:bg-[#1b6d44]'
                          }`}
                        />
                        <div className="absolute top-full mt-2.5 text-center text-xs font-medium text-[#23322a] pointer-events-none whitespace-nowrap">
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

        {/* 2. Hourly PBW Catch (6 AM -> 5 AM) */}
        <article className="bg-white rounded-2xl border border-[#dce4dc] shadow-[0_1px_3px_rgba(16,40,28,0.04)] overflow-hidden flex flex-col">
          <div className="px-5 py-4 border-b border-[#edf2ed] flex items-center justify-between gap-3">
            <h3 className="font-display text-sm font-bold text-[#111c17]">
              Hourly PBW Catch
            </h3>
            <span className="font-mono-code text-xs font-medium text-[#64756b]">
              {selectedTrapId || '—'}
            </span>
          </div>

          <div className="p-5 pt-6 flex-1">
            <div className="relative h-[290px] flex items-stretch">
              <div className="w-5 flex items-center justify-center -ml-1">
                <span className="text-[11px] text-[#73857a] font-medium -rotate-90 whitespace-nowrap">
                  PBW / Hr
                </span>
              </div>

              <div className="absolute left-6 right-0 top-0 bottom-10 flex flex-col justify-between pointer-events-none">
                {hourlyAxis.steps.map((stepVal) => (
                  <div key={stepVal} className="flex items-center gap-2 w-full">
                    <span className="text-[11px] text-[#7a8b80] font-medium w-7 text-right tnum">
                      {stepVal}
                    </span>
                    <div className="flex-1 border-b border-dashed border-[#eaefea]" />
                  </div>
                ))}
              </div>

              <div className="flex-1 ml-8 mr-1 flex items-end justify-between gap-1 pb-10 pt-2 relative z-10">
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
                      <div className="opacity-0 group-hover:opacity-100 transition-opacity absolute bottom-full mb-2 bg-[#111c17] text-white px-2.5 py-1.5 rounded-lg text-[11px] font-medium whitespace-nowrap pointer-events-none shadow-md z-30 tnum">
                        {item.hour}: +{item.count} (Total {item.cumulative})
                      </div>
                      <div
                        style={{ height: `${Math.max(heightPct, item.count > 0 ? 4 : 1.5)}%` }}
                        className="w-full max-w-[14px] bg-[#1c6b43] group-hover:bg-[#145334] rounded-t-sm transition-all duration-300"
                      />
                      {idx % 3 === 0 && (
                        <div className="absolute top-full mt-2.5 text-center text-[10.5px] font-medium text-[#5c6e63] pointer-events-none whitespace-nowrap">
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

        {/* 3. Weekly / Monthly Trend */}
        <article className="bg-white rounded-2xl border border-[#dce4dc] shadow-[0_1px_3px_rgba(16,40,28,0.04)] overflow-hidden flex flex-col">
          <div className="px-5 py-3.5 border-b border-[#edf2ed] flex items-center justify-between gap-3">
            <div className="flex items-baseline gap-2.5">
              <h3 className="font-display text-sm font-bold text-[#111c17]">
                {trendMode === 'weekly' ? 'PBW Weekly Count' : 'PBW Monthly Count'}
              </h3>
              <span className="text-xs font-semibold text-[#145334] tnum">
                {trendMode === 'weekly' ? weeklyTotal : monthlyTotal}
              </span>
            </div>

            <div
              role="tablist"
              aria-label="Trend period"
              className="inline-flex rounded-lg bg-[#f1f5f2] p-0.5 border border-[#dce4dc]"
            >
              <button
                type="button"
                role="tab"
                aria-selected={trendMode === 'weekly'}
                onClick={() => setTrendMode('weekly')}
                className={`px-3 py-1 rounded-md text-xs font-semibold cursor-pointer transition-colors ${
                  trendMode === 'weekly'
                    ? 'bg-[#145334] text-white'
                    : 'text-[#52655a] hover:text-[#111c17]'
                }`}
              >
                Weekly
              </button>
              <button
                type="button"
                role="tab"
                aria-selected={trendMode === 'monthly'}
                onClick={() => setTrendMode('monthly')}
                className={`px-3 py-1 rounded-md text-xs font-semibold cursor-pointer transition-colors ${
                  trendMode === 'monthly'
                    ? 'bg-[#145334] text-white'
                    : 'text-[#52655a] hover:text-[#111c17]'
                }`}
              >
                Monthly
              </button>
            </div>
          </div>

          <div className="p-5 pt-6 flex-1">
            <div className="relative h-[290px] flex items-stretch">
              <div className="w-5 flex items-center justify-center -ml-1">
                <span className="text-[11px] text-[#73857a] font-medium -rotate-90 whitespace-nowrap">
                  PBW Count
                </span>
              </div>

              <div className="absolute left-6 right-0 top-0 bottom-10 flex flex-col justify-between pointer-events-none">
                {(trendMode === 'weekly' ? weeklyAxis : monthlyAxis).steps.map((stepVal) => (
                  <div key={stepVal} className="flex items-center gap-2 w-full">
                    <span className="text-[11px] text-[#7a8b80] font-medium w-7 text-right tnum">
                      {stepVal}
                    </span>
                    <div className="flex-1 border-b border-dashed border-[#eaefea]" />
                  </div>
                ))}
              </div>

              {trendMode === 'weekly' && (
                <div
                  style={{ bottom: `calc(40px + ${weeklyEtlLinePct}% * 0.84)` }}
                  className="absolute left-16 right-0 border-t border-dashed border-amber-500/70 pointer-events-none z-10 flex justify-end"
                >
                  <span className="-mt-4 text-[10px] font-semibold px-1.5 py-0.5 rounded bg-amber-50 text-amber-700">
                    ETL 8
                  </span>
                </div>
              )}

              <div className="flex-1 ml-8 mr-2 flex items-end justify-around gap-2.5 pb-10 pt-2 relative z-20">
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
                          <div className="opacity-0 group-hover:opacity-100 transition-opacity absolute bottom-full mb-2 bg-[#111c17] text-white px-2.5 py-1.5 rounded-lg text-[11px] font-medium whitespace-nowrap pointer-events-none shadow-md z-30 tnum">
                            {item.date}: {item.count} · {item.etl_status}
                          </div>
                          {item.count > 0 && (
                            <span className="text-[11px] font-semibold text-[#1f2e26] mb-1 tnum">
                              {item.count}
                            </span>
                          )}
                          <div
                            style={{ height: `${Math.max(heightPct, item.count > 0 ? 4 : 1.5)}%` }}
                            className={`w-full max-w-[34px] rounded-t-md transition-all duration-300 ${
                              isReached
                                ? 'bg-red-600 group-hover:bg-red-700'
                                : 'bg-[#145334] group-hover:bg-[#1b6d44]'
                            }`}
                          />
                          <div className="absolute top-full mt-2 flex flex-col items-center pointer-events-none">
                            <span className="text-xs font-semibold text-[#1f2e26] leading-tight tnum">
                              {item.day}
                            </span>
                            <span className="text-[10px] font-medium text-[#73857a] uppercase leading-tight">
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
                          <div className="opacity-0 group-hover:opacity-100 transition-opacity absolute bottom-full mb-2 bg-[#111c17] text-white px-2.5 py-1.5 rounded-lg text-[11px] font-medium whitespace-nowrap pointer-events-none shadow-md z-30 tnum">
                            {item.label}: {item.count} ({item.etl_reached_days} ETL days)
                          </div>
                          {item.count > 0 && (
                            <span className="text-[11px] font-semibold text-[#1f2e26] mb-1 tnum">
                              {item.count}
                            </span>
                          )}
                          <div
                            style={{ height: `${Math.max(heightPct, item.count > 0 ? 4 : 1.5)}%` }}
                            className="w-full max-w-[38px] bg-[#145334] group-hover:bg-[#1b6d44] rounded-t-md transition-all duration-300"
                          />
                          <div className="absolute top-full mt-2.5 text-center text-xs font-medium text-[#1f2e26] pointer-events-none whitespace-nowrap">
                            {item.short_label}
                          </div>
                        </div>
                      );
                    })}
              </div>
            </div>
          </div>
        </article>

        {/* 4. ETL Status Report Table */}
        <article className="bg-white rounded-2xl border border-[#dce4dc] shadow-[0_1px_3px_rgba(16,40,28,0.04)] overflow-hidden flex flex-col">
          <div className="px-5 py-4 border-b border-[#edf2ed] flex items-center justify-between gap-3">
            <h3 id="overview-etl-heading" className="font-display text-sm font-bold text-[#111c17]">
              ETL Status Report
            </h3>
            <span className="text-xs font-medium text-[#64756b]">
              3 continuous days ≥ 8
            </span>
          </div>

          <div
            tabIndex={0}
            role="region"
            aria-labelledby="overview-etl-heading"
            className="overflow-x-auto flex-1 min-h-[290px] focus-visible:outline-2 focus-visible:outline-inset focus-visible:outline-[#145334]"
          >
            <table className="w-full min-w-[540px] text-left border-collapse">
              <caption className="sr-only">
                Trap-wise 4-day cumulative sheet counts, 3-day consecutive daily differences, and Economic Threshold Level status
              </caption>
              <thead className="sticky top-0 z-10 bg-[#f7faf8] border-b border-[#e4ece5]">
                <tr className="text-[11px] font-semibold text-[#5c6e63] uppercase tracking-wider">
                  <th scope="col" className="py-3 px-4">Trap ID</th>
                  <th scope="col" className="py-3 px-3">Location</th>
                  <th scope="col" className="py-3 px-3 text-center">4-Day Sheet</th>
                  <th scope="col" className="py-3 px-3 text-center">3-Day Diff (ETL)</th>
                  <th scope="col" className="py-3 px-4 text-center">ETL</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#edf2ed] bg-white text-sm">
                {etlRows.length === 0 ? (
                  <tr>
                    <td colSpan={5} className="py-16 text-center text-xs font-medium text-[#73857a]">
                      No active traps in this scope.
                    </td>
                  </tr>
                ) : (
                  etlRows.map((row) => {
                    const isReached = row.etl_status === 'Reached';
                    const sheetVals = Array.isArray(row.sheet_4days) ? row.sheet_4days : [0, 0, 0, row.daily_count || 0];
                    const sheetLabels = Array.isArray(row.sheet_4days_labels) ? row.sheet_4days_labels : [];
                    const sheetTitle = sheetLabels.length === 4
                      ? sheetLabels.map((lbl, i) => `${lbl}: ${sheetVals[i]}`).join(' | ')
                      : undefined;
                    const diffVals = Array.isArray(row.diff_3days)
                      ? row.diff_3days
                      : [row.day_minus_2 || 0, row.day_minus_1 || 0, row.daily_count || 0];
                    const diffLabels = Array.isArray(row.diff_3days_labels) ? row.diff_3days_labels : [];
                    const diffTitle = diffLabels.length === 3
                      ? diffLabels.map((lbl, i) => `${lbl}: +${diffVals[i]}`).join(' | ')
                      : undefined;
                    return (
                      <tr key={row.trap_id} className="hover:bg-[#f8fbf9] transition-colors">
                        <th scope="row" className="py-3.5 px-4 align-middle font-normal text-left">
                          <div className="font-mono-code text-xs font-semibold text-[#111c17]">
                            {row.trap_id}
                          </div>
                          <div className="text-[11px] font-medium text-[#73857a] mt-0.5">
                            {row.village}
                          </div>
                        </th>
                        <td className="py-3.5 px-3 align-middle">
                          <div className="text-xs font-semibold text-[#23322a]">{row.district}</div>
                          <div className="text-[11px] font-medium text-[#73857a]">{row.state}</div>
                        </td>
                        <td
                          title={sheetTitle}
                          className="py-3.5 px-3 align-middle text-center font-mono-code text-xs text-[#37483e] tnum whitespace-nowrap"
                        >
                          {sheetVals[0]} / {sheetVals[1]} / {sheetVals[2]} /{' '}
                          <span className="font-semibold text-[#111c17]">{sheetVals[3]}</span>
                        </td>
                        <td
                          title={diffTitle}
                          className="py-3.5 px-3 align-middle text-center font-mono-code text-xs text-[#145334] tnum whitespace-nowrap"
                        >
                          {diffVals[0]} / {diffVals[1]} /{' '}
                          <span className="font-bold text-[#111c17]">{diffVals[2]}</span>
                        </td>
                        <td className="py-3.5 px-4 align-middle text-center">
                          <span
                            className={`inline-block px-2.5 py-1 rounded-full text-xs font-semibold whitespace-nowrap ${
                              isReached
                                ? 'bg-red-50 text-red-700 border border-red-200'
                                : 'bg-emerald-50 text-[#145334] border border-emerald-200'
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
        </article>
      </div>
    </div>
  );
}
