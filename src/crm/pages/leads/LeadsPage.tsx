import React, { useState, useEffect, useCallback } from 'react';
import { useSearchParams } from 'react-router-dom';
import {
  Search,
  Filter,
  RefreshCw,
  Users,
  AlertCircle,
  Phone,
  ChevronLeft,
  ChevronRight,
  X,
  Eye,
  SlidersHorizontal
} from 'lucide-react';
import {
  leadService,
  type LeadListItem,
  type LeadDetails
} from '../../services/leadService.js';
import { LeadStatusBadge } from '../../components/ui/Badge.js';
import { Button } from '../../components/ui/Button.js';
import { Card } from '../../components/ui/Card.js';
import { LeadDetailDrawer } from '../../components/leads/LeadDetailDrawer.js';
import { ApiError } from '../../services/apiClient.js';
import type { LeadStatus, LeadSource, ServiceOffering } from '../../types/index.js';

export const LeadsPage: React.FC = () => {
  const [searchParams, setSearchParams] = useSearchParams();
  const urlStatus = searchParams.get('status');

  // Query State
  const [searchTerm, setSearchTerm] = useState('');
  const [debouncedSearch, setDebouncedSearch] = useState('');
  const [selectedStatus, setSelectedStatus] = useState<string>(urlStatus || 'all');
  const [selectedService, setSelectedService] = useState<string>('all');
  const [selectedSource, setSelectedSource] = useState<string>('all');
  const [currentPage, setCurrentPage] = useState<number>(1);
  const pageSize = 15;

  // Synchronize status filter when URL search params change
  useEffect(() => {
    const statusParam = searchParams.get('status');
    if (statusParam && statusParam !== selectedStatus) {
      setSelectedStatus(statusParam);
      setCurrentPage(1);
    } else if (!statusParam && selectedStatus !== 'all') {
      setSelectedStatus('all');
      setCurrentPage(1);
    }
  }, [searchParams, selectedStatus]);

  // Data State
  const [leads, setLeads] = useState<LeadListItem[]>([]);
  const [total, setTotal] = useState<number>(0);
  const [totalPages, setTotalPages] = useState<number>(1);
  const [isLoading, setIsLoading] = useState<boolean>(true);
  const [error, setError] = useState<string | null>(null);

  // Selected Lead Drawer State
  const [selectedLeadId, setSelectedLeadId] = useState<string | null>(null);
  const [isDrawerOpen, setIsDrawerOpen] = useState<boolean>(false);

  // Debounce search input
  useEffect(() => {
    const handler = setTimeout(() => {
      setDebouncedSearch(searchTerm);
      setCurrentPage(1); // Reset to page 1 on new search
    }, 300);
    return () => clearTimeout(handler);
  }, [searchTerm]);

  const loadLeads = useCallback(async () => {
    setIsLoading(true);
    setError(null);
    try {
      const data = await leadService.fetchLeads({
        status: selectedStatus === 'all' ? undefined : (selectedStatus as LeadStatus),
        service: selectedService === 'all' ? undefined : (selectedService as ServiceOffering),
        source: selectedSource === 'all' ? undefined : (selectedSource as LeadSource),
        search: debouncedSearch || undefined,
        page: currentPage,
        limit: pageSize
      });

      setLeads(data.leads);
      setTotal(data.total);
      setTotalPages(data.total_pages);
    } catch (err: unknown) {
      const msg = err instanceof ApiError ? err.message : 'Unable to load leads from central API.';
      setError(msg);
      setLeads([]);
    } finally {
      setIsLoading(false);
    }
  }, [selectedStatus, selectedService, selectedSource, debouncedSearch, currentPage]);

  useEffect(() => {
    loadLeads();
  }, [loadLeads]);

  const handleStatusTabChange = (tabId: string) => {
    setSelectedStatus(tabId);
    setCurrentPage(1);
    setSearchParams((prev) => {
      const next = new URLSearchParams(prev);
      if (tabId === 'all') {
        next.delete('status');
      } else {
        next.set('status', tabId);
      }
      return next;
    });
  };

  const handleOpenLead = (id: string) => {
    setSelectedLeadId(id);
    setIsDrawerOpen(true);
  };

  const handleLeadUpdated = (updated: LeadDetails) => {
    setLeads((prev) =>
      prev.map((item) =>
        item.id === updated.id
          ? {
              ...item,
              canonical_status: updated.canonical_status,
              version: updated.version,
              updated_at: updated.updated_at
            }
          : item
      )
    );
  };

  const clearAllFilters = () => {
    setSearchTerm('');
    setDebouncedSearch('');
    setSelectedStatus('all');
    setSelectedService('all');
    setSelectedSource('all');
    setCurrentPage(1);
    setSearchParams({});
  };

  const formatService = (s: string) => {
    return s
      .split('_')
      .map((w) => w.charAt(0).toUpperCase() + w.slice(1))
      .join(' ');
  };

  const formatSource = (src: string) => {
    return src
      .split('_')
      .map((w) => w.charAt(0).toUpperCase() + w.slice(1))
      .join(' ');
  };

  const formatDate = (iso: string) => {
    try {
      return new Date(iso).toLocaleString('en-IN', {
        month: 'short',
        day: 'numeric',
        year: 'numeric',
        hour: '2-digit',
        minute: '2-digit'
      });
    } catch {
      return iso;
    }
  };

  const statusTabs = [
    { id: 'all', label: 'All Inquiries' },
    { id: 'new', label: 'New Ingestion' },
    { id: 'contacted', label: 'Contacted' },
    { id: 'follow_up', label: 'Follow Up' },
    { id: 'converted', label: 'Converted' },
    { id: 'unreachable', label: 'Unreachable' },
    { id: 'not_interested', label: 'Not Interested' },
    { id: 'rejected', label: 'Rejected' },
    { id: 'completed', label: 'Completed' }
  ];

  const serviceOptions = [
    { value: 'all', label: 'All Services' },
    { value: 'psychiatric_care', label: 'Psychiatric Care' },
    { value: 'psychological_counselling', label: 'Psychological Counselling' },
    { value: 'psychiatric_rehabilitation', label: 'Psychiatric Rehabilitation' },
    { value: 'family_counselling', label: 'Family Counselling' },
    { value: 'substance_use_support', label: 'Substance Use Support' },
    { value: 'child_adolescent_counselling', label: 'Child & Adolescent' },
    { value: 'inpatient_safety_monitoring', label: 'Inpatient Safety' },
    { value: 'general_enquiry', label: 'General Enquiry' }
  ];

  const sourceOptions = [
    { value: 'all', label: 'All Sources' },
    { value: 'modal_appointment', label: 'Website Modal' },
    { value: 'contact_page', label: 'Contact Page' },
    { value: 'internship_enquiry', label: 'Internship Enquiry' },
    { value: 'manual_crm', label: 'Manual CRM' },
    { value: 'phone_inquiry', label: 'Phone Inquiry' },
    { value: 'meta_ads', label: 'Meta Ads' },
    { value: 'google_ads', label: 'Google Ads' }
  ];

  const startIndex = total === 0 ? 0 : (currentPage - 1) * pageSize + 1;
  const endIndex = Math.min(currentPage * pageSize, total);

  return (
    <div className="space-y-6">
      {/* Top Header */}
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4">
        <div>
          <h1 className="text-xl font-bold text-slate-900 tracking-tight">Leads Management Queue</h1>
          <p className="text-xs text-slate-500 mt-0.5">
            Canonical patient intake pipeline with state machine enforcement and append-only audit tracking.
          </p>
        </div>

        <div className="flex items-center gap-3">
          <Button
            variant="outline"
            size="sm"
            onClick={loadLeads}
            isLoading={isLoading}
            leftIcon={<RefreshCw className={`w-4 h-4 ${isLoading ? 'animate-spin' : ''}`} />}
            className="text-xs"
          >
            Refresh Queue
          </Button>
        </div>
      </div>

      {/* Filter & Search Bar */}
      <Card className="p-4 space-y-4">
        <div className="flex flex-col md:flex-row gap-3 items-center justify-between">
          {/* Search Box */}
          <div className="w-full md:max-w-md relative">
            <div className="relative rounded-lg shadow-sm">
              <div className="pointer-events-none absolute inset-y-0 left-0 flex items-center pl-3 text-slate-400">
                <Search className="w-4 h-4" />
              </div>
              <input
                type="search"
                placeholder="Search patient name, phone, or reference (SVX-...)..."
                value={searchTerm}
                onChange={(e) => setSearchTerm(e.target.value)}
                className="block w-full rounded-lg border border-slate-300 text-xs transition-colors min-h-[40px] pl-9 pr-8 focus:border-savelix-purple focus:ring-1 focus:ring-savelix-purple"
              />
              {searchTerm && (
                <button
                  type="button"
                  onClick={() => setSearchTerm('')}
                  className="absolute inset-y-0 right-0 flex items-center pr-2.5 text-slate-400 hover:text-slate-600"
                  aria-label="Clear search"
                >
                  <X className="w-3.5 h-3.5" />
                </button>
              )}
            </div>
          </div>

          {/* Secondary Dropdown Filters */}
          <div className="flex flex-wrap items-center gap-2.5 w-full md:w-auto">
            {/* Service Filter */}
            <div className="flex items-center gap-1.5 text-xs text-slate-500">
              <SlidersHorizontal className="w-3.5 h-3.5 text-slate-400" />
              <select
                value={selectedService}
                onChange={(e) => {
                  setSelectedService(e.target.value);
                  setCurrentPage(1);
                }}
                className="text-xs rounded-lg border border-slate-300 bg-white py-2 px-2.5 text-slate-700 focus:border-savelix-purple focus:ring-1 focus:ring-savelix-purple"
              >
                {serviceOptions.map((opt) => (
                  <option key={opt.value} value={opt.value}>
                    {opt.label}
                  </option>
                ))}
              </select>
            </div>

            {/* Source Filter */}
            <div className="flex items-center gap-1.5 text-xs text-slate-500">
              <Filter className="w-3.5 h-3.5 text-slate-400" />
              <select
                value={selectedSource}
                onChange={(e) => {
                  setSelectedSource(e.target.value);
                  setCurrentPage(1);
                }}
                className="text-xs rounded-lg border border-slate-300 bg-white py-2 px-2.5 text-slate-700 focus:border-savelix-purple focus:ring-1 focus:ring-savelix-purple"
              >
                {sourceOptions.map((opt) => (
                  <option key={opt.value} value={opt.value}>
                    {opt.label}
                  </option>
                ))}
              </select>
            </div>
          </div>
        </div>

        {/* Status Filter Tabs */}
        <div className="flex items-center gap-1.5 overflow-x-auto pb-1 border-t border-slate-100 pt-3">
          {statusTabs.map((tab) => (
            <button
              key={tab.id}
              onClick={() => handleStatusTabChange(tab.id)}
              className={`px-3 py-1.5 text-xs font-medium rounded-lg whitespace-nowrap transition-colors touch-target min-h-[36px] ${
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

      {/* Error Alert */}
      {error && (
        <div className="p-4 rounded-xl bg-rose-50 border border-rose-200 text-xs text-rose-800 flex items-center justify-between">
          <div className="flex items-center gap-2.5">
            <AlertCircle className="w-5 h-5 text-rose-600 flex-shrink-0" />
            <span>{error}</span>
          </div>
          <Button variant="outline" size="sm" onClick={loadLeads} className="text-xs py-1">
            Retry
          </Button>
        </div>
      )}

      {/* Leads Table Container */}
      <Card className="p-0 overflow-hidden">
        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs text-slate-700">
            <thead className="bg-slate-50/80 text-[11px] font-bold text-slate-500 uppercase tracking-wider border-b border-slate-200">
              <tr>
                <th className="py-3 px-4">Reference</th>
                <th className="py-3 px-4">Patient Name</th>
                <th className="py-3 px-4">Phone / Contact</th>
                <th className="py-3 px-4">Requested Service</th>
                <th className="py-3 px-4">Source</th>
                <th className="py-3 px-4">Canonical Status</th>
                <th className="py-3 px-4">Ingested Date</th>
                <th className="py-3 px-4 text-right">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {/* Loading Shimmer State */}
              {isLoading && leads.length === 0 && (
                <>
                  {[...Array(5)].map((_, i) => (
                    <tr key={i} className="animate-pulse">
                      <td className="py-3.5 px-4"><div className="h-4 bg-slate-200 rounded w-20" /></td>
                      <td className="py-3.5 px-4"><div className="h-4 bg-slate-200 rounded w-28" /></td>
                      <td className="py-3.5 px-4"><div className="h-4 bg-slate-200 rounded w-24" /></td>
                      <td className="py-3.5 px-4"><div className="h-4 bg-slate-200 rounded w-32" /></td>
                      <td className="py-3.5 px-4"><div className="h-4 bg-slate-200 rounded w-20" /></td>
                      <td className="py-3.5 px-4"><div className="h-5 bg-slate-200 rounded-full w-20" /></td>
                      <td className="py-3.5 px-4"><div className="h-4 bg-slate-200 rounded w-24" /></td>
                      <td className="py-3.5 px-4 text-right"><div className="h-7 bg-slate-200 rounded w-16 ml-auto" /></td>
                    </tr>
                  ))}
                </>
              )}

              {/* Empty State */}
              {!isLoading && leads.length === 0 && (
                <tr>
                  <td colSpan={8} className="py-16 text-center text-slate-500">
                    <div className="w-12 h-12 rounded-2xl bg-savelix-lavender text-savelix-plum flex items-center justify-center mx-auto mb-3">
                      <Users className="w-6 h-6" />
                    </div>
                    <p className="text-sm font-bold text-slate-900">No leads found</p>
                    <p className="mt-1 text-xs text-slate-500 max-w-sm mx-auto">
                      {debouncedSearch || selectedStatus !== 'all' || selectedService !== 'all' || selectedSource !== 'all'
                        ? 'No inquiries match the current search or filter parameters.'
                        : 'No patient inquiries in this queue yet. Inbound web submissions will appear automatically.'}
                    </p>
                    {(debouncedSearch || selectedStatus !== 'all' || selectedService !== 'all' || selectedSource !== 'all') && (
                      <div className="mt-4">
                        <Button variant="outline" size="sm" onClick={clearAllFilters} className="text-xs">
                          Clear Filters
                        </Button>
                      </div>
                    )}
                  </td>
                </tr>
              )}

              {/* Data Rows */}
              {leads.map((lead) => (
                <tr
                  key={lead.id}
                  onClick={() => handleOpenLead(lead.id)}
                  className="hover:bg-savelix-lilac/40 cursor-pointer transition-colors group"
                >
                  {/* Reference */}
                  <td className="py-3.5 px-4">
                    <span className="font-mono font-semibold text-savelix-plum group-hover:text-savelix-purple">
                      {lead.reference_code}
                    </span>
                  </td>

                  {/* Patient Name */}
                  <td className="py-3.5 px-4 font-semibold text-slate-900">
                    {lead.full_name}
                  </td>

                  {/* Phone */}
                  <td className="py-3.5 px-4 font-mono text-slate-600">
                    <div className="flex items-center gap-1.5">
                      <Phone className="w-3.5 h-3.5 text-slate-400" />
                      <span>{lead.phone}</span>
                    </div>
                  </td>

                  {/* Service */}
                  <td className="py-3.5 px-4 text-slate-700">
                    <div>{formatService(lead.service_requested)}</div>
                    {lead.custom_service_description && (
                      <div className="text-[11px] text-slate-400 font-normal truncate max-w-[180px]">
                        Custom: {lead.custom_service_description}
                      </div>
                    )}
                  </td>

                  {/* Source */}
                  <td className="py-3.5 px-4 text-slate-500">
                    {formatSource(lead.source)}
                  </td>

                  {/* Status */}
                  <td className="py-3.5 px-4">
                    <LeadStatusBadge status={lead.canonical_status} />
                  </td>

                  {/* Date */}
                  <td className="py-3.5 px-4 text-slate-500 whitespace-nowrap">
                    {formatDate(lead.created_at)}
                  </td>

                  {/* Actions */}
                  <td className="py-3.5 px-4 text-right" onClick={(e) => e.stopPropagation()}>
                    <Button
                      variant="ghost"
                      size="sm"
                      onClick={() => handleOpenLead(lead.id)}
                      leftIcon={<Eye className="w-3.5 h-3.5" />}
                      className="text-xs py-1 px-2.5 min-h-[32px] text-slate-600 hover:text-savelix-plum hover:bg-savelix-lavender/50"
                    >
                      Triage
                    </Button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>

        {/* Pagination Bar */}
        {total > 0 && (
          <div className="px-4 py-3 bg-slate-50/70 border-t border-slate-200 flex flex-col sm:flex-row items-center justify-between gap-3 text-xs text-slate-500">
            <div>
              Showing <span className="font-semibold text-slate-800">{startIndex}</span> to{' '}
              <span className="font-semibold text-slate-800">{endIndex}</span> of{' '}
              <span className="font-semibold text-slate-800">{total}</span> leads
            </div>

            <div className="flex items-center gap-2">
              <Button
                variant="outline"
                size="sm"
                onClick={() => setCurrentPage((p) => Math.max(1, p - 1))}
                disabled={currentPage <= 1 || isLoading}
                leftIcon={<ChevronLeft className="w-4 h-4" />}
                className="text-xs py-1 px-2.5 min-h-[34px]"
              >
                Previous
              </Button>

              <span className="font-medium text-slate-700 px-2">
                Page {currentPage} of {totalPages}
              </span>

              <Button
                variant="outline"
                size="sm"
                onClick={() => setCurrentPage((p) => Math.min(totalPages, p + 1))}
                disabled={currentPage >= totalPages || isLoading}
                rightIcon={<ChevronRight className="w-4 h-4" />}
                className="text-xs py-1 px-2.5 min-h-[34px]"
              >
                Next
              </Button>
            </div>
          </div>
        )}
      </Card>

      {/* Interactive Detail Drawer */}
      <LeadDetailDrawer
        leadId={selectedLeadId}
        isOpen={isDrawerOpen}
        onClose={() => {
          setIsDrawerOpen(false);
          setSelectedLeadId(null);
        }}
        onLeadUpdated={handleLeadUpdated}
      />
    </div>
  );
};

export default LeadsPage;
