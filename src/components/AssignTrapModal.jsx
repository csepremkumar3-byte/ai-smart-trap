import React, { useState, useEffect, useMemo } from 'react';
import { X } from 'lucide-react';
import { apiFetch } from '../api';
import { ALL_STATES, DISTRICTS_BY_STATE } from '../data/authRoles';

export default function AssignTrapModal({ traps = [], onSaved, onClose }) {
  const [mode, setMode] = useState(traps.length > 0 ? 'existing' : 'new'); // 'existing' | 'new'
  const [selectedTrapId, setSelectedTrapId] = useState(traps[0]?.id || '');
  const [newTrapId, setNewTrapId] = useState('');
  const [stateVal, setStateVal] = useState(traps[0]?.state || 'Haryana');
  const [districtVal, setDistrictVal] = useState(traps[0]?.district || 'Hisar');
  const [villageVal, setVillageVal] = useState(traps[0]?.village || 'Field Station');
  const [saving, setSaving] = useState(false);
  const [feedback, setFeedback] = useState({ type: '', text: '' });

  const stateDistricts = useMemo(
    () => DISTRICTS_BY_STATE[stateVal] || [],
    [stateVal]
  );

  // Sync form fields when switching selected existing trap
  useEffect(() => {
    if (mode !== 'existing') return;
    const found = traps.find((t) => t.id === selectedTrapId);
    if (found) {
      setStateVal(found.state || 'Haryana');
      setDistrictVal(found.district || 'Hisar');
      setVillageVal(found.village || 'Field Station');
    }
  }, [mode, selectedTrapId, traps]);

  // Keep district valid whenever state changes
  useEffect(() => {
    if (stateDistricts.length > 0 && !stateDistricts.includes(districtVal)) {
      setDistrictVal(stateDistricts[0]);
    }
  }, [stateDistricts, districtVal]);

  const handleSubmit = async (e) => {
    e.preventDefault();
    const targetId = mode === 'existing' ? selectedTrapId : newTrapId.trim();
    if (!targetId) {
      setFeedback({ type: 'error', text: 'Please enter a valid Trap ID.' });
      return;
    }

    setSaving(true);
    setFeedback({ type: '', text: '' });
    try {
      const endpoint =
        mode === 'existing'
          ? `/api/traps/${encodeURIComponent(targetId)}`
          : '/api/traps/register';
      const method = mode === 'existing' ? 'PUT' : 'POST';
      const body =
        mode === 'existing'
          ? {
              state: stateVal,
              district: districtVal,
              village: villageVal.trim() || 'Field Station',
            }
          : {
              id: targetId,
              state: stateVal,
              district: districtVal,
              village: villageVal.trim() || 'Field Station',
            };

      const res = await apiFetch(endpoint, {
        method,
        body: JSON.stringify(body),
      });
      const data = await res.json().catch(() => ({}));
      if (res.ok) {
        setFeedback({
          type: 'success',
          text: `${targetId} assigned to ${districtVal}, ${stateVal}.`,
        });
        if (onSaved) await onSaved();
        setTimeout(() => onClose(), 800);
      } else {
        setFeedback({
          type: 'error',
          text: data.detail || 'Could not save trap assignment.',
        });
      }
    } catch (err) {
      setFeedback({ type: 'error', text: 'Network error saving trap assignment.' });
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/55 backdrop-blur-xs animate-fadeIn">
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby="assign-trap-title"
        className="bg-white rounded-2xl max-w-lg w-full border border-[#dce4dc] shadow-2xl overflow-hidden"
      >
        <div className="px-6 py-4 bg-[#f9fbf9] border-b border-[#e8eee8] flex items-center justify-between">
          <div>
            <h3
              id="assign-trap-title"
              className="font-display text-base font-bold text-[#111c17]"
            >
              Assign AI Trap Location
            </h3>
            <p className="text-xs text-[#5c6e63] mt-0.5">
              Assign a trap to any of the 3 States and 7 Districts
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close modal"
            className="w-8 h-8 rounded-xl hover:bg-[#eaf0ea] flex items-center justify-center text-[#52655a] cursor-pointer transition-colors"
          >
            <X className="w-4 h-4" aria-hidden="true" />
          </button>
        </div>

        <form onSubmit={handleSubmit} className="p-6 space-y-4">
          {traps.length > 0 && (
            <div className="inline-flex rounded-xl bg-[#eef3ef] p-1 border border-[#dce4dc]">
              <button
                type="button"
                onClick={() => {
                  setMode('existing');
                  setFeedback({ type: '', text: '' });
                }}
                className={`px-3.5 py-1.5 rounded-lg text-xs font-semibold cursor-pointer transition-colors ${
                  mode === 'existing'
                    ? 'bg-[#145334] text-white'
                    : 'text-[#425449] hover:text-[#111c17]'
                }`}
              >
                Existing Trap
              </button>
              <button
                type="button"
                onClick={() => {
                  setMode('new');
                  setFeedback({ type: '', text: '' });
                }}
                className={`px-3.5 py-1.5 rounded-lg text-xs font-semibold cursor-pointer transition-colors ${
                  mode === 'new'
                    ? 'bg-[#145334] text-white'
                    : 'text-[#425449] hover:text-[#111c17]'
                }`}
              >
                Register New Trap
              </button>
            </div>
          )}

          {mode === 'existing' ? (
            <div>
              <label
                htmlFor="assign-trap-id"
                className="block text-[11px] font-semibold uppercase tracking-wider text-[#5c6e63] mb-1.5"
              >
                Trap ID
              </label>
              <select
                id="assign-trap-id"
                value={selectedTrapId}
                onChange={(e) => setSelectedTrapId(e.target.value)}
                className="w-full font-mono-code text-xs font-semibold px-3.5 py-2.5 rounded-xl border border-[#d4ddd5] bg-[#fafcfa] text-[#111c17] focus:outline-none focus:ring-2 focus:ring-[#145334]/20 focus:border-[#145334]"
              >
                {traps.map((t) => (
                  <option key={t.id} value={t.id}>
                    {t.id} ({t.district}, {t.state})
                  </option>
                ))}
              </select>
            </div>
          ) : (
            <div>
              <label
                htmlFor="new-trap-id"
                className="block text-[11px] font-semibold uppercase tracking-wider text-[#5c6e63] mb-1.5"
              >
                New Trap ID
              </label>
              <input
                id="new-trap-id"
                type="text"
                required
                placeholder="e.g. IMAI036CICRH0121"
                value={newTrapId}
                onChange={(e) => setNewTrapId(e.target.value)}
                className="w-full font-mono-code text-xs font-semibold px-3.5 py-2.5 rounded-xl border border-[#d4ddd5] bg-[#fafcfa] text-[#111c17] placeholder-[#86968c] focus:outline-none focus:ring-2 focus:ring-[#145334]/20 focus:border-[#145334]"
              />
            </div>
          )}

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
            <div>
              <label
                htmlFor="assign-state"
                className="block text-[11px] font-semibold uppercase tracking-wider text-[#5c6e63] mb-1.5"
              >
                State
              </label>
              <select
                id="assign-state"
                value={stateVal}
                onChange={(e) => setStateVal(e.target.value)}
                className="w-full text-xs font-semibold px-3.5 py-2.5 rounded-xl border border-[#d4ddd5] bg-[#fafcfa] text-[#111c17] focus:outline-none focus:ring-2 focus:ring-[#145334]/20 focus:border-[#145334]"
              >
                {ALL_STATES.map((st) => (
                  <option key={st} value={st}>
                    {st}
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label
                htmlFor="assign-district"
                className="block text-[11px] font-semibold uppercase tracking-wider text-[#5c6e63] mb-1.5"
              >
                District
              </label>
              <select
                id="assign-district"
                value={districtVal}
                onChange={(e) => setDistrictVal(e.target.value)}
                className="w-full text-xs font-semibold px-3.5 py-2.5 rounded-xl border border-[#d4ddd5] bg-[#fafcfa] text-[#111c17] focus:outline-none focus:ring-2 focus:ring-[#145334]/20 focus:border-[#145334]"
              >
                {stateDistricts.map((dist) => (
                  <option key={dist} value={dist}>
                    {dist}
                  </option>
                ))}
              </select>
            </div>
          </div>

          <div>
            <label
              htmlFor="assign-village"
              className="block text-[11px] font-semibold uppercase tracking-wider text-[#5c6e63] mb-1.5"
            >
              Village / Field Station
            </label>
            <input
              id="assign-village"
              type="text"
              value={villageVal}
              onChange={(e) => setVillageVal(e.target.value)}
              placeholder="Field Station"
              className="w-full text-xs font-medium px-3.5 py-2.5 rounded-xl border border-[#d4ddd5] bg-[#fafcfa] text-[#111c17] placeholder-[#86968c] focus:outline-none focus:ring-2 focus:ring-[#145334]/20 focus:border-[#145334]"
            />
          </div>

          {feedback.text && (
            <div
              role="status"
              className={`px-3.5 py-2.5 rounded-xl text-xs font-semibold ${
                feedback.type === 'error'
                  ? 'bg-red-50 border border-red-200 text-red-700'
                  : 'bg-[#eef7f1] border border-emerald-200 text-[#145334]'
              }`}
            >
              {feedback.text}
            </div>
          )}

          <div className="pt-2 flex items-center justify-end gap-2.5">
            <button
              type="button"
              onClick={onClose}
              className="px-4 py-2 rounded-xl text-xs font-semibold border border-[#d4ddd5] bg-white text-[#28352e] hover:bg-[#f4f8f5] transition-colors cursor-pointer"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={saving}
              className="px-5 py-2 rounded-xl text-xs font-semibold bg-[#145334] text-white hover:bg-[#0f4028] transition-colors cursor-pointer disabled:opacity-50"
            >
              {saving ? 'Saving…' : 'Save Location'}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
