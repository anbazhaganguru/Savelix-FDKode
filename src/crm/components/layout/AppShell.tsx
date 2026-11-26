import React, { useState } from 'react';
import { Outlet } from 'react-router-dom';
import { AlertTriangle } from 'lucide-react';
import { Sidebar } from './Sidebar.js';
import { Header } from './Header.js';

export const AppShell: React.FC = () => {
  const [isSidebarOpen, setIsSidebarOpen] = useState(false);
  const isPreview = typeof import.meta !== 'undefined' && import.meta.env?.VITE_PREVIEW_MODE === 'true';

  return (
    <div className="min-h-screen bg-slate-50 flex flex-col">
      {isPreview && (
        <aside aria-label="Preview Notice" className="bg-amber-500 text-slate-900 px-4 py-2 text-xs sm:text-sm font-medium flex items-center justify-center gap-2 shadow-xs z-50">
          <AlertTriangle className="w-4 h-4 flex-shrink-0" />
          <span>
            <strong>GitHub Pages Static Preview Mode</strong>: Live PostgreSQL backend and staff authentication are not connected. Displaying static UI demonstration.
          </span>
        </aside>
      )}
      <div className="flex-1 flex min-h-0">
        {/* Sidebar Navigation */}
        <Sidebar isOpen={isSidebarOpen} onClose={() => setIsSidebarOpen(false)} />

        {/* Main Content Area */}
        <div className="flex-1 flex flex-col min-w-0">
          <Header onMenuClick={() => setIsSidebarOpen(true)} />
          <main className="flex-1 p-4 sm:p-6 lg:p-8 max-w-7xl w-full mx-auto">
            <Outlet />
          </main>
        </div>
      </div>
    </div>
  );
};

