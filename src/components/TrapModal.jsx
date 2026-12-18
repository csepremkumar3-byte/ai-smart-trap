import React, { useState, useMemo, useEffect } from 'react';
import { X, Wifi, Cpu, Hash, Camera, RefreshCw, Layers, Sparkles } from 'lucide-react';
import { apiFetch } from '../api';
import { ALL_DISTRICTS, DISTRICT_TO_STATE } from '../data/authRoles';

export default function TrapModal({ trap, currentUserRole, onRefresh, onClose }) {
  if (!trap) return null;

  const [imgError, setImgError] = useState(false);
  const [viewMode, setViewMode] = useState('annotated'); // 'annotated' | 'raw'
  const [actionBusy, setActionBusy] = useState('');
  const [actionMsg, setActionMsg] = useState('');
  const [editDistrict, setEditDistrict] = useState(trap.district || 'Hisar');
  const [editVillage, setEditVillage] = useState(trap.village || 'Field Station');

  const isOverallAdmin = currentUserRole?.role_level === 'overall';
  const isReached = trap.etlStatus === 'Reached';

  const rawSrc = useMemo(() => {
    const raw = (trap.imageUrl || '').trim();
    return raw && !raw.startsWith('/trap-inspection-images/') ? raw : '';
  }, [trap.imageUrl]);

  const annotatedSrc = useMemo(() => {
    const ann = (trap.annotatedImageUrl || '').trim();
    return ann && !ann.startsWith('/trap-inspection-images/') ? ann : '';
  }, [trap.annotatedImageUrl]);

  const displaySrc = viewMode === 'annotated' && annotatedSrc ? annotatedSrc : rawSrc;

  useEffect(() => {
    setImgError(false);
  }, [displaySrc]);

  useEffect(() => {
    setEditDistrict(trap.district || 'Hisar');
    setEditVillage(trap.village || 'Field Station');
  }, [trap.id, trap.district, trap.village]);

  const handleStickyLinerChange = async () => {
    if (!window.confirm(`Confirm Sticky Liner Replaced for ${trap.id}? This resets the sheet baseline to 0 for a fresh batch.`)) {
      return;
    }
    setActionBusy('liner');
    setActionMsg('');
    try {
      const res = await apiFetch(`/api/traps/${encodeURIComponent(trap.id)}/sticky-liner-change`, {
        method: 'POST',
        body: JSON.stringify({ notes: 'Replaced sticky liner via portal' }),
      });
      const data = await res.json().catch(() => ({}));
      if (res.ok) {
        setActionMsg(`Sticky liner reset! Now tracking Batch #${data.new_batch_id}.`);
        if (onRefresh) onRefresh();
      } else {
        setActionMsg(data.detail || 'Could not record sticky liner change.');
      }
    } catch (e) {
      setActionMsg('Network error updating sticky liner.');
    } finally {
      setActionBusy('');
    }
  };

  const handleReanalyze = async () => {
    setActionBusy('yolo');
    setActionMsg('');
    try {
      const res = await apiFetch(`/api/traps/${encodeURIComponent(trap.id)}/reanalyze`, {
        method: 'POST',
      });
      const data = await res.json().catch(() => ({}));
      if (res.ok) {
        setActionMsg(`YOLO11m complete: ${data.pbw_count} Pink Bollworm, ${data.non_target_count} Non-Target.`);
        setViewMode('annotated');
        if (onRefresh) onRefresh();
      } else {
        setActionMsg(data.detail || 'YOLO analysis failed.');
      }
    } catch (e) {
      setActionMsg('Network error running YOLO11m.');
    } finally {
      setActionBusy('');
    }
  };

  const handleSaveLocation = async () => {
    setActionBusy('loc');
    setActionMsg('');
    try {
      const res = await apiFetch(`/api/traps/${encodeURIComponent(trap.id)}`, {
        method: 'PUT',
        body: JSON.stringify({
          district: editDistrict,
          state: DISTRICT_TO_STATE[editDistrict],
          village: editVillage,
        }),
      });
      const data = await res.json().catch(() => ({}));
      if (res.ok) {
        setActionMsg(`Updated location to ${data.district}, ${data.state}.`);
        if (onRefresh) onRefresh();
      } else {
        setActionMsg(data.detail || 'Failed to update location.');
      }
    } catch (e) {
      setActionMsg('Network error saving location.');
    } finally {
      setActionBusy('');
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-3 sm:p-5 bg-black/60 backdrop-blur-sm animate-fadeIn">
      <div className="bg-white rounded-3xl max-w-4xl w-full border border-[#dbe3d8] shadow-2xl overflow-hidden flex flex-col max-h-[92vh]">
        {/* Header */}
        <div className="px-6 py-4 bg-[#f8faf7] border-b border-[#eef1eb] flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-3">
            <div className="w-10 h-10 rounded-xl bg-[#145334] text-white flex items-center justify-center font-bold text-sm shadow-xs">
              TR
            </div>
            <div>
              <h3 className="text-lg font-black text-[#111827] leading-tight">
                {trap.id}{' '}
                <span className="text-xs font-semibold text-[#55645a]">
                  ({trap.district}, {trap.state})
                </span>
              </h3>
              <div className="text-xs font-semibold text-[#55645a] mt-0.5">
                Today (6AM-6AM):{' '}
                <strong className="text-[#145334] font-black tnum">{trap.moths}</strong>
                {' • '}Sheet Total:{' '}
                <strong className="text-[#111827] font-black tnum">{trap.rawMothCount}</strong>
                {' • '}Non-Target:{' '}
                <strong className="text-amber-700 font-bold tnum">{trap.nonTargetCount}</strong>
              </div>
            </div>
          </div>

          <div className="flex items-center gap-2.5">
            <span
              className={`px-3 py-1 rounded-lg text-xs font-black border ${
                isReached
                  ? 'bg-red-100 text-red-700 border-red-300'
                  : 'bg-emerald-50 text-emerald-800 border-emerald-200'
              }`}
            >
              ETL: {trap.etlStatus}
            </span>

            <button
              onClick={onClose}
              className="w-9 h-9 rounded-full hover:bg-gray-200 flex items-center justify-center text-gray-500 transition-colors cursor-pointer"
              aria-label="Close modal"
            >
              <X className="w-5 h-5" />
            </button>
          </div>
        </div>

        {/* Body */}
        <div className="p-6 overflow-y-auto space-y-5">
          {actionMsg && (
            <div className="px-4 py-2.5 rounded-xl bg-emerald-50 border border-emerald-200 text-xs font-bold text-[#145334]">
              {actionMsg}
            </div>
          )}

          {/* Image View Toggle Bar */}
          {rawSrc && (
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="inline-flex rounded-xl bg-[#eef3ee] p-1 text-xs font-bold">
                <button
                  type="button"
                  onClick={() => setViewMode('annotated')}
                  disabled={!annotatedSrc}
                  className={`px-3 py-1.5 rounded-lg cursor-pointer transition-colors disabled:opacity-40 ${
                    viewMode === 'annotated' && annotatedSrc
                      ? 'bg-[#145334] text-white'
                      : 'text-[#374151]'
                  }`}
                >
                  YOLO11m Detections
                </button>
                <button
                  type="button"
                  onClick={() => setViewMode('raw')}
                  className={`px-3 py-1.5 rounded-lg cursor-pointer transition-colors ${
                    viewMode === 'raw' || !annotatedSrc
                      ? 'bg-[#145334] text-white'
                      : 'text-[#374151]'
                  }`}
                >
                  Original Raw Photo
                </button>
              </div>

              <button
                type="button"
                onClick={handleReanalyze}
                disabled={!!actionBusy}
                className="px-3 py-1.5 rounded-xl border border-[#145334] text-[#145334] hover:bg-[#145334] hover:text-white text-xs font-bold transition-colors flex items-center gap-1.5 cursor-pointer disabled:opacity-50"
              >
                <Sparkles className="w-3.5 h-3.5" />
                <span>{actionBusy === 'yolo' ? 'Running YOLO11m...' : 'Re-Run YOLO11m'}</span>
              </button>
            </div>
          )}

          {/* Live Camera Image */}
          <div className="w-full flex items-center justify-center rounded-2xl overflow-hidden border-2 border-[#dbe3d8] bg-[#f8faf7] p-3 min-h-[240px]">
            {displaySrc && !imgError ? (
              <img
                src={displaySrc}
                alt={trap.id}
                className="w-full max-h-[460px] object-contain rounded-xl bg-white"
                onError={() => setImgError(true)}
              />
            ) : (
              <div className="flex flex-col items-center justify-center text-center py-10 px-4">
                <div className="w-14 h-14 rounded-2xl bg-[#e8f0ea] text-[#145334] flex items-center justify-center mb-3">
                  <Camera className="w-7 h-7" />
                </div>
                <div className="text-sm font-extrabold text-[#111827]">
                  No camera photo uploaded yet
                </div>
                <p className="text-xs font-medium text-[#55645a] mt-1 max-w-sm">
                  Waiting for the first live photo from Raspberry Pi Zero via{' '}
                  <code className="font-mono text-[#145334]">/Mycamera.aspx</code>.
                </p>
              </div>
            )}
          </div>

          {/* Telemetry Tiles */}
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-3.5">
            <div className="bg-[#f8faf7] p-3.5 rounded-2xl border-2 border-[#dbe3d8]">
              <span className="text-xs font-bold text-[#55645a]">Temperature</span>
              <div className="text-xl font-black text-[#111827] mt-1 tnum">
                {trap.temp !== '—' ? `${trap.temp} °C` : '—'}
              </div>
              <span className="text-[10px] text-[#78887e] font-semibold">RS485 Digital Sensor</span>
            </div>

            <div className="bg-[#f8faf7] p-3.5 rounded-2xl border-2 border-[#dbe3d8]">
              <span className="text-xs font-bold text-[#55645a]">Humidity</span>
              <div className="text-xl font-black text-[#111827] mt-1 tnum">
                {trap.humidity !== '—' ? `${trap.humidity} %` : '—'}
              </div>
              <span className="text-[10px] text-[#78887e] font-semibold">Relative Humidity</span>
            </div>

            <div className="bg-[#f8faf7] p-3.5 rounded-2xl border-2 border-[#dbe3d8]">
              <span className="text-xs font-bold text-[#55645a]">Air Pressure</span>
              <div className="text-xl font-black text-[#111827] mt-1 tnum">
                {trap.pressure || '—'}
              </div>
              <span className="text-[10px] text-[#78887e] font-semibold">RS485 Barometric</span>
            </div>

            <div className="bg-[#f8faf7] p-3.5 rounded-2xl border-2 border-[#dbe3d8]">
              <span className="text-xs font-bold text-[#55645a]">Solar Power</span>
              <div className="text-xl font-black text-emerald-700 mt-1 tnum">
                {trap.battery !== null && trap.battery !== undefined ? `${trap.battery} %` : '—'}
              </div>
              <span className="text-[10px] text-[#78887e] font-semibold">Power Status</span>
            </div>
          </div>

          {/* Admin District / Location Assignment (Overall Admin Only) */}
          {isOverallAdmin && (
            <div className="bg-[#f8faf7] rounded-2xl p-4 border-2 border-[#dbe3d8] space-y-3">
              <h4 className="text-xs font-extrabold uppercase tracking-wider text-[#145334]">
                Admin: Assign Trap Location (3 States / 7 Districts)
              </h4>
              <div className="flex flex-wrap items-end gap-3">
                <div className="flex-1 min-w-[160px]">
                  <label className="text-[11px] font-bold text-[#55645a] block mb-1">District</label>
                  <select
                    value={editDistrict}
                    onChange={(e) => setEditDistrict(e.target.value)}
                    className="w-full px-3 py-2 rounded-xl border border-[#cbd5c7] bg-white text-xs font-bold text-[#111827]"
                  >
                    {ALL_DISTRICTS.map((d) => (
                      <option key={d} value={d}>
                        {d} ({DISTRICT_TO_STATE[d]})
                      </option>
                    ))}
                  </select>
                </div>
                <div className="flex-1 min-w-[160px]">
                  <label className="text-[11px] font-bold text-[#55645a] block mb-1">Village / Station</label>
                  <input
                    type="text"
                    value={editVillage}
                    onChange={(e) => setEditVillage(e.target.value)}
                    className="w-full px-3 py-2 rounded-xl border border-[#cbd5c7] bg-white text-xs font-semibold text-[#111827]"
                  />
                </div>
                <button
                  type="button"
                  onClick={handleSaveLocation}
                  disabled={!!actionBusy}
                  className="px-4 py-2 rounded-xl bg-[#145334] hover:bg-[#0f3d26] text-white text-xs font-bold cursor-pointer disabled:opacity-50"
                >
                  {actionBusy === 'loc' ? 'Saving...' : 'Save Location'}
                </button>
              </div>
            </div>
          )}

          {/* Diagnostics */}
          <div className="bg-white rounded-2xl p-4 border-2 border-[#dbe3d8] space-y-2">
            <h4 className="text-xs font-extrabold uppercase tracking-wider text-[#55645a]">
              Hardware &amp; Batch Diagnostics
            </h4>
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 text-xs">
              <div className="flex items-center gap-2 text-[#111827]">
                <Hash className="w-4 h-4 text-[#145334]" />
                <span>
                  Device S/N: <strong className="font-extrabold">{trap.deviceSn}</strong>
                </span>
              </div>
              <div className="flex items-center gap-2 text-[#111827]">
                <Cpu className="w-4 h-4 text-[#145334]" />
                <span>
                  Firmware: <strong className="font-bold">{trap.firmware}</strong>
                </span>
              </div>
              <div className="flex items-center gap-2 text-[#111827]">
                <Layers className="w-4 h-4 text-[#145334]" />
                <span>
                  Sticky Liner Batch: <strong className="font-bold">#{trap.currentBatchId}</strong>
                </span>
              </div>
            </div>
          </div>
        </div>

        {/* Footer */}
        <div className="px-6 py-3.5 bg-[#f8faf7] border-t border-[#eef1eb] flex flex-wrap items-center justify-between gap-2">
          <button
            type="button"
            onClick={handleStickyLinerChange}
            disabled={!!actionBusy}
            className="px-4 py-2 rounded-xl text-xs font-bold border-2 border-amber-500 text-amber-900 bg-amber-50 hover:bg-amber-100 transition-colors cursor-pointer flex items-center gap-1.5 disabled:opacity-50"
          >
            <RefreshCw className="w-3.5 h-3.5" />
            <span>{actionBusy === 'liner' ? 'Resetting...' : 'Sticky Liner Changed'}</span>
          </button>

          <button
            type="button"
            onClick={onClose}
            className="px-5 py-2 rounded-xl text-xs font-bold bg-[#145334] text-white hover:bg-[#114a2f] transition-colors cursor-pointer"
          >
            Close
          </button>
        </div>
      </div>
    </div>
  );
}
