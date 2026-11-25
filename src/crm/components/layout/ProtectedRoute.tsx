import React from 'react';
import { Navigate, useLocation, Outlet, Link } from 'react-router-dom';
import { useAuth } from '../../context/AuthContext.js';
import { Spinner } from '../ui/Spinner.js';
import type { UserRole } from '../../types/index.js';

interface ProtectedRouteProps {
  children?: React.ReactNode;
  allowedRoles?: UserRole[];
}

export const ProtectedRoute: React.FC<ProtectedRouteProps> = ({ children, allowedRoles }) => {
  const { user, isAuthenticated, isLoading } = useAuth();
  const location = useLocation();

  if (isLoading) {
    return (
      <div className="min-h-screen flex flex-col items-center justify-center bg-slate-50 p-4">
        <div className="w-12 h-12 rounded-xl bg-savelix-plum flex items-center justify-center text-white font-bold text-xl mb-4 shadow-md">
          S
        </div>
        <Spinner size="lg" label="Authenticating session..." />
        <p className="mt-3 text-sm font-medium text-slate-600">Verifying authorized CRM session...</p>
      </div>
    );
  }

  if (!isAuthenticated || !user) {
    return <Navigate to="/crm/login" state={{ from: location }} replace />;
  }

  if (allowedRoles && !allowedRoles.includes(user.role)) {
    return (
      <div className="min-h-screen flex flex-col items-center justify-center bg-slate-50 p-6 text-center">
        <div className="max-w-md w-full bg-white p-8 rounded-xl border border-slate-200 shadow-sm">
          <div className="w-12 h-12 rounded-full bg-rose-100 text-rose-600 flex items-center justify-center mx-auto mb-4 font-bold text-lg">
            !
          </div>
          <h2 className="text-xl font-bold text-slate-900 mb-2">Access Restricted</h2>
          <p className="text-sm text-slate-600 mb-6">
            Your role (<span className="font-semibold">{user.role}</span>) does not have sufficient permissions to view this resource.
          </p>
          <Link
            to="/crm/dashboard"
            className="inline-flex items-center justify-center px-4 py-2 text-sm font-medium rounded-lg bg-savelix-plum text-white hover:bg-savelix-plum-hover transition-colors"
          >
            Return to Overview
          </Link>
        </div>
      </div>
    );
  }

  return children ? <>{children}</> : <Outlet />;
};

