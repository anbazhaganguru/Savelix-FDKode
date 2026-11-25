import React, { useState } from 'react';
import { useLocation, useNavigate } from 'react-router-dom';
import { Menu, LogOut, Shield, ChevronRight } from 'lucide-react';
import { useAuth } from '../../context/AuthContext.js';
import { RoleBadge } from '../ui/Badge.js';
import { Button } from '../ui/Button.js';

interface HeaderProps {
  onMenuClick: () => void;
}

export const Header: React.FC<HeaderProps> = ({ onMenuClick }) => {
  const { user, logout } = useAuth();
  const location = useLocation();
  const navigate = useNavigate();
  const [isLoggingOut, setIsLoggingOut] = useState(false);

  const routeTitles: Record<string, { title: string; section: string }> = {
    '/crm': { title: 'Triage Overview', section: 'Dashboard' },
    '/crm/dashboard': { title: 'Triage Overview', section: 'Dashboard' },
    '/crm/leads': { title: 'Lead Management Queue', section: 'CRM' },
    '/crm/monitoring': { title: 'Monitoring Integration & Logs', section: 'Services' },
    '/crm/analytics': { title: 'Multi-Channel Analytics', section: 'Intelligence' },
    '/crm/analytics/website': { title: 'Website Telemetry', section: 'Analytics' },
    '/crm/analytics/youtube': { title: 'YouTube Telemetry', section: 'Analytics' },
    '/crm/analytics/instagram': { title: 'Instagram Telemetry', section: 'Analytics' },
    '/crm/settings': { title: 'Admin & System Settings', section: 'Configuration' }
  };

  const current = routeTitles[location.pathname] || { title: 'Dashboard', section: 'CRM' };

  const handleLogout = async () => {
    setIsLoggingOut(true);
    try {
      await logout();
      navigate('/crm/login');
    } catch {
      setIsLoggingOut(false);
    }
  };

  return (
    <header className="sticky top-0 z-10 bg-white/95 backdrop-blur-xs border-b border-slate-200">
      <div className="flex items-center justify-between px-4 sm:px-6 py-3.5">
        {/* Left: Mobile Toggle & Page Info */}
        <div className="flex items-center gap-3">
          <button
            onClick={onMenuClick}
            className="lg:hidden p-2 text-slate-500 hover:text-slate-700 hover:bg-slate-100 rounded-lg touch-target"
            aria-label="Open sidebar"
          >
            <Menu className="w-5 h-5" />
          </button>

          <div>
            <div className="flex items-center gap-1.5 text-xs text-slate-400 font-medium">
              <span>{current.section}</span>
              <ChevronRight className="w-3 h-3 text-slate-300" />
              <span className="text-slate-600">{current.title}</span>
            </div>
            <h2 className="text-lg font-bold text-slate-900 leading-tight mt-0.5">
              {current.title}
            </h2>
          </div>
        </div>

        {/* Right: Security Pill, User Info & Logout */}
        <div className="flex items-center gap-3 sm:gap-5">
          {/* Active Session Status */}
          <div className="hidden md:flex items-center gap-2 px-3 py-1.5 rounded-full bg-emerald-50 border border-emerald-200 text-xs font-medium text-emerald-800">
            <span className="w-2 h-2 rounded-full bg-emerald-500 animate-pulse" />
            <Shield className="w-3.5 h-3.5 text-emerald-600" />
            <span>Active Session</span>
          </div>

          {/* User Profile */}
          {user && (
            <div className="hidden sm:flex items-center gap-2.5 pl-3 border-l border-slate-200">
              <div className="text-right">
                <p className="text-xs font-semibold text-slate-900">{user.full_name}</p>
                <p className="text-[11px] text-slate-500">{user.email}</p>
              </div>
              <RoleBadge role={user.role} />
            </div>
          )}

          {/* Logout Button */}
          <Button
            variant="ghost"
            size="sm"
            onClick={handleLogout}
            isLoading={isLoggingOut}
            leftIcon={<LogOut className="w-4 h-4 text-slate-500" />}
            title="Secure Logout"
            className="text-slate-600 hover:text-rose-600 hover:bg-rose-50"
          >
            <span className="hidden sm:inline">Logout</span>
          </Button>
        </div>
      </div>
    </header>
  );
};

