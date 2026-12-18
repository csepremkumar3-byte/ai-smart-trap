import React, { useState, useMemo, useCallback } from 'react';
import TrapModal from './TrapModal';
import { apiFetch } from '../api';
import { ALL_DISTRICTS, ALL_STATES, DISTRICTS_BY_STATE } from '../data/authRoles';

export default function TrapView({ initialDistrictFilter = 'All', currentUserRole }) {
  const [searchTerm, setSearchTerm] = useState('');
  const [selectedState, setSelectedState] = useState(
    currentUserRole?.state || 'All'
  );
  const [selectedDistrict, setSelectedDistrict] = useState(
    currentUserRole?.district || initialDistrictFilter
  );
  const [selectedStatus, setSelectedStatus] = useState('All');
  const [selectedEtl, setSelectedEtl] = useState('All');
  const [activeModalTrap, setActiveModalTrap] = useState(null);
  const [trapsList, setTrapsList] = useState([]);

  const fetchLiveTraps = useCallback(async () => {
    try {
      const res = await apiFetch('/api/traps');
      if (!res.ok) return;
      const data = await res.json();
      if (data && Array.isArray(data.traps)) {
        const liveTrapsCards = data.traps.map((lt) => ({
          id: lt.id,
          fullName: lt.full_name || `Field Trap - ${lt.id}`,
          village: lt.village || 'Field Station',
          district: lt.district || 'Hisar',
          state: lt.state || 'Haryana',
          moths: lt.daily_moth_count !== undefined && lt.daily_moth_count !== null ? lt.daily_moth_count : (lt.moths || 0),
          rawMothCount: lt.raw_moth_count !== undefined && lt.raw_moth_count !== null ? lt.raw_moth_count : 0,
          nonTargetCount: lt.non_target_count !== undefined && lt.non_target_count !== null ? lt.non_target_count : 0,
          etlStatus: lt.etl_status === 'Reached' ? 'Reached' : 'Not Reached',
          consecutiveDays: lt.consecutive_days || 0,
          currentBatchId: lt.current_batch_id || 1,
          status: lt.status || 'Active',
          issue: lt.issue || 'None',
          temp: lt.temp !== null && lt.temp !== undefined ? String(lt.temp) : '—',
          humidity: lt.humidity !== null && lt.humidity !== undefined ? String(lt.humidity) : '—',
          pressure: lt.pressure !== null && lt.pressure !== undefined ? `${lt.pressure} hPa` : '—',
          deviceSn: lt.device_sn || lt.id,
          lastSync: lt.last_sync || 'Just now',
          firmware: 'ESP8266 v2.4 Pro',
          imageUrl: lt.image_url || '',
          annotatedImageUrl: lt.annotated_image_url || '',
          battery: lt.battery !== null && lt.battery !== undefined ? lt.battery : 0,
          isLiveDemo: true,
          detections: Array.isArray(lt.detections) ? lt.detections : [],
        }));

        setTrapsList(liveTrapsCards);
        setActiveModalTrap((curr) =>
          curr ? liveTrapsCards.find((t) => t.id === curr.id) || curr : null
        );
      }
    } catch (err) {
      // Keep existing state on transient error
    }
  }, []);

  React.useEffect(() => {
    fetchLiveTraps();
    const interval = setInterval(fetchLiveTraps, 5000);
    return () => clearInterval(interval);
  }, [fetchLiveTraps]);

  React.useEffect(() => {
    if (currentUserRole?.state) setSelectedState(currentUserRole.state);
    if (currentUserRole?.district) setSelectedDistrict(currentUserRole.district);
  }, [currentUserRole]);

  const visibleDistrictOptions = useMemo(() => {
    if (currentUserRole?.district) return [currentUserRole.district];
    if (selectedState !== 'All' && DISTRICTS_BY_STATE[selectedState]) {
      return DISTRICTS_BY_STATE[selectedState];
    }
    return ALL_DISTRICTS;
  }, [selectedState, currentUserRole]);

  const filteredTraps = useMemo(() => {
    return trapsList.filter((trap) => {
      if (currentUserRole?.state && trap.state !== currentUserRole.state) return false;
      if (currentUserRole?.district && trap.district !== currentUserRole.district) return false;

      const searchLower = searchTerm.toLowerCase();
      const matchesSearch =
        !searchTerm ||
        trap.id.toLowerCase().includes(searchLower) ||
        (trap.fullName && trap.fullName.toLowerCase().includes(searchLower)) ||
        trap.district.toLowerCase().includes(searchLower) ||
        trap.state.toLowerCase().includes(searchLower) ||
        (trap.deviceSn && trap.deviceSn.toLowerCase().includes(searchLower));

      const matchesState = selectedState === 'All' || trap.state === selectedState;
      const matchesDistrict = selectedDistrict === 'All' || trap.district === selectedDistrict;
      const matchesStatus = selectedStatus === 'All' || trap.status === selectedStatus;
      const matchesEtl = selectedEtl === 'All' || trap.etlStatus === selectedEtl;

      return matchesSearch && matchesState && matchesDistrict && matchesStatus && matchesEtl;
    });
  }, [searchTerm, selectedState, selectedDistrict, selectedStatus, selectedEtl, currentUserRole, trapsList]);

  const fleetStats = useMemo(() => {
    const total = filteredTraps.length;
    const active = filteredTraps.filter((t) => t.status === 'Active').length;
    const etlReached = filteredTraps.filter((t) => t.etlStatus === 'Reached').length;
    const totalMoths = filteredTraps.reduce((sum, t) => sum + (t.moths || 0), 0);
    return { total, active, etlReached, totalMoths };
  }, [filteredTraps]);

  const handleReset = () => {
    setSearchTerm('');
    setSelectedState(currentUserRole?.state || 'All');
    setSelectedDistrict(currentUserRole?.district || 'All');
    setSelectedStatus('All');
    setSelectedEtl('All');
  };

  return (
    <div className="space-y-6">
      {/* Filter Bar */}
      <div className="bg-white rounded-2xl p-4 border-2 border-[#dbe3d8] shadow-xs flex flex-wrap items-center gap-3">
        <div className="relative flex-1 min-w-[220px]">
          <input
            type="text"
            placeholder="Search trap ID (e.g. IMAI036CICRH0120), district, state..."
            value={searchTerm}
            onChange={(e) => setSearchTerm(e.target.value)}
            className="w-full px-3.5 py-2 text-xs rounded-xl border border-[#cbd5c7] bg-[#fbfcfb] text-[#111827] font-medium placeholder-[#78887e] focus:outline-none focus:ring-2 focus:ring-[#165a39] focus:border-[#165a39]"
          />
        </div>

        {/* State Filter (3 States) */}
        <div className="relative">
          <select
            value={selectedState}
            disabled={!!currentUserRole?.state}
            onChange={(e) => {
              setSelectedState(e.target.value);
              setSelectedDistrict('All');
            }}
            className="appearance-none text-xs pl-3 pr-7 py-2 rounded-xl border border-[#cbd5c7] bg-[#fbfcfb] text-[#111827] font-semibold focus:outline-none focus:ring-2 focus:ring-[#165a39] cursor-pointer disabled:bg-gray-100 disabled:text-gray-600"
          >
            <option value="All">State: All</option>
            {ALL_STATES.map((st) => (
              <option key={st} value={st}>
                {st}
              </option>
            ))}
          </select>
          <span className="text-[#78887e] text-[10px] absolute right-2.5 top-1/2 -translate-y-1/2 pointer-events-none">
            ▼
          </span>
        </div>

        {/* District Filter (Exact 7 Districts) */}
        <div className="relative">
          <select
            value={selectedDistrict}
            disabled={!!currentUserRole?.district}
            onChange={(e) => setSelectedDistrict(e.target.value)}
            className="appearance-none text-xs pl-3 pr-7 py-2 rounded-xl border border-[#cbd5c7] bg-[#fbfcfb] text-[#111827] font-semibold focus:outline-none focus:ring-2 focus:ring-[#165a39] cursor-pointer disabled:bg-gray-100 disabled:text-gray-600"
          >
            <option value="All">District: All</option>
            {visibleDistrictOptions.map((d) => (
              <option key={d} value={d}>
                {d}
              </option>
            ))}
          </select>
          <span className="text-[#78887e] text-[10px] absolute right-2.5 top-1/2 -translate-y-1/2 pointer-events-none">
            ▼
          </span>
        </div>

        {/* Binary ETL Filter */}
        <div className="relative">
          <select
            value={selectedEtl}
            onChange={(e) => setSelectedEtl(e.target.value)}
            className="appearance-none text-xs pl-3 pr-7 py-2 rounded-xl border border-[#cbd5c7] bg-[#fbfcfb] text-[#111827] font-semibold focus:outline-none focus:ring-2 focus:ring-[#165a39] cursor-pointer"
          >
            <option value="All">ETL: All</option>
            <option value="Reached">ETL: Reached</option>
            <option value="Not Reached">ETL: Not Reached</option>
          </select>
          <span className="text-[#78887e] text-[10px] absolute right-2.5 top-1/2 -translate-y-1/2 pointer-events-none">
            ▼
          </span>
        </div>

        {/* Status Filter */}
        <div className="relative">
          <select
            value={selectedStatus}
            onChange={(e) => setSelectedStatus(e.target.value)}
            className="appearance-none text-xs pl-3 pr-7 py-2 rounded-xl border border-[#cbd5c7] bg-[#fbfcfb] text-[#111827] font-semibold focus:outline-none focus:ring-2 focus:ring-[#165a39] cursor-pointer"
          >
            <option value="All">Status: All</option>
            <option value="Active">Active</option>
            <option value="Offline">Offline</option>
          </select>
          <span className="text-[#78887e] text-[10px] absolute right-2.5 top-1/2 -translate-y-1/2 pointer-events-none">
            ▼
          </span>
        </div>

        <button
          onClick={handleReset}
          className="text-xs px-4 py-2 rounded-xl border border-[#165a39] text-[#165a39] hover:bg-[#165a39] hover:text-white font-bold transition-colors cursor-pointer"
        >
          Reset
        </button>
      </div>

      {/* Fleet Summary Strip */}
      <div className="grid grid-cols-2 sm:grid-cols-4 gap-3.5">
        <div className="bg-white rounded-2xl p-4 border-2 border-[#dbe3d8] shadow-xs flex items-center justify-between">
          <div>
            <div className="text-[11px] font-bold text-[#55645a] uppercase tracking-wider">Monitored Fleet</div>
            <div className="text-2xl font-black text-[#111827] mt-1">
              {fleetStats.total} <span className="text-xs font-semibold text-[#78887e]">Traps</span>
            </div>
          </div>
          <span className="w-3 h-3 rounded-full bg-[#145334]" />
        </div>

        <div className="bg-white rounded-2xl p-4 border-2 border-[#dbe3d8] shadow-xs flex items-center justify-between">
          <div>
            <div className="text-[11px] font-bold text-[#55645a] uppercase tracking-wider">Operational</div>
            <div className="text-2xl font-black text-[#145334] mt-1">
              {fleetStats.active} <span className="text-xs font-semibold text-emerald-700">Active</span>
            </div>
          </div>
          <span className="w-3 h-3 rounded-full bg-emerald-500" />
        </div>

        <div className="bg-white rounded-2xl p-4 border-2 border-[#dbe3d8] shadow-xs flex items-center justify-between">
          <div>
            <div className="text-[11px] font-bold text-[#55645a] uppercase tracking-wider">ETL Reached</div>
            <div className="text-2xl font-black text-red-700 mt-1">
              {fleetStats.etlReached} <span className="text-xs font-semibold text-red-600">Alerts</span>
            </div>
          </div>
          <span className="w-3 h-3 rounded-full bg-red-500" />
        </div>

        <div className="bg-white rounded-2xl p-4 border-2 border-[#dbe3d8] shadow-xs flex items-center justify-between">
          <div>
            <div className="text-[11px] font-bold text-[#55645a] uppercase tracking-wider">Today (6AM-6AM)</div>
            <div className="text-2xl font-black text-[#145334] mt-1">
              {fleetStats.totalMoths.toLocaleString()} <span className="text-xs font-semibold text-[#55645a]">PBW</span>
            </div>
          </div>
          <span className="w-3 h-3 rounded-full bg-[#165a39]" />
        </div>
      </div>

      {/* Trap Cards Grid */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4 2xl:grid-cols-4 gap-5">
        {filteredTraps.map((trap) => {
          const isReached = trap.etlStatus === 'Reached';
          return (
            <div
              key={trap.id}
              onClick={() => setActiveModalTrap(trap)}
              className={`bg-white rounded-2xl border-2 ${
                isReached
                  ? 'border-red-500 ring-2 ring-red-400/30 shadow-md'
                  : 'border-emerald-600 ring-2 ring-emerald-500/30 shadow-md'
              } hover:border-[#145334] hover:shadow-lg transition-all duration-200 cursor-pointer overflow-hidden flex flex-col justify-between group`}
            >
              <div>
                <div className="px-4 py-3 bg-emerald-50/80 border-b border-emerald-200 flex items-center justify-between gap-2">
                  <div>
                    <div className="text-base font-black tracking-tight text-[#145334]">
                      {trap.id}
                    </div>
                    <div className="text-[11px] font-semibold text-[#55645a]">
                      {trap.district}, {trap.state}
                    </div>
                  </div>
                  <span
                    className={`px-2.5 py-1 rounded-lg text-[10.5px] font-black border shrink-0 ${
                      isReached
                        ? 'bg-red-100 text-red-700 border-red-300'
                        : 'bg-emerald-100 text-[#145334] border-emerald-300'
                    }`}
                  >
                    ETL: {trap.etlStatus}
                  </span>
                </div>

                {/* Daily Catch Callout */}
                <div className="px-4 py-3 flex items-center justify-between border-b border-[#edf2ec] bg-white">
                  <div>
                    <span className="text-xs font-black text-[#145334] uppercase tracking-wider block">
                      Pink Bollworm (Today)
                    </span>
                    <span className="text-[10.5px] font-semibold text-[#78887e]">
                      Sheet Total: {trap.rawMothCount} • Batch #{trap.currentBatchId}
                    </span>
                  </div>
                  <div className="text-2xl font-black text-[#145334] tracking-tight tnum">
                    {trap.moths}
                  </div>
                </div>

                {/* Telemetry Rows */}
                <div className="p-3 bg-white divide-y divide-[#edf1ea] text-xs">
                  <div className="flex items-center justify-between py-1.5 px-1">
                    <span className="text-[11.5px] text-[#55645a] font-semibold">Temperature</span>
                    <span className="text-xs font-extrabold text-[#111827]">{trap.temp} °C</span>
                  </div>
                  <div className="flex items-center justify-between py-1.5 px-1">
                    <span className="text-[11.5px] text-[#55645a] font-semibold">Humidity</span>
                    <span className="text-xs font-extrabold text-[#111827]">{trap.humidity} %</span>
                  </div>
                  <div className="flex items-center justify-between py-1.5 px-1">
                    <span className="text-[11.5px] text-[#55645a] font-semibold">Air Pressure</span>
                    <span className="text-xs font-extrabold text-[#111827]">{trap.pressure}</span>
                  </div>
                  <div className="flex items-center justify-between py-1.5 px-1">
                    <span className="text-[11.5px] text-[#55645a] font-semibold">Solar Power</span>
                    <span className="text-xs font-extrabold text-emerald-700">{trap.battery} %</span>
                  </div>
                  <div className="flex items-center justify-between py-1.5 px-1">
                    <span className="text-[11.5px] text-[#55645a] font-semibold">Last Sync</span>
                    <span className="text-[11px] font-bold text-[#111827]">{trap.lastSync}</span>
                  </div>
                </div>
              </div>

              <div className="px-4 py-2.5 bg-[#fbfcfb] border-t border-[#edf2ec] text-center text-xs font-extrabold text-[#145334] group-hover:bg-[#f0f6f1] transition-colors">
                Inspect YOLO Photo &amp; Sticky Liner →
              </div>
            </div>
          );
        })}
      </div>

      {filteredTraps.length === 0 && (
        <div className="bg-white rounded-2xl p-12 text-center border-2 border-[#dbe3d8]">
          <div className="text-base font-bold text-[#111827]">No traps match current filters</div>
          <p className="text-xs font-medium text-[#55645a] mt-1">
            Traps assigned to your jurisdiction will appear here automatically once online.
          </p>
          <button
            onClick={handleReset}
            className="mt-3 text-xs font-bold text-[#145334] underline cursor-pointer"
          >
            Reset Filters
          </button>
        </div>
      )}

      {activeModalTrap && (
        <TrapModal
          trap={activeModalTrap}
          currentUserRole={currentUserRole}
          onRefresh={fetchLiveTraps}
          onClose={() => setActiveModalTrap(null)}
        />
      )}
    </div>
  );
}
