import React, { useState, useEffect, useCallback, useRef } from 'react';
import { useSearchParams } from 'react-router-dom';
import gsap from 'gsap';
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
import { EmptyState } from '../../components/ui/EmptyState.js';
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
      setCurrentPage(1);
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

  const pageRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!pageRef.current) return;
    const prefersReducedMotion =
      typeof window !== 'undefined' &&
      window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    if (prefersReducedMotion) return;

    const ctx = gsap.context(() => {
      gsap.fromTo(
        '.gsap-lead-header',
        { opacity: 0, y: 12 },
        { opacity: 1, y: 0, duration: 0.5, ease: 'power2.out' }
      );
      gsap.fromTo(
        '.gsap-lead-filter',
        { opacity: 0, y: 14 },
        { opacity: 1, y: 0, duration: 0.5, ease: 'power2.out', delay: 0.08 }
      );
      gsap.fromTo(
        '.gsap-lead-content',
        { opacity: 0, y: 16 },
        { opacity: 1, y: 0, duration: 0.55, ease: 'power2.out', delay: 0.15 }
      );
    }, pageRef);

    return () => ctx.revert();
  }, []);

  const statusTabs = [
    { id: 'all', label: 'All Inquiries' },
    { id: 'new', label: 'New Enquiries' },
    { id: 'contacted', label: 'Contacted' },
    { id: 'follow_up', label: 'Follow-ups Due' },
    { id: 'converted', label: 'Confirmed Appointments' },
    { id: 'unreachable', label: 'Unreachable' },
    { id: 'not_interested', label: 'Not Interested' },
    { id: 'rejected', label: 'Unqualified' },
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
  const hasActiveFilters = debouncedSearch || selectedStatus !== 'all' || selectedService !== 'all' || selectedSource !== 'all';

  return (
    <div ref={pageRef} className="space-y-6">
      {/* Top Header */}
      <div className="gsap-lead-header flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4">
        <div>
          <div className="flex items-center gap-2">
            <h1 className="text-xl sm:text-2xl font-extrabold text-slate-900 tracking-tight">
              Patient Enquiries & Triage Queue
            </h1>
            <span className="text-xs font-semibold px-2.5 py-0.5 rounded-full bg-savelix-lavender/70 text-savelix-plum border border-savelix-purple/20">
              {total} Total
            </span>
          </div>
          <p className="text-xs sm:text-sm text-slate-500 mt-1 font-medium">
            Inbound clinical consultation requests, triage history, and patient status workflows.
          </p>
        </div>

        <div className="flex items-center gap-2.5">
          <Button
            variant="outline"
            size="sm"
            onClick={loadLeads}
            isLoading={isLoading}
            leftIcon={<RefreshCw className={`w-3.5 h-3.5 ${isLoading ? 'animate-spin' : ''}`} />}
            className="text-xs font-semibold rounded-xl"
          >
            Refresh Queue
          </Button>
        </div>
      </div>

      {/* Filter & Search Bar */}
      <Card variant="elevated" className="gsap-lead-filter p-4 sm:p-5 space-y-4 border-slate-200/80 bg-white/85 backdrop-blur-md">
        <div className="flex flex-col md:flex-row gap-3 items-center justify-between">
          {/* Search Box */}
          <div className="w-full md:max-w-md relative">
            <div className="relative rounded-xl shadow-2xs">
              <div className="pointer-events-none absolute inset-y-0 left-0 flex items-center pl-3.5 text-slate-400">
                <Search className="w-4 h-4" />
              </div>
              <input
                type="search"
                placeholder="Search patient name, phone, or reference (SVX-...)..."
                value={searchTerm}
                onChange={(e) => setSearchTerm(e.target.value)}
                className="block w-full rounded-xl border border-slate-300 text-xs sm:text-sm transition-all min-h-[42px] pl-10 pr-9 focus:border-savelix-purple focus:ring-2 focus:ring-savelix-purple/20"
              />
              {searchTerm && (
                <button
                  type="button"
                  onClick={() => setSearchTerm('')}
                  className="absolute inset-y-0 right-0 flex items-center pr-3 text-slate-400 hover:text-slate-600"
                  aria-label="Clear search"
                >
                  <X className="w-4 h-4" />
                </button>
              )}
            </div>
          </div>

          {/* Secondary Dropdown Filters */}
          <div className="flex flex-wrap items-center gap-2.5 w-full md:w-auto">
            {/* Service Filter */}
            <div className="flex items-center gap-1.5 text-xs text-slate-600 bg-slate-50 px-2.5 py-1 rounded-xl border border-slate-200/80">
              <SlidersHorizontal className="w-3.5 h-3.5 text-slate-400" />
              <select
                value={selectedService}
                onChange={(e) => {
                  setSelectedService(e.target.value);
                  setCurrentPage(1);
                }}
                className="text-xs bg-transparent border-0 text-slate-700 font-medium focus:ring-0 cursor-pointer pr-4"
              >
                {serviceOptions.map((opt) => (
                  <option key={opt.value} value={opt.value}>
                    {opt.label}
                  </option>
                ))}
              </select>
            </div>

            {/* Source Filter */}
            <div className="flex items-center gap-1.5 text-xs text-slate-600 bg-slate-50 px-2.5 py-1 rounded-xl border border-slate-200/80">
              <Filter className="w-3.5 h-3.5 text-slate-400" />
              <select
                value={selectedSource}
                onChange={(e) => {
                  setSelectedSource(e.target.value);
                  setCurrentPage(1);
                }}
                className="text-xs bg-transparent border-0 text-slate-700 font-medium focus:ring-0 cursor-pointer pr-4"
              >
                {sourceOptions.map((opt) => (
                  <option key={opt.value} value={opt.value}>
                    {opt.label}
                  </option>
                ))}
              </select>
            </div>

            {hasActiveFilters && (
              <Button
                variant="ghost"
                size="sm"
                onClick={clearAllFilters}
                className="text-xs text-rose-600 hover:bg-rose-50"
              >
                Reset
              </Button>
            )}
          </div>
        </div>

        {/* Status Filter Tabs (Horizontal Scrollable on Mobile) */}
        <div className="flex items-center gap-1.5 overflow-x-auto pb-1 border-t border-slate-100 pt-3.5 scrollbar-thin">
          {statusTabs.map((tab) => {
            const isActive = selectedStatus === tab.id;
            return (
              <button
                key={tab.id}
                onClick={() => handleStatusTabChange(tab.id)}
                className={`px-3 py-1.5 text-xs font-semibold rounded-xl whitespace-nowrap transition-all duration-150 touch-target min-h-[36px] ${
                  isActive
                    ? 'bg-gradient-to-r from-savelix-plum to-savelix-plum-hover text-white shadow-xs font-bold'
                    : 'text-slate-600 hover:bg-slate-100/80 hover:text-slate-900'
                }`}
              >
                {tab.label}
              </button>
            );
          })}
        </div>
      </Card>

      {/* Error Alert */}
      {error && (
        <div className="p-4 rounded-2xl bg-rose-50 border border-rose-200 text-xs sm:text-sm text-rose-800 flex items-center justify-between shadow-xs">
          <div className="flex items-center gap-2.5">
            <AlertCircle className="w-5 h-5 text-rose-600 flex-shrink-0" />
            <span className="font-medium leading-relaxed">{error}</span>
          </div>
          <Button variant="outline" size="sm" onClick={loadLeads} className="text-xs font-semibold">
            Retry
          </Button>
        </div>
      )}

      {/* Main Container: Mobile Cards (<md) + Desktop Table (>=md) */}
      <Card variant="elevated" className="gsap-lead-content p-0 overflow-hidden border-slate-200/80 bg-white/85 backdrop-blur-md">
        {/* Loading Shimmer State */}
        {isLoading && leads.length === 0 && (
          <div className="p-8 space-y-4">
            {[...Array(4)].map((_, i) => (
              <div key={i} className="animate-pulse flex items-center justify-between p-4 bg-slate-50/70 rounded-xl">
                <div className="space-y-2">
                  <div className="h-4 bg-slate-200 rounded w-24" />
                  <div className="h-4 bg-slate-200 rounded w-40" />
                </div>
                <div className="h-7 bg-slate-200 rounded-full w-24" />
              </div>
            ))}
          </div>
        )}

        {/* Empty State when leads.length === 0 */}
        {!isLoading && leads.length === 0 && (
          <div className="p-6 sm:p-10">
            {hasActiveFilters ? (
              <EmptyState
                icon={Search}
                title="No Matching Patient Enquiries"
                description="No consultation records match the currently selected search, service, or source criteria. Clear or adjust your filters to view enquiries."
                badge="Filter Active"
                actionText="Clear All Filters"
                onAction={clearAllFilters}
              />
            ) : (
              <EmptyState
                icon={Users}
                title="Queue Ready for Inbound Consultations"
                description="The clinical queue is currently clear and verified. New consultation bookings submitted via the clinic website will automatically populate here in real time."
                badge="Clean Inbound State"
                actionText="Refresh Queue"
                onAction={loadLeads}
              />
            )}
          </div>
        )}

        {/* Desktop Table View (>=md) */}
        {!isLoading && leads.length > 0 && (
          <>
            <div className="hidden md:block overflow-x-auto">
              <table className="w-full text-left text-xs text-slate-700">
                <thead className="bg-slate-50/90 text-[11px] font-bold text-slate-500 uppercase tracking-wider border-b border-slate-200">
                  <tr>
                    <th className="py-3.5 px-4 font-bold">Reference</th>
                    <th className="py-3.5 px-4 font-bold">Patient Name</th>
                    <th className="py-3.5 px-4 font-bold">Phone / Contact</th>
                    <th className="py-3.5 px-4 font-bold">Requested Service</th>
                    <th className="py-3.5 px-4 font-bold">Source</th>
                    <th className="py-3.5 px-4 font-bold">Status</th>
                    <th className="py-3.5 px-4 font-bold">Ingested Date</th>
                    <th className="py-3.5 px-4 text-right font-bold">Actions</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {leads.map((lead) => (
                    <tr
                      key={lead.id}
                      onClick={() => handleOpenLead(lead.id)}
                      className="hover:bg-savelix-lilac/50 cursor-pointer transition-colors group"
                    >
                      {/* Reference */}
                      <td className="py-3.5 px-4">
                        <span className="font-mono font-bold text-savelix-plum group-hover:text-savelix-purple transition-colors">
                          {lead.reference_code}
                        </span>
                      </td>

                      {/* Patient Name */}
                      <td className="py-3.5 px-4 font-bold text-slate-900">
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
                        <div className="font-medium">{formatService(lead.service_requested)}</div>
                        {lead.custom_service_description && (
                          <div className="text-[11px] text-slate-400 font-normal truncate max-w-[180px]">
                            Custom: {lead.custom_service_description}
                          </div>
                        )}
                      </td>

                      {/* Source */}
                      <td className="py-3.5 px-4 text-slate-500 font-medium">
                        {formatSource(lead.source)}
                      </td>

                      {/* Status */}
                      <td className="py-3.5 px-4">
                        <LeadStatusBadge status={lead.canonical_status} />
                      </td>

                      {/* Date */}
                      <td className="py-3.5 px-4 text-slate-500 whitespace-nowrap font-medium">
                        {formatDate(lead.created_at)}
                      </td>

                      {/* Actions */}
                      <td className="py-3.5 px-4 text-right" onClick={(e) => e.stopPropagation()}>
                        <Button
                          variant="ghost"
                          size="sm"
                          onClick={() => handleOpenLead(lead.id)}
                          leftIcon={<Eye className="w-3.5 h-3.5" />}
                          className="text-xs py-1 px-3 min-h-[32px] text-slate-600 hover:text-savelix-plum hover:bg-savelix-lavender/60 font-semibold"
                        >
                          Triage
                        </Button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>

            {/* Mobile App-like Card List (<md) */}
            <div className="md:hidden divide-y divide-slate-100">
              {leads.map((lead) => (
                <div
                  key={lead.id}
                  onClick={() => handleOpenLead(lead.id)}
                  className="p-4 hover:bg-savelix-lilac/40 transition-colors space-y-3 touch-target"
                >
                  <div className="flex items-center justify-between">
                    <span className="font-mono text-xs font-bold text-savelix-plum">
                      {lead.reference_code}
                    </span>
                    <LeadStatusBadge status={lead.canonical_status} size="xs" />
                  </div>

                  <div>
                    <h4 className="text-sm font-bold text-slate-900">{lead.full_name}</h4>
                    <p className="text-xs text-slate-500 mt-0.5">
                      {formatService(lead.service_requested)} • {formatSource(lead.source)}
                    </p>
                  </div>

                  <div className="flex items-center justify-between text-xs text-slate-500 pt-1">
                    <div className="flex items-center gap-1.5 font-mono">
                      <Phone className="w-3.5 h-3.5 text-slate-400" />
                      <span>{lead.phone}</span>
                    </div>
                    <span>{formatDate(lead.created_at)}</span>
                  </div>

                  <div className="pt-2" onClick={(e) => e.stopPropagation()}>
                    <Button
                      variant="subtle"
                      size="sm"
                      onClick={() => handleOpenLead(lead.id)}
                      className="w-full text-xs font-bold"
                      leftIcon={<Eye className="w-3.5 h-3.5" />}
                    >
                      Open Lead Triage
                    </Button>
                  </div>
                </div>
              ))}
            </div>
          </>
        )}

        {/* Pagination Bar */}
        {total > 0 && (
          <div className="px-4 py-3.5 bg-slate-50/80 border-t border-slate-200/90 flex flex-col sm:flex-row items-center justify-between gap-3 text-xs text-slate-600">
            <div>
              Showing <span className="font-bold text-slate-900 font-mono">{startIndex}</span> to{' '}
              <span className="font-bold text-slate-900 font-mono">{endIndex}</span> of{' '}
              <span className="font-bold text-slate-900 font-mono">{total}</span> leads
            </div>

            <div className="flex items-center gap-2">
              <Button
                variant="outline"
                size="sm"
                onClick={() => setCurrentPage((p) => Math.max(1, p - 1))}
                disabled={currentPage <= 1 || isLoading}
                leftIcon={<ChevronLeft className="w-4 h-4" />}
                className="text-xs py-1 px-3 min-h-[34px] font-semibold"
              >
                Previous
              </Button>

              <span className="font-semibold text-slate-800 px-2 font-mono">
                {currentPage} / {totalPages}
              </span>

              <Button
                variant="outline"
                size="sm"
                onClick={() => setCurrentPage((p) => Math.min(totalPages, p + 1))}
                disabled={currentPage >= totalPages || isLoading}
                rightIcon={<ChevronRight className="w-4 h-4" />}
                className="text-xs py-1 px-3 min-h-[34px] font-semibold"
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
