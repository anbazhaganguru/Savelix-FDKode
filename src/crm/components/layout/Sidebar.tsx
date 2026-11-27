import React from 'react';
import { NavLink } from 'react-router-dom';
import { LayoutDashboard, Users, BarChart3, Settings, ShieldCheck, X } from 'lucide-react';
import { useAuth } from '../../context/AuthContext.js';
import { RoleBadge } from '../ui/Badge.js';

interface SidebarProps {
  isOpen: boolean;
  onClose: () => void;
}

export const Sidebar: React.FC<SidebarProps> = ({ isOpen, onClose }) => {
  const { user } = useAuth();

  const navItems = [
    { name: 'Overview', to: '/crm/dashboard', icon: LayoutDashboard, badge: 'Live' },
    { name: 'Leads Queue', to: '/crm/leads', icon: Users, badge: null },
    { name: 'Analytics Hub', to: '/crm/analytics', icon: BarChart3, badge: null },
    { name: 'Admin Settings', to: '/crm/settings', icon: Settings, badge: null }
  ];

  const sidebarContent = (
    <div className="flex flex-col h-full bg-white/80 backdrop-blur-xl border-r border-slate-200/70 shadow-[2px_0_20px_rgba(48,43,80,0.02)]">
      {/* Brand Header */}
      <div className="flex items-center justify-between px-6 py-5 border-b border-slate-100/90">
        <div className="flex items-center space-x-3">
          <div className="w-10 h-10 rounded-xl bg-gradient-to-br from-savelix-plum to-savelix-purple-hover flex items-center justify-center text-white font-extrabold text-xl shadow-[0_2px_8px_rgba(48,43,80,0.25)] ring-2 ring-savelix-lavender">
            S
          </div>
          <div>
            <div className="flex items-center gap-1.5">
              <h1 className="text-base font-extrabold text-savelix-plum tracking-tight">SAVELIX</h1>
              <span className="text-[10px] font-bold text-savelix-purple bg-savelix-lavender/60 px-1.5 py-0.2 rounded">v2.0</span>
            </div>
            <p className="text-[11px] text-savelix-slate font-medium">Clinical Operations CRM</p>
          </div>
        </div>
        <button
          onClick={onClose}
          className="lg:hidden p-1.5 text-slate-400 hover:text-slate-700 rounded-lg hover:bg-slate-100 transition-colors touch-target"
          aria-label="Close sidebar"
        >
          <X className="w-5 h-5" />
        </button>
      </div>

      {/* Security Status Strip */}
      <div className="px-5 py-2.5 bg-savelix-lilac/70 border-b border-savelix-border/50 flex items-center gap-2">
        <ShieldCheck className="w-3.5 h-3.5 text-savelix-purple flex-shrink-0" />
        <span className="text-[11px] font-semibold text-savelix-plum truncate">
          Encrypted Admin Session
        </span>
      </div>

      {/* Nav Links */}
      <nav className="flex-1 px-3.5 py-4 space-y-1 overflow-y-auto">
        <div className="px-3 pb-2 text-[10px] font-bold text-slate-400 uppercase tracking-wider">
          Main Console
        </div>
        {navItems.map((item) => {
          const Icon = item.icon;
          return (
            <NavLink
              key={item.to}
              to={item.to}
              onClick={onClose}
              end={item.to === '/crm/dashboard'}
              className={({ isActive }) =>
                `group flex items-center justify-between px-3.5 py-2.5 rounded-xl text-xs sm:text-sm font-semibold transition-all duration-150 touch-target ${
                  isActive
                    ? 'bg-gradient-to-r from-savelix-lavender/90 to-savelix-lavender/40 text-savelix-plum font-bold shadow-2xs border-l-3 border-savelix-purple'
                    : 'text-slate-600 hover:bg-slate-50 hover:text-slate-900'
                }`
              }
            >
              {({ isActive }) => (
                <>
                  <div className="flex items-center gap-3">
                    <Icon
                      className={`w-4 h-4 sm:w-5 sm:h-5 flex-shrink-0 transition-colors ${
                        isActive ? 'text-savelix-purple' : 'text-slate-400 group-hover:text-slate-600'
                      }`}
                    />
                    <span>{item.name}</span>
                  </div>
                  {item.badge && (
                    <span className="text-[10px] font-bold px-2 py-0.5 rounded-full bg-emerald-100 text-emerald-800">
                      {item.badge}
                    </span>
                  )}
                </>
              )}
            </NavLink>
          );
        })}

      </nav>

      {/* User Profile in Footer */}
      {user && (
        <div className="p-4 border-t border-slate-100 bg-gradient-to-b from-white to-slate-50/80">
          <div className="flex items-center gap-3">
            <div className="w-9 h-9 rounded-xl bg-gradient-to-br from-savelix-lavender to-savelix-purple/30 text-savelix-plum flex items-center justify-center font-bold text-sm shadow-2xs ring-1 ring-savelix-purple/20">
              {user.full_name?.charAt(0) || 'U'}
            </div>
            <div className="flex-1 min-w-0">
              <p className="text-xs font-bold text-slate-900 truncate">{user.full_name}</p>
              <div className="mt-0.5 flex items-center gap-1.5">
                <RoleBadge role={user.role} />
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );

  return (
    <>
      {/* Desktop Persistent Sidebar */}
      <aside className="hidden lg:block w-64 h-screen sticky top-0 flex-shrink-0 z-20">
        {sidebarContent}
      </aside>

      {/* Mobile Drawer Overlay */}
      {isOpen && (
        <div className="fixed inset-0 z-40 lg:hidden">
          <div
            className="fixed inset-0 bg-slate-900/50 backdrop-blur-xs transition-opacity"
            onClick={onClose}
            aria-hidden="true"
          />
          <div className="fixed inset-y-0 left-0 w-72 max-w-[85vw] z-50 bg-white shadow-2xl animate-in slide-in-from-left duration-200">
            {sidebarContent}
          </div>
        </div>
      )}
    </>
  );
};
