import React, { useState } from 'react';
import { Search, Filter, RefreshCw, Users, AlertCircle, Sparkles } from 'lucide-react';
import { Card } from '../../components/ui/Card.js';
import { Button } from '../../components/ui/Button.js';
import { Input } from '../../components/ui/Input.js';

export const LeadsShellPage: React.FC = () => {
  const [searchTerm, setSearchTerm] = useState('');
  const [selectedStatus, setSelectedStatus] = useState<string>('all');
  const [isRefreshing, setIsRefreshing] = useState(false);

  const tabs = [
    { id: 'all', label: 'All Leads' },
    { id: 'new', label: 'New Ingestion' },
    { id: 'contacted', label: 'Contacted' },
    { id: 'follow_up', label: 'Follow Up' },
    { id: 'converted', label: 'Converted' },
    { id: 'archived', label: 'Archived / Not Interested' }
  ];

  const handleRefresh = () => {
    setIsRefreshing(true);
    setTimeout(() => setIsRefreshing(false), 600);
  };

  return (
    <div className="space-y-6">
      {/* Header Controls */}
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4">
        <div>
          <h2 className="text-xl font-bold text-slate-900">Leads Management Queue</h2>
          <p className="text-xs text-slate-500 mt-1">
            Canonical patient enquiries ingested from SAVELIX public portal and inbound channels.
          </p>
        </div>
        <div className="flex items-center gap-2.5">
          <Button
            variant="outline"
            size="sm"
            onClick={handleRefresh}
            isLoading={isRefreshing}
            leftIcon={<RefreshCw className="w-4 h-4" />}
          >
            Refresh Queue
          </Button>
        </div>
      </div>

      {/* Filter and Search Bar */}
      <Card className="p-4">
        <div className="flex flex-col md:flex-row gap-3 items-center justify-between">
          <div className="w-full md:max-w-md">
            <Input
              type="search"
              placeholder="Search by patient name, reference code (SVX-...), or email..."
              value={searchTerm}
              onChange={(e) => setSearchTerm(e.target.value)}
              leftIcon={<Search className="w-4 h-4 text-slate-400" />}
              className="py-2"
            />
          </div>
          <div className="flex items-center gap-2 w-full md:w-auto">
            <Button
              variant="outline"
              size="sm"
              leftIcon={<Filter className="w-4 h-4 text-slate-500" />}
              className="w-full md:w-auto text-xs"
            >
              Filter Options
            </Button>
          </div>
        </div>

        {/* Status Tabs */}
        <div className="mt-4 flex items-center gap-1.5 overflow-x-auto pb-1 border-t border-slate-100 pt-3">
          {tabs.map((tab) => (
            <button
              key={tab.id}
              onClick={() => setSelectedStatus(tab.id)}
              className={`px-3 py-1.5 text-xs font-medium rounded-lg whitespace-nowrap transition-colors touch-target min-h-[38px] ${
                selectedStatus === tab.id
                  ? 'bg-savelix-plum text-white font-semibold shadow-xs'
                  : 'text-slate-600 hover:bg-slate-100'
              }`}
            >
              {tab.label}
            </button>
          ))}
        </div>
      </Card>

      {/* Shell Notice Banner */}
      <div className="bg-savelix-lilac border border-savelix-lavender rounded-xl p-4 flex items-start gap-3">
        <Sparkles className="w-5 h-5 text-savelix-purple flex-shrink-0 mt-0.5" />
        <div className="text-xs text-savelix-plum leading-relaxed">
          <p className="font-semibold text-slate-900">Phase 4 CRM Foundation Queue Shell Active</p>
          <p className="mt-0.5 text-slate-600">
            This view establishes the responsive layout, filters, search controls, and accessibility baseline for coordinator triage. Integration with the authoritative backend lead endpoints (<code className="bg-white/80 px-1 py-0.5 rounded font-mono">GET /api/v1/crm/leads</code>) is scheduled for the full Phase 4 data implementation.
          </p>
        </div>
      </div>

      {/* Empty State / Table Container Shell */}
      <Card className="min-h-[360px] flex flex-col items-center justify-center text-center p-8">
        <div className="w-14 h-14 rounded-2xl bg-savelix-lavender text-savelix-plum flex items-center justify-center mb-4">
          <Users className="w-7 h-7" />
        </div>
        <h3 className="text-base font-bold text-slate-900">Ready for Live Lead Records</h3>
        <p className="mt-1 text-sm text-slate-500 max-w-md">
          No records currently filtered in this view. Inbound submissions from the public website modal will appear here in canonical real time.
        </p>
        <div className="mt-6 flex items-center gap-2 text-xs text-slate-400">
          <AlertCircle className="w-4 h-4 text-savelix-purple" />
          <span>Patient phone numbers masked per privacy-by-design policy</span>
        </div>
      </Card>
    </div>
  );
};

