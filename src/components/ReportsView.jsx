import React, { useState, useMemo, useEffect, useCallback } from 'react';
import {
  useReactTable,
  getCoreRowModel,
  getSortedRowModel,
  getFilteredRowModel,
  getPaginationRowModel,
  flexRender,
} from '@tanstack/react-table';
import {
  ArrowDown,
  ArrowUp,
  ArrowUpDown,
  ChevronLeft,
  ChevronRight,
  Search,
} from 'lucide-react';
import { apiFetch } from '../api';
import { ALL_DISTRICTS, DISTRICTS_BY_STATE } from '../data/authRoles';

function formatDateISO(d) {
  const yr = d.getFullYear();
  const mo = String(d.getMonth() + 1).padStart(2, '0');
  const da = String(d.getDate()).padStart(2, '0');
  return `${yr}-${mo}-${da}`;
}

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

export default function ReportsView({ currentUserRole }) {
  const defaultTo = useMemo(() => formatDateISO(new Date()), []);
  const defaultFrom = useMemo(() => {
    const d = new Date();
    d.setDate(d.getDate() - 6);
    return formatDateISO(d);
  }, []);

  const [districtFilter, setDistrictFilter] = useState(
    currentUserRole?.district || 'All Districts'
  );
  const [trapFilter, setTrapFilter] = useState('All Traps');
  const [fromDate, setFromDate] = useState(defaultFrom);
  const [toDate, setToDate] = useState(defaultTo);
  const [activePreset, setActivePreset] = useState(7);
  const [sorting, setSorting] = useState([]);
  const [globalFilter, setGlobalFilter] = useState('');
  const [exportNotice, setExportNotice] = useState(null);
  const [sortAnnouncement, setSortAnnouncement] = useState('');
  const [reportPayload, setReportPayload] = useState(null);
  const [isRefreshing, setIsRefreshing] = useState(false);

  useEffect(() => {
    if (currentUserRole?.district) {
      setDistrictFilter(currentUserRole.district);
    } else {
      setDistrictFilter('All Districts');
    }
  }, [currentUserRole]);

  const districtOptions = useMemo(() => {
    if (currentUserRole?.district) return [currentUserRole.district];
    if (currentUserRole?.state && DISTRICTS_BY_STATE[currentUserRole.state]) {
      return DISTRICTS_BY_STATE[currentUserRole.state];
    }
    return ALL_DISTRICTS;
  }, [currentUserRole]);

  const applyRangePreset = (days) => {
    const end = new Date();
    const start = new Date();
    start.setDate(end.getDate() - (days - 1));
    setFromDate(formatDateISO(start));
    setToDate(formatDateISO(end));
    setActivePreset(days);
  };

  const loadReports = useCallback(async () => {
    setIsRefreshing(true);
    try {
      const qs = new URLSearchParams();
      if (districtFilter && districtFilter !== 'All Districts') qs.set('district', districtFilter);
      if (trapFilter && trapFilter !== 'All Traps') qs.set('trap_id', trapFilter);
      if (fromDate) qs.set('from_date', fromDate);
      if (toDate) qs.set('to_date', toDate);
      const res = await apiFetch(`/api/analytics/reports?${qs.toString()}`);
      if (!res.ok) return;
      const data = await res.json();
      setReportPayload(data);
    } catch (e) {
      // Keep last loaded state
    } finally {
      setIsRefreshing(false);
    }
  }, [districtFilter, trapFilter, fromDate, toDate]);

  useEffect(() => {
    loadReports();
  }, [loadReports]);

  const reportData = reportPayload?.rows || [];
  const dailyTrend = reportPayload?.daily_trend || [];
  const summary = reportPayload?.summary || {
    total_moths: 0,
    peak_day: '—',
    peak_day_count: 0,
    etl_reached_traps: 0,
    total_traps: 0,
    avg_per_trap: 0,
  };

  const columns = useMemo(
    () => [
      {
        accessorKey: 'id',
        header: 'Trap ID',
        meta: { align: 'left' },
        cell: (info) => (
          <span className="font-mono-code text-xs font-semibold text-[#111c17]">
            {info.getValue()}
          </span>
        ),
      },
      {
        accessorKey: 'district',
        header: 'District',
        meta: { align: 'left' },
        cell: (info) => (
          <span className="text-xs font-semibold text-[#23322a]">{info.getValue()}</span>
        ),
      },
      {
        accessorKey: 'state',
        header: 'State',
        meta: { align: 'left' },
        cell: (info) => (
          <span className="text-xs font-medium text-[#64756b]">{info.getValue()}</span>
        ),
      },
      {
        accessorKey: 'daily_count',
        header: 'Daily',
        meta: { align: 'right' },
        cell: (info) => (
          <span className="font-display text-sm font-bold text-[#111c17] tnum">
            {info.getValue()}
          </span>
        ),
      },
      {
        accessorKey: 'weekly_count',
        header: 'Weekly (7d)',
        meta: { align: 'right' },
        cell: (info) => (
          <span className="font-display text-sm font-bold text-[#111c17] tnum">
            {info.getValue()}
          </span>
        ),
      },
      {
        accessorKey: 'monthly_count',
        header: 'Monthly',
        meta: { align: 'right' },
        cell: (info) => (
          <span className="font-display text-sm font-bold text-[#145334] tnum">
            {info.getValue()}
          </span>
        ),
      },
      {
        accessorKey: 'sheet_4days_str',
        header: '4-Day Sheet',
        meta: { align: 'center' },
        cell: (info) => {
          const row = info.row.original;
          const labels = Array.isArray(row.sheet_4days_labels) ? row.sheet_4days_labels : [];
          const vals = Array.isArray(row.sheet_4days) ? row.sheet_4days : [];
          const title = labels.length === 4 ? labels.map((l, i) => `${l}: ${vals[i]}`).join(' | ') : undefined;
          return (
            <span title={title} className="font-mono-code text-xs text-[#37483e] tnum whitespace-nowrap">
              {info.getValue() || '0 / 0 / 0 / 0'}
            </span>
          );
        },
      },
      {
        accessorKey: 'diff_3days_str',
        header: '3-Day Diff (ETL)',
        meta: { align: 'center' },
        cell: (info) => {
          const row = info.row.original;
          const labels = Array.isArray(row.diff_3days_labels) ? row.diff_3days_labels : [];
          const vals = Array.isArray(row.diff_3days) ? row.diff_3days : [];
          const title = labels.length === 3 ? labels.map((l, i) => `${l}: +${vals[i]}`).join(' | ') : undefined;
          return (
            <span title={title} className="font-mono-code text-xs font-semibold text-[#145334] tnum whitespace-nowrap">
              {info.getValue() || '0 / 0 / 0'}
            </span>
          );
        },
      },
      {
        accessorKey: 'etl_status',
        header: 'ETL Status',
        meta: { align: 'center' },
        cell: (info) => {
          const val = info.getValue();
          const isReached = val === 'Reached';
          return (
            <span
              className={`inline-block px-2.5 py-1 rounded-full text-xs font-semibold ${
                isReached
                  ? 'bg-red-50 text-red-700 border border-red-200'
                  : 'bg-emerald-50 text-[#145334] border border-emerald-200'
              }`}
            >
              {val}
            </span>
          );
        },
      },
      {
        accessorKey: 'status',
        header: 'Status',
        meta: { align: 'center' },
        cell: (info) => {
          const val = info.getValue();
          const isActive = val === 'Active';
          return (
            <span
              className={`inline-block px-2.5 py-1 rounded-full text-xs font-semibold ${
                isActive
                  ? 'bg-[#edf6f0] text-[#145334]'
                  : 'bg-slate-100 text-slate-600'
              }`}
            >
              {val}
            </span>
          );
        },
      },
    ],
    []
  );

  const table = useReactTable({
    data: reportData,
    columns,
    state: { sorting, globalFilter },
    onSortingChange: setSorting,
    onGlobalFilterChange: setGlobalFilter,
    getCoreRowModel: getCoreRowModel(),
    getSortedRowModel: getSortedRowModel(),
    getFilteredRowModel: getFilteredRowModel(),
    getPaginationRowModel: getPaginationRowModel(),
    initialState: { pagination: { pageSize: 10 } },
  });

  const handleSortClick = (header) => {
    const nextDir = header.column.getNextSortingOrder();
    header.column.toggleSorting();
    const colLabel =
      typeof header.column.columnDef.header === 'string'
        ? header.column.columnDef.header
        : header.column.id;
    const dirLabel =
      nextDir === 'asc' ? 'ascending' : nextDir === 'desc' ? 'descending' : 'default';
    setSortAnnouncement(
      `Sorted by ${colLabel}, ${dirLabel}, ${table.getFilteredRowModel().rows.length} rows`
    );
  };

  const handleExportCSV = () => {
    const headers = [
      'Trap ID',
      'District',
      'State',
      'Daily Count',
      'Weekly Count',
      'Monthly Count',
      'Range Moths',
      '4-Day Sheet Count',
      '3-Day ETL Diff',
      'ETL Status',
      'Status',
      'Last Sync',
    ];
    const rows = reportData.map((d) => [
      d.id,
      d.district,
      d.state,
      d.daily_count,
      d.weekly_count,
      d.monthly_count,
      d.range_moths,
      `"${d.sheet_4days_str || '0 / 0 / 0 / 0'}"`,
      `"${d.diff_3days_str || '0 / 0 / 0'}"`,
      d.etl_status,
      d.status,
      d.last_sync,
    ]);
    const csvContent =
      'data:text/csv;charset=utf-8,' +
      [headers.join(','), ...rows.map((e) => e.join(','))].join('\n');
    const link = document.createElement('a');
    link.setAttribute('href', encodeURI(csvContent));
    link.setAttribute('download', `CICR_PBW_Report_${fromDate}_to_${toDate}.csv`);
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);

    setExportNotice(`Exported ${reportData.length} trap record(s) to CSV.`);
    setTimeout(() => setExportNotice(null), 3000);
  };

  const trendAxis = useMemo(
    () => computeYAxis(Math.max(...dailyTrend.map((d) => d.count), 10), 20),
    [dailyTrend]
  );
  const trendEtlLinePct = Math.min(100, Math.round((8 / trendAxis.maxVal) * 100));

  const stats = [
    {
      title: 'Range Total Catch',
      value: summary.total_moths,
      subtext: `${fromDate} to ${toDate}`,
      valueClass: 'text-[#111c17]',
    },
    {
      title: 'Peak Trap Day',
      value: summary.peak_day,
      subtext: `${summary.peak_day_count} PBW`,
      valueClass: 'text-[#111c17]',
    },
    {
      title: 'ETL Reached Traps',
      value: summary.etl_reached_traps,
      subtext: '3 continuous days ≥ 8',
      valueClass: summary.etl_reached_traps > 0 ? 'text-red-600' : 'text-[#145334]',
    },
    {
      title: 'Average per Trap',
      value: summary.avg_per_trap,
      subtext: `${summary.total_traps} active trap${summary.total_traps === 1 ? '' : 's'}`,
      valueClass: 'text-[#111c17]',
    },
  ];

  const filteredCount = table.getFilteredRowModel().rows.length;

  return (
    <div className="space-y-5 animate-fadeIn">
      {/* Clean Filter & Export Bar */}
      <section
        aria-label="Report Filters"
        className="bg-white rounded-2xl p-4 sm:p-5 border border-[#dce4dc] shadow-[0_1px_2px_rgba(16,40,28,0.03)] space-y-3.5"
      >
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h3 className="font-display text-sm font-bold text-[#111c17]">
            Report Filters
          </h3>

          <div className="inline-flex items-center rounded-lg bg-[#f1f5f2] p-0.5 border border-[#dce4dc]">
            {[7, 14, 30].map((days) => (
              <button
                key={days}
                type="button"
                onClick={() => applyRangePreset(days)}
                className={`px-3 py-1 rounded-md text-xs font-semibold cursor-pointer transition-colors ${
                  activePreset === days
                    ? 'bg-[#145334] text-white'
                    : 'text-[#52655a] hover:text-[#111c17]'
                }`}
              >
                {days}D
              </button>
            ))}
          </div>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-12 gap-3 items-end">
          <div className="lg:col-span-2 flex flex-col">
            <label htmlFor="report-district" className="text-[11px] font-semibold text-[#5c6e63] uppercase tracking-wider mb-1">
              District
            </label>
            <select
              id="report-district"
              value={districtFilter}
              disabled={!!currentUserRole?.district}
              onChange={(e) => setDistrictFilter(e.target.value)}
              className="text-xs px-3 py-2.5 rounded-xl border border-[#d6dfd6] bg-[#fafcfa] text-[#111c17] font-medium focus:outline-none focus:ring-2 focus:ring-[#145334]/20 focus:border-[#145334] disabled:bg-[#f1f4f2] disabled:text-[#64756b]"
            >
              {!currentUserRole?.district && <option value="All Districts">All Districts</option>}
              {districtOptions.map((d) => (
                <option key={d} value={d}>
                  {d}
                </option>
              ))}
            </select>
          </div>

          <div className="lg:col-span-3 flex flex-col">
            <label htmlFor="report-trap" className="text-[11px] font-semibold text-[#5c6e63] uppercase tracking-wider mb-1">
              Trap ID
            </label>
            <select
              id="report-trap"
              value={trapFilter}
              onChange={(e) => setTrapFilter(e.target.value)}
              className="font-mono-code text-xs px-3 py-2.5 rounded-xl border border-[#d6dfd6] bg-[#fafcfa] text-[#111c17] font-medium focus:outline-none focus:ring-2 focus:ring-[#145334]/20 focus:border-[#145334]"
            >
              <option value="All Traps">All Traps</option>
              {reportData.map((t) => (
                <option key={t.id} value={t.id}>
                  {t.id} ({t.district})
                </option>
              ))}
            </select>
          </div>

          <div className="lg:col-span-2 flex flex-col">
            <label htmlFor="report-from" className="text-[11px] font-semibold text-[#5c6e63] uppercase tracking-wider mb-1">
              From
            </label>
            <input
              id="report-from"
              type="date"
              value={fromDate}
              onChange={(e) => {
                setFromDate(e.target.value);
                setActivePreset(null);
              }}
              className="font-mono-code text-xs px-3 py-2.5 rounded-xl border border-[#d6dfd6] bg-[#fafcfa] text-[#111c17] font-medium tnum focus:outline-none focus:ring-2 focus:ring-[#145334]/20 focus:border-[#145334]"
            />
          </div>

          <div className="lg:col-span-2 flex flex-col">
            <label htmlFor="report-to" className="text-[11px] font-semibold text-[#5c6e63] uppercase tracking-wider mb-1">
              To
            </label>
            <input
              id="report-to"
              type="date"
              value={toDate}
              onChange={(e) => {
                setToDate(e.target.value);
                setActivePreset(null);
              }}
              className="font-mono-code text-xs px-3 py-2.5 rounded-xl border border-[#d6dfd6] bg-[#fafcfa] text-[#111c17] font-medium tnum focus:outline-none focus:ring-2 focus:ring-[#145334]/20 focus:border-[#145334]"
            />
          </div>

          <div className="sm:col-span-2 lg:col-span-3 flex items-center gap-2">
            <button
              type="button"
              disabled={isRefreshing}
              onClick={() => {
                loadReports();
                setExportNotice('Report updated.');
                setTimeout(() => setExportNotice(null), 2000);
              }}
              className="flex-1 px-4 py-2.5 rounded-xl text-xs font-semibold bg-[#145334] text-white hover:bg-[#0f4028] transition-colors cursor-pointer disabled:opacity-60 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#145334]"
            >
              {isRefreshing ? 'Loading…' : 'Generate'}
            </button>
            <button
              type="button"
              onClick={handleExportCSV}
              className="flex-1 px-4 py-2.5 rounded-xl text-xs font-semibold border border-[#cfd9d0] bg-white text-[#15201b] hover:bg-[#f4f8f5] hover:border-[#145334]/40 transition-colors cursor-pointer focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#145334]"
            >
              Export CSV
            </button>
          </div>
        </div>
      </section>

      {exportNotice && (
        <div
          role="status"
          className="bg-[#eef7f1] border border-emerald-200 text-[#145334] px-4 py-2.5 rounded-xl text-xs font-semibold animate-fadeIn"
        >
          {exportNotice}
        </div>
      )}

      {/* 4 Clean Summary Metric Cards (Zero Icon Clutter) */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
        {stats.map((stat, idx) => (
          <div
            key={idx}
            className="bg-white rounded-2xl p-5 border border-[#dce4dc] shadow-[0_1px_2px_rgba(16,40,28,0.03)]"
          >
            <p className="text-xs font-medium text-[#5c6e63]">{stat.title}</p>
            <p className={`font-display text-3xl font-bold tracking-tight mt-1.5 tnum ${stat.valueClass}`}>
              {stat.value}
            </p>
            <p className="text-xs text-[#73857a] mt-1">{stat.subtext}</p>
          </div>
        ))}
      </div>

      {/* Daily Catch Trend Chart */}
      <article className="bg-white rounded-2xl border border-[#dce4dc] shadow-[0_1px_3px_rgba(16,40,28,0.04)] overflow-hidden">
        <div className="px-6 py-4 border-b border-[#edf2ed] flex items-center justify-between gap-3">
          <h3 className="font-display text-sm font-bold text-[#111c17]">
            Daily Moth Catch Trend
          </h3>
          <span className="font-mono-code text-xs font-medium text-[#64756b] tnum">
            {fromDate} – {toDate}
          </span>
        </div>

        <div className="p-6 pt-7">
          {dailyTrend.length === 0 ? (
            <div className="h-56 flex items-center justify-center text-xs font-medium text-[#73857a]">
              No daily trend data for this range.
            </div>
          ) : (
            <div className="relative h-60 flex items-stretch">
              <div className="w-5 flex items-center justify-center -ml-1">
                <span className="text-[11px] text-[#73857a] font-medium -rotate-90 whitespace-nowrap">
                  PBW Count
                </span>
              </div>

              <div className="absolute left-6 right-0 top-0 bottom-9 flex flex-col justify-between pointer-events-none">
                {trendAxis.steps.map((stepVal) => (
                  <div key={stepVal} className="flex items-center gap-2 w-full">
                    <span className="text-[11px] text-[#7a8b80] font-medium w-7 text-right tnum">
                      {stepVal}
                    </span>
                    <div className="flex-1 border-b border-dashed border-[#eaefea]" />
                  </div>
                ))}
              </div>

              <div
                style={{ bottom: `calc(36px + ${trendEtlLinePct}% * 0.84)` }}
                className="absolute left-16 right-0 border-t border-dashed border-amber-500/70 pointer-events-none z-10 flex justify-end"
              >
                <span className="-mt-4 text-[10px] font-semibold px-1.5 py-0.5 rounded bg-amber-50 text-amber-700">
                  ETL 8
                </span>
              </div>

              <div className="flex-1 ml-8 mr-2 flex items-end justify-between gap-2 pb-9 pt-2 relative z-20">
                {dailyTrend.map((item, idx) => {
                  const heightPct = Math.min(
                    100,
                    Math.round((item.count / trendAxis.maxVal) * 100)
                  );
                  const showLabel =
                    dailyTrend.length <= 14 || idx % 2 === 0 || idx === dailyTrend.length - 1;
                  return (
                    <div
                      key={item.date}
                      className="flex-1 flex flex-col items-center h-full justify-end group relative"
                    >
                      <div className="opacity-0 group-hover:opacity-100 transition-opacity absolute bottom-full mb-2 px-2.5 py-1.5 bg-[#111c17] text-white text-[11px] rounded-lg font-medium pointer-events-none whitespace-nowrap shadow-md z-30 tnum">
                        {item.label}: {item.count} PBW
                      </div>
                      {item.count > 0 && (
                        <span className="text-[10.5px] font-semibold text-[#1f2e26] mb-1 tnum">
                          {item.count}
                        </span>
                      )}
                      <div
                        style={{ height: `${Math.max(heightPct, item.count > 0 ? 4 : 1.5)}%` }}
                        className={`w-full max-w-[36px] rounded-t-md transition-all duration-300 ${
                          item.count >= 8
                            ? 'bg-amber-500 group-hover:bg-amber-600'
                            : 'bg-[#145334] group-hover:bg-[#1b6d44]'
                        }`}
                      />
                      {showLabel && (
                        <div className="absolute top-full mt-2 text-[10.5px] text-[#5c6e63] font-medium whitespace-nowrap tnum">
                          {item.label}
                        </div>
                      )}
                    </div>
                  );
                })}
              </div>
            </div>
          )}
        </div>
      </article>

      {/* Accessible Sortable Trap-wise ETL Report Table */}
      <article className="bg-white rounded-2xl border border-[#dce4dc] shadow-[0_1px_3px_rgba(16,40,28,0.04)] overflow-hidden">
        <div className="px-6 py-4 border-b border-[#edf2ed] flex flex-col sm:flex-row items-start sm:items-center justify-between gap-3">
          <h3 id="reports-table-heading" className="font-display text-sm font-bold text-[#111c17]">
            Trap-wise ETL Report
          </h3>

          <div className="relative w-full sm:w-64">
            <Search
              className="w-3.5 h-3.5 text-[#7a8b80] absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none"
              aria-hidden="true"
            />
            <input
              type="search"
              aria-label="Filter trap rows"
              placeholder="Search Trap ID or district…"
              value={globalFilter}
              onChange={(e) => setGlobalFilter(e.target.value)}
              className="w-full text-xs pl-9 pr-3 py-2 rounded-xl border border-[#d6dfd6] bg-[#fafcfa] text-[#111c17] placeholder-[#809187] focus:outline-none focus:ring-2 focus:ring-[#145334]/20 focus:border-[#145334]"
            />
          </div>
        </div>

        <div role="status" className="sr-only">
          {sortAnnouncement}
        </div>

        <div
          tabIndex={0}
          role="region"
          aria-labelledby="reports-table-heading"
          className="overflow-x-auto focus-visible:outline-2 focus-visible:outline-inset focus-visible:outline-[#145334]"
        >
          <table className="w-full min-w-[920px] text-left border-collapse">
            <caption className="sr-only">
              Trap-wise Pink Bollworm daily, weekly, monthly counts and Economic Threshold Level status
            </caption>
            <thead className="sticky top-0 z-10 bg-[#f7faf8] border-b border-[#e4ece5]">
              {table.getHeaderGroups().map((headerGroup) => (
                <tr key={headerGroup.id}>
                  {headerGroup.headers.map((header) => {
                    const sorted = header.column.getIsSorted();
                    const ariaSort =
                      sorted === 'asc'
                        ? 'ascending'
                        : sorted === 'desc'
                          ? 'descending'
                          : undefined;
                    const align = header.column.columnDef.meta?.align || 'left';
                    const justifyClass =
                      align === 'right'
                        ? 'justify-end'
                        : align === 'center'
                          ? 'justify-center'
                          : 'justify-start';
                    return (
                      <th
                        key={header.id}
                        scope="col"
                        aria-sort={ariaSort}
                        className="p-0 text-[11px] font-semibold text-[#5c6e63] uppercase tracking-wider"
                      >
                        <button
                          type="button"
                          aria-description="Sortable"
                          onClick={() => handleSortClick(header)}
                          className={`w-full min-h-[42px] px-4 py-3 flex items-center gap-1.5 ${justifyClass} cursor-pointer hover:text-[#145334] hover:bg-[#eef4f0] transition-colors focus-visible:outline-2 focus-visible:outline-inset focus-visible:outline-[#145334]`}
                        >
                          <span>
                            {flexRender(header.column.columnDef.header, header.getContext())}
                          </span>
                          {sorted === 'asc' ? (
                            <ArrowUp className="w-3.5 h-3.5 text-[#145334]" aria-hidden="true" />
                          ) : sorted === 'desc' ? (
                            <ArrowDown className="w-3.5 h-3.5 text-[#145334]" aria-hidden="true" />
                          ) : (
                            <ArrowUpDown className="w-3.5 h-3.5 text-[#a6b6ac]" aria-hidden="true" />
                          )}
                        </button>
                      </th>
                    );
                  })}
                </tr>
              ))}
            </thead>
            <tbody className="divide-y divide-[#edf2ed] bg-white text-sm">
              {table.getRowModel().rows.length === 0 ? (
                <tr>
                  <td colSpan={10} className="py-14 text-center text-xs font-medium text-[#73857a]">
                    No trap records match the selected filter.
                  </td>
                </tr>
              ) : (
                table.getRowModel().rows.map((row) => (
                  <tr key={row.id} className="hover:bg-[#f8fbf9] transition-colors">
                    {row.getVisibleCells().map((cell, cellIdx) => {
                      const align = cell.column.columnDef.meta?.align || 'left';
                      const alignClass =
                        align === 'right'
                          ? 'text-right'
                          : align === 'center'
                            ? 'text-center'
                            : 'text-left';
                      if (cellIdx === 0) {
                        return (
                          <th
                            key={cell.id}
                            scope="row"
                            className={`py-3.5 px-4 font-normal ${alignClass}`}
                          >
                            {flexRender(cell.column.columnDef.cell, cell.getContext())}
                          </th>
                        );
                      }
                      return (
                        <td key={cell.id} className={`py-3.5 px-4 ${alignClass}`}>
                          {flexRender(cell.column.columnDef.cell, cell.getContext())}
                        </td>
                      );
                    })}
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>

        <div className="px-6 py-3.5 border-t border-[#edf2ed] bg-[#fbfdfb] flex flex-wrap items-center justify-between gap-3 text-xs text-[#5c6e63]">
          <div className="font-medium tnum">
            Showing <strong className="font-semibold text-[#111c17]">{filteredCount}</strong> of{' '}
            <strong className="font-semibold text-[#111c17]">{reportData.length}</strong> trap(s)
          </div>
          <div className="flex items-center gap-2">
            <button
              type="button"
              aria-label="Previous page"
              onClick={() => table.previousPage()}
              disabled={!table.getCanPreviousPage()}
              className="p-1.5 rounded-lg border border-[#d6dfd6] bg-white hover:bg-[#f3f7f4] disabled:opacity-40 cursor-pointer disabled:cursor-not-allowed transition-colors"
            >
              <ChevronLeft className="w-4 h-4 text-[#15201b]" aria-hidden="true" />
            </button>
            <span className="font-semibold text-[#111c17] px-2 tnum">
              Page {table.getState().pagination.pageIndex + 1} of {Math.max(1, table.getPageCount())}
            </span>
            <button
              type="button"
              aria-label="Next page"
              onClick={() => table.nextPage()}
              disabled={!table.getCanNextPage()}
              className="p-1.5 rounded-lg border border-[#d6dfd6] bg-white hover:bg-[#f3f7f4] disabled:opacity-40 cursor-pointer disabled:cursor-not-allowed transition-colors"
            >
              <ChevronRight className="w-4 h-4 text-[#15201b]" aria-hidden="true" />
            </button>
          </div>
        </div>
      </article>
    </div>
  );
}
