import React, { useState, useMemo, useEffect, useCallback } from 'react';
import {
  useReactTable,
  getCoreRowModel,
  getSortedRowModel,
  getFilteredRowModel,
  getPaginationRowModel,
  flexRender,
} from '@tanstack/react-table';
import { Download, ArrowUpDown, ChevronLeft, ChevronRight, CheckCircle2 } from 'lucide-react';
import { apiFetch } from '../api';
import { ALL_DISTRICTS, DISTRICTS_BY_STATE } from '../data/authRoles';

function formatDateISO(d) {
  const yr = d.getFullYear();
  const mo = String(d.getMonth() + 1).padStart(2, '0');
  const da = String(d.getDate()).padStart(2, '0');
  return `${yr}-${mo}-${da}`;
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
  const [sorting, setSorting] = useState([]);
  const [globalFilter, setGlobalFilter] = useState('');
  const [exportNotice, setExportNotice] = useState(null);
  const [reportPayload, setReportPayload] = useState(null);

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

  const loadReports = useCallback(async () => {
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
        cell: (info) => <span className="font-bold text-[#1c2826]">{info.getValue()}</span>,
      },
      {
        accessorKey: 'district',
        header: 'District',
        cell: (info) => <span className="text-[#3c4a40] font-medium">{info.getValue()}</span>,
      },
      {
        accessorKey: 'state',
        header: 'State',
        cell: (info) => <span className="text-[#78887e]">{info.getValue()}</span>,
      },
      {
        accessorKey: 'daily_count',
        header: 'Daily',
        cell: (info) => <span className="font-bold text-[#1c2826] tnum">{info.getValue()}</span>,
      },
      {
        accessorKey: 'weekly_count',
        header: 'Weekly (7d)',
        cell: (info) => <span className="font-bold text-[#1c2826] tnum">{info.getValue()}</span>,
      },
      {
        accessorKey: 'monthly_count',
        header: 'Monthly',
        cell: (info) => <span className="font-bold text-[#145334] tnum">{info.getValue()}</span>,
      },
      {
        accessorKey: 'etl_status',
        header: 'ETL Status',
        cell: (info) => {
          const val = info.getValue();
          const isReached = val === 'Reached';
          return (
            <span
              className={`inline-block px-2.5 py-0.5 rounded-full text-[11px] font-bold ${
                isReached ? 'bg-red-100 text-red-700' : 'bg-[#eaf5ed] text-[#166534]'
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
        cell: (info) => {
          const val = info.getValue();
          const isActive = val === 'Active';
          return (
            <span
              className={`inline-block px-2.5 py-0.5 rounded-full text-[11px] font-semibold ${
                isActive ? 'bg-[#eaf5ed] text-[#166534]' : 'bg-red-50 text-red-600'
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

  const handleExportCSV = () => {
    const headers = ['Trap ID', 'District', 'State', 'Daily Count', 'Weekly Count', 'Monthly Count', 'Range Moths', 'ETL Status', 'Status', 'Last Sync'];
    const rows = reportData.map((d) => [
      d.id,
      d.district,
      d.state,
      d.daily_count,
      d.weekly_count,
      d.monthly_count,
      d.range_moths,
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

    setExportNotice('Live PostgreSQL report exported as CSV!');
    setTimeout(() => setExportNotice(null), 3000);
  };

  const maxDailyTrend = Math.max(...dailyTrend.map((d) => d.count), 10);

  const stats = [
    {
      title: 'Range Moths',
      value: summary.total_moths,
      subtext: `${fromDate} → ${toDate}`,
      color: 'bg-[#165a39]',
    },
    {
      title: 'Peak Trap Day',
      value: summary.peak_day,
      subtext: `${summary.peak_day_count} PBW`,
      color: 'bg-[#d97706]',
    },
    {
      title: 'ETL Reached Traps',
      value: summary.etl_reached_traps,
      subtext: '3 continuous days ≥ 8',
      color: 'bg-[#dc2626]',
    },
    {
      title: 'Avg per Trap',
      value: summary.avg_per_trap,
      subtext: `Across ${summary.total_traps} trap(s)`,
      color: 'bg-[#2563eb]',
    },
  ];

  return (
    <div className="space-y-6">
      {/* Filter Row */}
      <div className="bg-white rounded-2xl p-3 border border-[#e4e8e0] shadow-xs flex flex-wrap items-center gap-3">
        <div className="flex flex-col min-w-[140px] flex-1">
          <label className="text-[10px] font-bold text-[#78887e] uppercase mb-1">District</label>
          <select
            value={districtFilter}
            disabled={!!currentUserRole?.district}
            onChange={(e) => setDistrictFilter(e.target.value)}
            className="text-xs px-3 py-2 rounded-xl border border-[#e4e8e0] bg-[#fbfcfb] text-[#1c2826] font-medium focus:outline-none focus:ring-1 focus:ring-[#165a39] disabled:bg-gray-100"
          >
            {!currentUserRole?.district && <option value="All Districts">All Districts</option>}
            {districtOptions.map((d) => (
              <option key={d} value={d}>
                {d}
              </option>
            ))}
          </select>
        </div>

        <div className="flex flex-col min-w-[140px] flex-1">
          <label className="text-[10px] font-bold text-[#78887e] uppercase mb-1">Trap</label>
          <select
            value={trapFilter}
            onChange={(e) => setTrapFilter(e.target.value)}
            className="text-xs px-3 py-2 rounded-xl border border-[#e4e8e0] bg-[#fbfcfb] text-[#1c2826] font-medium focus:outline-none focus:ring-1 focus:ring-[#165a39]"
          >
            <option value="All Traps">All Traps</option>
            {reportData.map((t) => (
              <option key={t.id} value={t.id}>
                {t.id} ({t.district})
              </option>
            ))}
          </select>
        </div>

        <div className="flex flex-col min-w-[130px] flex-1">
          <label className="text-[10px] font-bold text-[#78887e] uppercase mb-1">From</label>
          <input
            type="date"
            value={fromDate}
            onChange={(e) => setFromDate(e.target.value)}
            className="text-xs px-3 py-2 rounded-xl border border-[#e4e8e0] bg-[#fbfcfb] text-[#1c2826] font-medium"
          />
        </div>

        <div className="flex flex-col min-w-[130px] flex-1">
          <label className="text-[10px] font-bold text-[#78887e] uppercase mb-1">To</label>
          <input
            type="date"
            value={toDate}
            onChange={(e) => setToDate(e.target.value)}
            className="text-xs px-3 py-2 rounded-xl border border-[#e4e8e0] bg-[#fbfcfb] text-[#1c2826] font-medium"
          />
        </div>

        <div className="flex items-center gap-2 pt-4">
          <button
            onClick={() => {
              loadReports();
              setExportNotice('Live PostgreSQL report refreshed.');
              setTimeout(() => setExportNotice(null), 2000);
            }}
            className="px-5 py-2 rounded-xl text-xs font-semibold bg-[#145334] text-white hover:bg-[#10432a] transition-colors shadow-sm cursor-pointer"
          >
            Generate
          </button>
          <button
            onClick={handleExportCSV}
            className="px-4 py-2 rounded-xl text-xs font-semibold border border-[#d6ddd3] bg-white text-[#1c2826] hover:bg-gray-50 transition-colors flex items-center gap-1.5 cursor-pointer"
          >
            <Download className="w-3.5 h-3.5 text-[#145334]" />
            Export CSV
          </button>
        </div>
      </div>

      {exportNotice && (
        <div className="bg-[#eaf5ed] border border-emerald-300 text-[#166534] px-4 py-2 rounded-xl text-xs font-medium flex items-center gap-2 animate-fadeIn">
          <CheckCircle2 className="w-4 h-4 text-[#166534]" />
          {exportNotice}
        </div>
      )}

      {/* 4 Live Summary Cards */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
        {stats.map((stat, idx) => (
          <div key={idx} className="bg-white rounded-2xl p-5 border border-[#e4e8e0] shadow-xs">
            <div className="flex items-center gap-2 mb-2">
              <span className={`w-1 h-3.5 rounded-full ${stat.color}`} />
              <span className="text-xs font-semibold text-[#5f6e63]">{stat.title}</span>
            </div>
            <div className="text-3xl font-extrabold tracking-tight text-[#1c2826] tnum">{stat.value}</div>
            <div className="text-[12px] text-[#78887e] mt-1 font-medium">{stat.subtext}</div>
          </div>
        ))}
      </div>

      {/* Daily Trend Chart (6 AM -> 6 AM) */}
      <div className="bg-white rounded-2xl p-6 border border-[#e4e8e0] shadow-xs">
        <div className="mb-6">
          <h3 className="text-base font-bold text-[#1c2826]">Daily Moth Catch Trend (6 AM → 6 AM)</h3>
          <p className="text-xs text-[#78887e] mt-0.5">Live PostgreSQL counts across traps in your jurisdiction</p>
        </div>

        <div className="h-56 flex items-end justify-between gap-2 pt-4 px-2 border-b border-[#eef1eb] relative">
          {dailyTrend.map((item) => {
            const heightPct = Math.round((item.count / (maxDailyTrend * 1.15)) * 100);
            return (
              <div key={item.date} className="flex-1 flex flex-col items-center h-full justify-end group z-10">
                <div className="opacity-0 group-hover:opacity-100 transition-opacity mb-2 px-2 py-1 bg-[#145334] text-white text-[11px] rounded-md font-medium pointer-events-none whitespace-nowrap shadow-sm">
                  {item.label}: {item.count} PBW
                </div>
                <div
                  style={{ height: `${Math.max(heightPct, item.count > 0 ? 4 : 1)}%` }}
                  className="w-full max-w-[40px] bg-[#1d7044] hover:bg-[#165a39] rounded-t-md transition-all duration-300"
                />
                <div className="text-[11px] text-[#78887e] font-medium mt-2.5 whitespace-nowrap">
                  {item.label}
                </div>
              </div>
            );
          })}
        </div>
      </div>

      {/* Trap-wise Report Table */}
      <div className="bg-white rounded-2xl p-6 border border-[#e4e8e0] shadow-xs">
        <div className="flex flex-col sm:flex-row items-start sm:items-center justify-between gap-3 mb-4">
          <div>
            <h3 className="text-base font-bold text-[#1c2826]">Trap-wise Live ETL Report</h3>
            <p className="text-xs text-[#78887e] mt-0.5">Click column headers to sort</p>
          </div>
          <input
            type="text"
            placeholder="Filter table rows..."
            value={globalFilter}
            onChange={(e) => setGlobalFilter(e.target.value)}
            className="text-xs px-3 py-1.5 rounded-xl border border-[#e4e8e0] bg-[#fbfcfb] text-[#1c2826] placeholder-[#8a9990]"
          />
        </div>

        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse">
            <thead>
              {table.getHeaderGroups().map((headerGroup) => (
                <tr key={headerGroup.id} className="border-b border-[#eef1eb] text-[11px] font-semibold text-[#78887e] uppercase tracking-wider">
                  {headerGroup.headers.map((header) => (
                    <th key={header.id} className="pb-3 px-3 cursor-pointer select-none" onClick={header.column.getToggleSortingHandler()}>
                      <div className="flex items-center gap-1.5">
                        {flexRender(header.column.columnDef.header, header.getContext())}
                        <ArrowUpDown className="w-3 h-3 text-gray-400 opacity-60" />
                      </div>
                    </th>
                  ))}
                </tr>
              ))}
            </thead>
            <tbody className="divide-y divide-[#f4f6f1] text-xs font-medium text-[#1c2826]">
              {table.getRowModel().rows.length === 0 ? (
                <tr>
                  <td colSpan={8} className="py-10 text-center text-xs text-[#78887e]">
                    No trap records found for this filter.
                  </td>
                </tr>
              ) : (
                table.getRowModel().rows.map((row) => (
                  <tr key={row.id} className="hover:bg-[#f9faf7] transition-colors">
                    {row.getVisibleCells().map((cell) => (
                      <td key={cell.id} className="py-3.5 px-3">
                        {flexRender(cell.column.columnDef.cell, cell.getContext())}
                      </td>
                    ))}
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>

        <div className="mt-4 pt-3 border-t border-[#eef1eb] flex items-center justify-between text-xs text-[#78887e]">
          <div>Showing {reportData.length} trap(s)</div>
          <div className="flex items-center gap-2">
            <button
              onClick={() => table.previousPage()}
              disabled={!table.getCanPreviousPage()}
              className="p-1.5 rounded-lg border border-[#e4e8e0] hover:bg-gray-100 disabled:opacity-40"
            >
              <ChevronLeft className="w-4 h-4 text-[#1c2826]" />
            </button>
            <span className="font-semibold text-[#1c2826]">
              Page {table.getState().pagination.pageIndex + 1} of {Math.max(1, table.getPageCount())}
            </span>
            <button
              onClick={() => table.nextPage()}
              disabled={!table.getCanNextPage()}
              className="p-1.5 rounded-lg border border-[#e4e8e0] hover:bg-gray-100 disabled:opacity-40"
            >
              <ChevronRight className="w-4 h-4 text-[#1c2826]" />
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
