import React, { useState, useMemo, useEffect, useRef } from 'react';
import { X, Upload } from 'lucide-react';
import { apiFetch } from '../api';

export default function TrapModal({ trap, onRefresh, onClose }) {
  if (!trap) return null;

  const [imgError, setImgError] = useState(false);
  const [viewMode, setViewMode] = useState('detect'); // 'detect' | 'raw'
  const [showVerifyPanel, setShowVerifyPanel] = useState(false);
  const [selectedFile, setSelectedFile] = useState(null);
  const [selectedPreviewUrl, setSelectedPreviewUrl] = useState('');
  const [verifiedResult, setVerifiedResult] = useState(null);
  const [actionBusy, setActionBusy] = useState('');
  const [actionMsg, setActionMsg] = useState('');
  const fileInputRef = useRef(null);

  const trapRawSrc = useMemo(() => {
    const raw = (trap.imageUrl || '').trim();
    return raw && !raw.startsWith('/trap-inspection-images/') ? raw : '';
  }, [trap.imageUrl]);

  const trapDetectSrc = useMemo(() => {
    const ann = (trap.annotatedImageUrl || '').trim();
    return ann && !ann.startsWith('/trap-inspection-images/') ? ann : '';
  }, [trap.annotatedImageUrl]);

  const activeRawSrc = verifiedResult ? verifiedResult.rawUrl : trapRawSrc;
  const activeDetectSrc = verifiedResult ? verifiedResult.detectUrl : trapDetectSrc;

  const displaySrc =
    viewMode === 'detect'
      ? activeDetectSrc || activeRawSrc
      : activeRawSrc || activeDetectSrc;

  useEffect(() => {
    setImgError(false);
  }, [displaySrc]);

  // Clean up local object URLs on unmount or replacement
  useEffect(() => {
    return () => {
      if (selectedPreviewUrl) URL.revokeObjectURL(selectedPreviewUrl);
    };
  }, [selectedPreviewUrl]);

  useEffect(() => {
    return () => {
      if (verifiedResult?.rawUrl) URL.revokeObjectURL(verifiedResult.rawUrl);
    };
  }, [verifiedResult]);

  const handleFileChange = (e) => {
    const file = e.target.files?.[0];
    if (!file) return;
    if (selectedPreviewUrl) URL.revokeObjectURL(selectedPreviewUrl);
    setSelectedFile(file);
    setSelectedPreviewUrl(URL.createObjectURL(file));
    setActionMsg('');
  };

  const handleUploadAndVerify = async () => {
    if (!selectedFile) {
      setActionMsg('Please choose an image file first.');
      return;
    }
    setActionBusy('verify');
    setActionMsg('');
    try {
      const formData = new FormData();
      formData.append('file', selectedFile);
      const res = await apiFetch('/api/verify-image', {
        method: 'POST',
        body: formData,
      });
      const data = await res.json().catch(() => ({}));
      if (res.ok && data.annotated_image_data_url) {
        const localRawUrl = URL.createObjectURL(selectedFile);
        setVerifiedResult((prev) => {
          if (prev?.rawUrl) URL.revokeObjectURL(prev.rawUrl);
          return {
            filename: data.filename || selectedFile.name,
            pbwCount: data.pbw_count ?? 0,
            nonTargetCount: data.non_target_count ?? 0,
            rawUrl: localRawUrl,
            detectUrl: data.annotated_image_data_url,
          };
        });
        setViewMode('detect');
        setShowVerifyPanel(false);
        setSelectedFile(null);
        if (selectedPreviewUrl) {
          URL.revokeObjectURL(selectedPreviewUrl);
          setSelectedPreviewUrl('');
        }
        if (fileInputRef.current) fileInputRef.current.value = '';
      } else {
        setActionMsg(data.detail || 'Image verification failed.');
      }
    } catch (err) {
      setActionMsg('Network error verifying uploaded image.');
    } finally {
      setActionBusy('');
    }
  };

  const handleBackToTrapPhoto = () => {
    setVerifiedResult((prev) => {
      if (prev?.rawUrl) URL.revokeObjectURL(prev.rawUrl);
      return null;
    });
    setViewMode('detect');
    setActionMsg('');
  };

  const handleStickyLinerChange = async () => {
    if (
      !window.confirm(
        `Confirm Sticky Liner Replaced for ${trap.id}? This resets the sheet baseline to 0 for a fresh batch.`
      )
    ) {
      return;
    }
    setActionBusy('liner');
    setActionMsg('');
    try {
      const res = await apiFetch(
        `/api/traps/${encodeURIComponent(trap.id)}/sticky-liner-change`,
        {
          method: 'POST',
          body: JSON.stringify({ notes: 'Replaced sticky liner via portal' }),
        }
      );
      const data = await res.json().catch(() => ({}));
      if (res.ok) {
        setActionMsg(`Sticky liner reset. Now tracking Batch #${data.new_batch_id}.`);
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

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-3 sm:p-5 bg-black/55 backdrop-blur-xs animate-fadeIn">
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby="trap-modal-title"
        className="bg-white rounded-2xl max-w-4xl w-full border border-[#dce4dc] shadow-2xl overflow-hidden flex flex-col max-h-[92vh]"
      >
        {/* Clean Header */}
        <div className="px-6 py-4 bg-[#f9fbf9] border-b border-[#e8eee8] flex items-center justify-between gap-3">
          <div>
            <h3
              id="trap-modal-title"
              className="font-mono-code text-base sm:text-lg font-bold text-[#111c17] leading-tight"
            >
              {trap.id}
            </h3>
            <p className="text-xs font-medium text-[#5c6e63] mt-0.5">
              {trap.district}, {trap.state}
            </p>
          </div>

          <button
            type="button"
            onClick={onClose}
            className="w-9 h-9 rounded-xl hover:bg-[#eaf0ea] flex items-center justify-center text-[#52655a] transition-colors cursor-pointer"
            aria-label="Close modal"
          >
            <X className="w-5 h-5" aria-hidden="true" />
          </button>
        </div>

        {/* Body */}
        <div className="p-6 overflow-y-auto space-y-5">
          {actionMsg && (
            <div
              role="status"
              className="px-4 py-2.5 rounded-xl bg-[#eef7f1] border border-emerald-200 text-xs font-semibold text-[#145334]"
            >
              {actionMsg}
            </div>
          )}

          {/* Verified Upload Summary Strip */}
          {verifiedResult && (
            <div className="px-4 py-3 rounded-xl bg-[#f3f8f4] border border-[#cde0d2] flex flex-wrap items-center justify-between gap-3">
              <div className="flex flex-wrap items-center gap-4 text-xs">
                <span className="font-semibold text-[#111c17]">
                  Verified: <span className="font-mono-code">{verifiedResult.filename}</span>
                </span>
                <span className="font-semibold text-[#145334] tnum">
                  Pink Bollworm Count: <strong className="font-display text-sm">{verifiedResult.pbwCount}</strong>
                </span>
                <span className="font-medium text-[#5c6e63] tnum">
                  Non-Target: <strong>{verifiedResult.nonTargetCount}</strong>
                </span>
              </div>
              <button
                type="button"
                onClick={handleBackToTrapPhoto}
                className="text-xs font-semibold text-[#145334] hover:underline cursor-pointer"
              >
                Back to Trap Photo
              </button>
            </div>
          )}

          {/* Action Bar: Raw Photo | Detect Image  ---  Verify */}
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div
              role="tablist"
              aria-label="Image view mode"
              className="inline-flex rounded-xl bg-[#eef3ef] p-1 border border-[#dce4dc]"
            >
              <button
                type="button"
                role="tab"
                aria-selected={viewMode === 'raw'}
                disabled={!activeRawSrc}
                onClick={() => setViewMode('raw')}
                className={`px-3.5 py-1.5 rounded-lg text-xs font-semibold cursor-pointer transition-colors disabled:opacity-40 disabled:cursor-not-allowed ${
                  viewMode === 'raw' && activeRawSrc
                    ? 'bg-[#145334] text-white'
                    : 'text-[#425449] hover:text-[#111c17]'
                }`}
              >
                Raw Photo
              </button>
              <button
                type="button"
                role="tab"
                aria-selected={viewMode === 'detect'}
                disabled={!activeDetectSrc}
                onClick={() => setViewMode('detect')}
                className={`px-3.5 py-1.5 rounded-lg text-xs font-semibold cursor-pointer transition-colors disabled:opacity-40 disabled:cursor-not-allowed ${
                  viewMode === 'detect' && activeDetectSrc
                    ? 'bg-[#145334] text-white'
                    : 'text-[#425449] hover:text-[#111c17]'
                }`}
              >
                Detect Image
              </button>
            </div>

            <button
              type="button"
              onClick={() => {
                setShowVerifyPanel((prev) => !prev);
                setActionMsg('');
              }}
              className={`px-4 py-2 rounded-xl text-xs font-semibold border transition-colors cursor-pointer ${
                showVerifyPanel
                  ? 'bg-[#145334] text-white border-[#145334]'
                  : 'border-[#145334] text-[#145334] bg-white hover:bg-[#145334] hover:text-white'
              }`}
            >
              Verify
            </button>
          </div>

          {/* Upload & Verify Drawer */}
          {showVerifyPanel && (
            <div className="rounded-2xl border border-[#cfe0d3] bg-[#f7faf8] p-4 space-y-3 animate-fadeIn">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div>
                  <h4 className="font-display text-sm font-bold text-[#111c17]">
                    Upload &amp; Verify Image
                  </h4>
                  <p className="text-xs text-[#5c6e63] mt-0.5">
                    Upload a trap photo to run detection and inspect the detected Pink Bollworm count
                  </p>
                </div>
              </div>

              <div className="flex flex-col sm:flex-row items-stretch sm:items-center gap-3">
                <label className="flex-1 flex items-center gap-2.5 px-3.5 py-2.5 rounded-xl border border-dashed border-[#9ab3a2] bg-white hover:border-[#145334] transition-colors cursor-pointer">
                  <Upload className="w-4 h-4 text-[#145334] shrink-0" aria-hidden="true" />
                  <span className="text-xs font-medium text-[#28352e] truncate">
                    {selectedFile ? selectedFile.name : 'Choose an image (.jpg, .png)…'}
                  </span>
                  <input
                    ref={fileInputRef}
                    type="file"
                    accept="image/*"
                    onChange={handleFileChange}
                    className="sr-only"
                  />
                </label>

                <button
                  type="button"
                  onClick={handleUploadAndVerify}
                  disabled={!selectedFile || actionBusy === 'verify'}
                  className="px-5 py-2.5 rounded-xl bg-[#145334] hover:bg-[#0f4028] text-white text-xs font-semibold transition-colors cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed whitespace-nowrap"
                >
                  {actionBusy === 'verify' ? 'Verifying…' : 'Upload & Verify'}
                </button>
              </div>

              {selectedPreviewUrl && (
                <div className="flex items-center gap-3 pt-1">
                  <img
                    src={selectedPreviewUrl}
                    alt="Selected preview"
                    className="w-16 h-12 object-cover rounded-lg border border-[#d4ddd5] bg-white"
                  />
                  <span className="text-xs text-[#5c6e63]">
                    Ready to upload and verify
                  </span>
                </div>
              )}
            </div>
          )}

          {/* Photo Viewer */}
          <div className="w-full flex items-center justify-center rounded-2xl overflow-hidden border border-[#dce4dc] bg-[#f8faf8] p-3 min-h-[240px]">
            {displaySrc && !imgError ? (
              <img
                src={displaySrc}
                alt={verifiedResult ? verifiedResult.filename : trap.id}
                className="w-full max-h-[460px] object-contain rounded-xl bg-white"
                onError={() => setImgError(true)}
              />
            ) : (
              <div className="flex flex-col items-center justify-center text-center py-12 px-4">
                <div className="font-display text-sm font-bold text-[#111c17]">
                  No camera photo uploaded yet
                </div>
                <p className="text-xs font-medium text-[#64756b] mt-1 max-w-sm">
                  Waiting for live capture from the trap, or click <strong>Verify</strong> above to upload and check an image.
                </p>
              </div>
            )}
          </div>

          {/* Telemetry Tiles */}
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-3.5">
            <div className="bg-[#f9fbf9] p-4 rounded-xl border border-[#dce4dc]">
              <span className="text-xs font-medium text-[#5c6e63]">Temperature</span>
              <div className="font-display text-xl font-bold text-[#111c17] mt-1 tnum">
                {trap.temp !== '—' ? `${trap.temp} °C` : '—'}
              </div>
            </div>

            <div className="bg-[#f9fbf9] p-4 rounded-xl border border-[#dce4dc]">
              <span className="text-xs font-medium text-[#5c6e63]">Humidity</span>
              <div className="font-display text-xl font-bold text-[#111c17] mt-1 tnum">
                {trap.humidity !== '—' ? `${trap.humidity} %` : '—'}
              </div>
            </div>

            <div className="bg-[#f9fbf9] p-4 rounded-xl border border-[#dce4dc]">
              <span className="text-xs font-medium text-[#5c6e63]">Air Pressure</span>
              <div className="font-display text-xl font-bold text-[#111c17] mt-1 tnum">
                {trap.pressure || '—'}
              </div>
            </div>

            <div className="bg-[#f9fbf9] p-4 rounded-xl border border-[#dce4dc]">
              <span className="text-xs font-medium text-[#5c6e63]">Solar Power</span>
              <div className="font-display text-xl font-bold text-[#145334] mt-1 tnum">
                {trap.battery !== null && trap.battery !== undefined ? `${trap.battery} %` : '—'}
              </div>
            </div>
          </div>
        </div>

        {/* Footer */}
        <div className="px-6 py-3.5 bg-[#f9fbf9] border-t border-[#e8eee8] flex flex-wrap items-center justify-between gap-2">
          <button
            type="button"
            onClick={handleStickyLinerChange}
            disabled={!!actionBusy}
            className="px-4 py-2 rounded-xl text-xs font-semibold border border-amber-400 text-amber-900 bg-amber-50 hover:bg-amber-100 transition-colors cursor-pointer disabled:opacity-50"
          >
            {actionBusy === 'liner' ? 'Resetting…' : 'Sticky Liner Changed'}
          </button>

          <button
            type="button"
            onClick={onClose}
            className="px-5 py-2 rounded-xl text-xs font-semibold bg-[#145334] text-white hover:bg-[#0f4028] transition-colors cursor-pointer"
          >
            Close
          </button>
        </div>
      </div>
    </div>
  );
}
