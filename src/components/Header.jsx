import React from 'react';
import { LogOut } from 'lucide-react';

const NAV_ITEMS = [
  { id: 'overview', label: 'Overview' },
  { id: 'traps', label: 'Trap View' },
  { id: 'reports', label: 'Reports' },
];

export default function Header({ currentView, setCurrentView, currentUserRole, onLogout }) {
  const officerName =
    currentUserRole?.id === 'central_directorate'
      ? 'Dr. K. Rameash'
      : currentUserRole?.name || 'Administrator';

  const officerDesignation =
    currentUserRole?.id === 'central_directorate'
      ? 'Principal Scientist, ICAR-CICR'
      : (currentUserRole?.designation || '').replace(
          /National Project Directorate/gi,
          'Principal Scientist, ICAR-CICR'
        );

  return (
    <header className="mb-6 bg-white rounded-2xl border border-[#dce4dc] shadow-[0_1px_3px_rgba(16,40,28,0.04)] px-5 py-3.5 flex flex-col lg:flex-row lg:items-center lg:justify-between gap-4 select-none">
      {/* Left Side: ICAR Logo + Brand Title + Profile & Logout */}
      <div className="flex flex-col sm:flex-row sm:items-center gap-3 sm:gap-5 min-w-0">
        {/* Brand Block: ICAR Emblem + ICAR-CICR + AI Smart Pheromone Trap */}
        <div className="flex items-center gap-3 shrink-0">
          <img
            src="/icar-logo.jpg"
            alt="ICAR Emblem"
            className="w-10 h-10 object-contain shrink-0 bg-white rounded-lg"
          />
          <div className="flex flex-wrap items-baseline gap-x-3 gap-y-0.5 leading-tight">
            <span className="font-display text-lg font-extrabold tracking-tight text-[#145334]">
              ICAR-CICR
            </span>
            <span className="text-sm font-semibold text-[#52655a]">
              AI Smart Pheromone Trap
            </span>
          </div>
        </div>

        <div className="hidden sm:block h-7 w-px bg-[#dce4dc] shrink-0" />

        {/* Profile & Logout placed neatly on the left side */}
        <div className="flex items-center gap-2.5 min-w-0">
          <div className="flex items-center gap-2.5 px-3 py-1.5 rounded-xl bg-[#f7faf8] border border-[#e3ebe4] min-w-0">
            <img
              src="/cicr-logo.png"
              alt="CICR Emblem"
              className="w-7 h-7 rounded-full border border-emerald-600/30 object-cover shrink-0"
            />
            <div className="text-left min-w-0">
              <div className="text-xs font-bold text-[#111c17] leading-tight truncate">
                {officerName}
              </div>
              <div className="text-[10.5px] text-[#5c6e63] font-medium leading-tight truncate">
                {officerDesignation}
              </div>
            </div>
          </div>

          <button
            type="button"
            onClick={onLogout}
            className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl border border-[#dce4dc] bg-white text-[#52655a] hover:text-red-700 hover:border-red-200 hover:bg-red-50/70 transition-colors text-xs font-semibold cursor-pointer shrink-0"
            title="Log out of portal"
          >
            <LogOut className="w-3.5 h-3.5" aria-hidden="true" />
            <span>Logout</span>
          </button>
        </div>
      </div>

      {/* Right Side: Individual Direct Route Tabs */}
      <nav aria-label="Primary navigation" className="flex items-center gap-1.5 self-start lg:self-auto">
        {NAV_ITEMS.map((item) => {
          const isActive = currentView === item.id;
          return (
            <button
              key={item.id}
              type="button"
              onClick={() => setCurrentView(item.id)}
              aria-current={isActive ? 'page' : undefined}
              className={`px-4 py-2 rounded-xl text-xs font-semibold transition-all cursor-pointer whitespace-nowrap ${
                isActive
                  ? 'bg-[#145334] text-white shadow-xs'
                  : 'text-[#425449] hover:text-[#145334] hover:bg-[#eef4f0]'
              }`}
            >
              {item.label}
            </button>
          );
        })}
      </nav>
    </header>
  );
}
