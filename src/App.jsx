import React, { useState, useEffect } from 'react';
import Sidebar from './components/Sidebar';
import Header from './components/Header';
import OverviewView from './components/OverviewView';
import TrapView from './components/TrapView';
import ReportsView from './components/ReportsView';
import LoginPage from './components/LoginPage';
import { apiFetch, clearAuthSession, getAuthToken, setAuthSession } from './api';

export default function App() {
  const [isAuthenticated, setIsAuthenticated] = useState(() => {
    return sessionStorage.getItem('cicr_auth') === 'true' && Boolean(getAuthToken());
  });

  const [currentUserRole, setCurrentUserRole] = useState(() => {
    const saved = sessionStorage.getItem('cicr_user_role');
    if (saved) {
      try {
        return JSON.parse(saved);
      } catch (e) {
        return null;
      }
    }
    return null;
  });

  const [currentView, setCurrentView] = useState('overview');
  const [districtFilter, setDistrictFilter] = useState('All');
  const [isDrawerOpen, setIsDrawerOpen] = useState(false);

  // Validate saved JWT session against backend on page load
  useEffect(() => {
    if (!isAuthenticated) return;
    let active = true;
    (async () => {
      try {
        const res = await apiFetch('/api/auth/me');
        if (res.status === 401 && active) {
          clearAuthSession();
          setIsAuthenticated(false);
          setCurrentUserRole(null);
          return;
        }
        if (res.ok && active) {
          const data = await res.json();
          if (data?.user) {
            setCurrentUserRole(data.user);
            sessionStorage.setItem('cicr_user_role', JSON.stringify(data.user));
          }
        }
      } catch (e) {
        // Keep current state on transient network drop
      }
    })();
    return () => {
      active = false;
    };
  }, [isAuthenticated]);

  const handleLogin = (token, user) => {
    setAuthSession(token, user);
    setCurrentUserRole(user);
    setIsAuthenticated(true);
    setDistrictFilter(user?.district || 'All');
  };

  const handleLogout = () => {
    clearAuthSession();
    setIsAuthenticated(false);
    setCurrentUserRole(null);
    setCurrentView('overview');
  };

  const handleSelectDistrictFromOverview = (districtName) => {
    setDistrictFilter(districtName);
    setCurrentView('traps');
  };

  if (!isAuthenticated || !currentUserRole) {
    return <LoginPage onLogin={handleLogin} />;
  }

  return (
    <div className="min-h-screen bg-[#f3f5f0] flex flex-col antialiased font-sans text-[#1c2826] relative">
      <Sidebar
        currentView={currentView}
        setCurrentView={setCurrentView}
        isOpen={isDrawerOpen}
        onClose={() => setIsDrawerOpen(false)}
        currentUserRole={currentUserRole}
        onLogout={handleLogout}
      />

      <main className="flex-1 w-full max-w-[1640px] mx-auto px-6 sm:px-8 lg:px-12 py-5 transition-all duration-300">
        <Header
          currentView={currentView}
          onOpenDrawer={() => setIsDrawerOpen(true)}
          currentUserRole={currentUserRole}
          onLogout={handleLogout}
        />

        {currentView === 'overview' && (
          <OverviewView
            currentUserRole={currentUserRole}
            onSelectDistrict={handleSelectDistrictFromOverview}
          />
        )}

        {currentView === 'traps' && (
          <TrapView
            initialDistrictFilter={districtFilter}
            currentUserRole={currentUserRole}
          />
        )}

        {currentView === 'reports' && (
          <ReportsView currentUserRole={currentUserRole} />
        )}
      </main>
    </div>
  );
}
