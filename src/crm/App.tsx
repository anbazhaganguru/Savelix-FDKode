import React from 'react';
import { Routes, Route, Navigate } from 'react-router-dom';
import { AuthProvider } from './context/AuthContext.js';
import { ProtectedRoute } from './components/layout/ProtectedRoute.js';
import { AppShell } from './components/layout/AppShell.js';
import { LoginPage } from './pages/auth/LoginPage.js';
import { ForgotPasswordPage } from './pages/auth/ForgotPasswordPage.js';
import { OverviewPage } from './pages/dashboard/OverviewPage.js';
import { LeadsPage } from './pages/leads/LeadsPage.js';
import { MonitoringShellPage } from './pages/monitoring/MonitoringShellPage.js';
import { AnalyticsShellPage } from './pages/analytics/AnalyticsShellPage.js';
import { WebsiteAnalyticsPage } from './pages/analytics/WebsiteAnalyticsPage.js';
import { YouTubeAnalyticsPage } from './pages/analytics/YouTubeAnalyticsPage.js';
import { InstagramAnalyticsPage } from './pages/analytics/InstagramAnalyticsPage.js';
import { SettingsPage } from './pages/settings/SettingsPage.js';
import { NotFoundPage } from './pages/NotFoundPage.js';

export const CrmApp: React.FC = () => {
  return (
    <AuthProvider>
      <Routes>
        {/* Entry redirect: /crm -> /crm/dashboard */}
        <Route index element={<Navigate to="/crm/dashboard" replace />} />

        {/* Public Auth Routes */}
        <Route path="login" element={<LoginPage />} />
        <Route path="forgot-password" element={<ForgotPasswordPage />} />

        {/* Protected CRM Application Shell */}
        <Route element={<ProtectedRoute />}>
          <Route element={<AppShell />}>
            <Route path="dashboard" element={<OverviewPage />} />
            <Route path="leads" element={<LeadsPage />} />
            <Route path="monitoring" element={<MonitoringShellPage />} />
            <Route path="analytics" element={<AnalyticsShellPage />} />
            <Route path="analytics/website" element={<WebsiteAnalyticsPage />} />
            <Route path="analytics/youtube" element={<YouTubeAnalyticsPage />} />
            <Route path="analytics/instagram" element={<InstagramAnalyticsPage />} />
            <Route path="settings" element={<SettingsPage />} />
          </Route>
        </Route>

        {/* Fallback Route */}
        <Route path="404" element={<NotFoundPage />} />
        <Route path="*" element={<Navigate to="/crm/404" replace />} />
      </Routes>
    </AuthProvider>
  );
};

export default CrmApp;

