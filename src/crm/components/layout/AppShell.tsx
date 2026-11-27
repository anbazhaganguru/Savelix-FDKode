import React, { useState } from 'react';
import { Outlet, NavLink } from 'react-router-dom';
import { LayoutDashboard, Users, BarChart3, Settings } from 'lucide-react';
import { Sidebar } from './Sidebar.js';
import { Header } from './Header.js';

export const AppShell: React.FC = () => {
  const [isSidebarOpen, setIsSidebarOpen] = useState(false);

  const mobileNavItems = [
    { name: 'Overview', to: '/crm/dashboard', icon: LayoutDashboard },
    { name: 'Leads', to: '/crm/leads', icon: Users },
    { name: 'Analytics', to: '/crm/analytics', icon: BarChart3 },
    { name: 'Settings', to: '/crm/settings', icon: Settings }
  ];

  return (
    <div className="min-h-screen bg-[#F8F6FA] flex flex-col antialiased selection:bg-savelix-purple/20 selection:text-savelix-plum">
      <div className="flex-1 flex min-h-0 relative">
        {/* Sidebar Navigation */}
        <Sidebar isOpen={isSidebarOpen} onClose={() => setIsSidebarOpen(false)} />

        {/* Main Content Area */}
        <div className="flex-1 flex flex-col min-w-0 overflow-x-hidden">
          <Header onMenuClick={() => setIsSidebarOpen(true)} />
          <main className="flex-1 p-3.5 sm:p-6 lg:p-8 max-w-7xl w-full mx-auto pb-24 lg:pb-8">
            <Outlet />
          </main>
        </div>
      </div>

      {/* Mobile App-like Bottom Navigation Bar */}
      <nav
        aria-label="Mobile Bottom Navigation"
        className="lg:hidden fixed bottom-0 left-0 right-0 z-40 bg-white/85 backdrop-blur-xl border-t border-slate-200/70 px-2 py-1.5 flex items-center justify-around shadow-[0_-4px_24px_rgba(48,43,80,0.06)]"
      >
        {mobileNavItems.map((item) => {
          const Icon = item.icon;
          return (
            <NavLink
              key={item.to}
              to={item.to}
              end={item.to === '/crm/dashboard'}
              className={({ isActive }) =>
                `flex flex-col items-center justify-center py-1 px-3 rounded-xl text-[10px] font-semibold transition-all touch-target ${
                  isActive
                    ? 'text-savelix-plum bg-savelix-lavender/70 font-bold'
                    : 'text-slate-500 hover:text-slate-800'
                }`
              }
            >
              {({ isActive }) => (
                <>
                  <Icon
                    className={`w-5 h-5 mb-0.5 transition-colors ${
                      isActive ? 'text-savelix-purple' : 'text-slate-400'
                    }`}
                  />
                  <span>{item.name}</span>
                </>
              )}
            </NavLink>
          );
        })}
      </nav>
    </div>
  );
};
