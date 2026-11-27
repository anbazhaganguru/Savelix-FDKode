import React from 'react';
import { Link } from 'react-router-dom';
import { FileQuestion, ArrowLeft } from 'lucide-react';
import { Button } from '../components/ui/Button.js';

export const NotFoundPage: React.FC = () => {
  return (
    <div className="min-h-screen bg-[#F8F6FA] flex flex-col items-center justify-center p-6 text-center antialiased">
      <div className="max-w-md w-full bg-white p-8 sm:p-10 rounded-3xl border border-slate-200/90 shadow-xl">
        <div className="w-16 h-16 rounded-2xl bg-gradient-to-br from-savelix-lavender to-savelix-purple/30 text-savelix-plum flex items-center justify-center mx-auto mb-5 shadow-xs ring-2 ring-savelix-lavender">
          <FileQuestion className="w-8 h-8 text-savelix-purple" />
        </div>
        <h1 className="text-2xl sm:text-3xl font-extrabold text-slate-900 mb-2 tracking-tight">
          Page Not Found
        </h1>
        <p className="text-xs sm:text-sm text-slate-600 mb-6 leading-relaxed font-medium">
          The requested CRM route does not exist or has been relocated within the administrative hierarchy.
        </p>
        <Link to="/crm/dashboard">
          <Button variant="primary" size="md" leftIcon={<ArrowLeft className="w-4 h-4" />} className="font-bold shadow-xs">
            Return to Overview
          </Button>
        </Link>
      </div>
    </div>
  );
};

export default NotFoundPage;
