import React, { useState, useEffect, useCallback } from 'react';
import {
  X,
  Phone,
  Mail,
  Clock,
  Shield,
  FileText,
  Activity,
  RefreshCw,
  Copy,
  Check,
  AlertCircle,
  ChevronRight,
  ShieldAlert,
  Sparkles
} from 'lucide-react';
import {
  leadService,
  type LeadDetails,
  type LeadHistoryItem,
  getAllowedTransitions
} from '../../services/leadService.js';
import { LeadStatusBadge } from '../ui/Badge.js';
import { Button } from '../ui/Button.js';
import { Spinner } from '../ui/Spinner.js';
import { LeadStatusConfirmModal } from './LeadStatusConfirmModal.js';
import { ApiError } from '../../services/apiClient.js';
import type { LeadStatus } from '../../types/index.js';

interface LeadDetailDrawerProps {
  leadId: string | null;
  isOpen: boolean;
  onClose: () => void;
  onLeadUpdated?: (updated: LeadDetails) => void;
}

export const LeadDetailDrawer: React.FC<LeadDetailDrawerProps> = ({
  leadId,
  isOpen,
  onClose,
  onLeadUpdated
}) => {
  const [lead, setLead] = useState<LeadDetails | null>(null);
  const [history, setHistory] = useState<LeadHistoryItem[]>([]);
  const [isLoading, setIsLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [copiedPhone, setCopiedPhone] = useState(false);

  // Transition Modal State
  const [pendingTargetStatus, setPendingTargetStatus] = useState<LeadStatus | null>(null);

  const fetchLeadData = useCallback(async (id: string) => {
    setIsLoading(true);
    setError(null);
    try {
      const [leadData, historyData] = await Promise.all([
        leadService.fetchLeadById(id),
        leadService.fetchLeadHistory(id)
      ]);
      setLead(leadData);
      setHistory(historyData);
    } catch (err: unknown) {
      const msg = err instanceof ApiError ? err.message : 'Unable to load lead details.';
      setError(msg);
    } finally {
      setIsLoading(false);
    }
  }, []);

  useEffect(() => {
    if (isOpen && leadId) {
      fetchLeadData(leadId);
    } else {
      setLead(null);
      setHistory([]);
      setError(null);
    }
  }, [isOpen, leadId, fetchLeadData]);

  const handleCopyPhone = () => {
    if (!lead?.phone) return;
    navigator.clipboard.writeText(lead.phone);
    setCopiedPhone(true);
    setTimeout(() => setCopiedPhone(false), 2000);
  };

  const handleStatusTransitionConfirm = async (reason: string) => {
    if (!lead || !pendingTargetStatus) return;

    try {
      const result = await leadService.updateLeadStatus(lead.id, {
        status: pendingTargetStatus,
        version: lead.version,
        reason: reason || undefined
      });

      const updated: LeadDetails = {
        ...lead,
        canonical_status: result.canonical_status,
        version: result.version,
        updated_at: result.updated_at
      };

      setLead(updated);
      onLeadUpdated?.(updated);

      const updatedHistory = await leadService.fetchLeadHistory(lead.id);
      setHistory(updatedHistory);
    } catch (err: unknown) {
      if (err instanceof ApiError && err.status === 409) {
        setError('Concurrency conflict: This lead was modified by another coordinator or monitoring process. Reloading latest record...');
        await fetchLeadData(lead.id);
      }
      throw err;
    }
  };

  if (!isOpen) return null;

  const allowedTransitions = lead ? getAllowedTransitions(lead.canonical_status) : [];
  const isTerminal = allowedTransitions.length === 0;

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
        dateStyle: 'medium',
        timeStyle: 'short'
      });
    } catch {
      return iso;
    }
  };

  return (
    <>
      <div className="fixed inset-0 z-40 overflow-hidden animate-fadeIn">
        {/* Backdrop */}
        <div
          className="fixed inset-0 bg-slate-900/50 backdrop-blur-xs transition-opacity"
          onClick={onClose}
          aria-hidden="true"
        />

        <div className="fixed inset-y-0 right-0 max-w-full flex pl-6 sm:pl-10">
          <div className="w-screen max-w-2xl bg-white shadow-2xl flex flex-col border-l border-slate-200">
            {/* Drawer Header */}
            <div className="px-6 py-5 bg-gradient-to-r from-slate-50/90 via-savelix-lilac/30 to-white border-b border-slate-200/90 flex items-center justify-between">
              <div className="flex items-center gap-3.5">
                <div className="w-11 h-11 rounded-2xl bg-gradient-to-br from-savelix-plum to-savelix-purple-hover text-white flex items-center justify-center font-bold text-lg shadow-xs ring-2 ring-savelix-lavender">
                  {lead?.full_name?.charAt(0) || 'L'}
                </div>
                <div>
                  <div className="flex items-center gap-2 flex-wrap">
                    <h2 className="text-base sm:text-lg font-extrabold text-slate-900 tracking-tight">
                      {lead?.full_name || 'Lead Triage'}
                    </h2>
                    {lead && <LeadStatusBadge status={lead.canonical_status} size="xs" />}
                  </div>
                  <div className="flex items-center gap-2 mt-0.5 text-xs text-slate-500">
                    <span className="font-mono font-bold text-savelix-plum">
                      {lead?.reference_code || 'Loading...'}
                    </span>
                    {lead && (
                      <>
                        <span>•</span>
                        <span className="bg-slate-200/90 text-slate-700 px-2 py-0.2 rounded-md text-[10px] font-mono font-bold">
                          v{lead.version}
                        </span>
                      </>
                    )}
                  </div>
                </div>
              </div>

              <div className="flex items-center gap-1.5">
                {lead && (
                  <button
                    onClick={() => fetchLeadData(lead.id)}
                    disabled={isLoading}
                    className="p-2 text-slate-400 hover:text-slate-700 rounded-xl hover:bg-slate-100 transition-colors"
                    title="Refresh Lead"
                    aria-label="Refresh Lead"
                  >
                    <RefreshCw className={`w-4 h-4 ${isLoading ? 'animate-spin' : ''}`} />
                  </button>
                )}
                <button
                  onClick={onClose}
                  className="p-2 text-slate-400 hover:text-slate-700 rounded-xl hover:bg-slate-100 transition-colors touch-target"
                  aria-label="Close details"
                >
                  <X className="w-5 h-5" />
                </button>
              </div>
            </div>

            {/* Drawer Body */}
            <div className="flex-1 overflow-y-auto p-5 sm:p-6 space-y-6">
              {isLoading && !lead && (
                <div className="py-24 flex flex-col items-center justify-center text-slate-500">
                  <Spinner size="lg" label="Decrypting and loading lead records..." />
                  <p className="mt-3 text-xs font-semibold text-slate-600">Authorizing & decrypting lead data...</p>
                </div>
              )}

              {error && (
                <div className="p-4 rounded-2xl bg-rose-50 border border-rose-200 text-xs sm:text-sm text-rose-800 flex items-start gap-3 shadow-2xs">
                  <AlertCircle className="w-5 h-5 text-rose-600 flex-shrink-0 mt-0.5" />
                  <div>
                    <p className="font-bold">Notice</p>
                    <p className="mt-0.5 leading-relaxed">{error}</p>
                  </div>
                </div>
              )}

              {lead && (
                <>
                  {/* Status Transition Action Bar */}
                  <div className="p-4 sm:p-5 rounded-3xl bg-gradient-to-r from-savelix-lilac/80 to-savelix-lavender/40 border border-savelix-border/80 space-y-3.5 shadow-2xs">
                    <div className="flex items-center justify-between">
                      <span className="text-xs font-bold text-savelix-plum uppercase tracking-wider flex items-center gap-1.5">
                        <Sparkles className="w-3.5 h-3.5 text-savelix-purple" />
                        Consultation Status Workflow
                      </span>
                      <span className="text-[11px] font-semibold text-slate-500 bg-white/70 px-2 py-0.5 rounded-full border border-savelix-border/60">
                        Protocol Guided
                      </span>
                    </div>

                    {isTerminal ? (
                      <div className="text-xs text-slate-700 bg-white/80 backdrop-blur-xs p-3.5 rounded-2xl border border-slate-200/80 flex items-center gap-2 shadow-2xs font-medium">
                        <Check className="w-4 h-4 text-emerald-600 flex-shrink-0" />
                        <span>This patient enquiry has reached its final disposition (<strong>{lead.canonical_status}</strong>). No further transitions required.</span>
                      </div>
                    ) : (
                      <div>
                        <p className="text-xs text-slate-600 mb-2.5 font-medium">
                          Available clinical progression steps from <strong className="text-savelix-plum">{lead.canonical_status}</strong>:
                        </p>
                        <div className="flex flex-wrap gap-2">
                          {allowedTransitions.map((target) => (
                            <Button
                              key={target}
                              size="sm"
                              variant={target === 'rejected' ? 'danger' : 'outline'}
                              onClick={() => setPendingTargetStatus(target)}
                              rightIcon={<ChevronRight className="w-3.5 h-3.5" />}
                              className="text-xs py-1.5 font-bold shadow-2xs"
                            >
                              Update to {formatService(target)}
                            </Button>
                          ))}
                        </div>
                      </div>
                    )}
                  </div>

                  {/* Anonymized Notice */}
                  {lead.is_anonymized && (
                    <div className="p-4 rounded-2xl bg-amber-50 border border-amber-200 text-xs text-amber-900 flex items-start gap-3 shadow-2xs">
                      <ShieldAlert className="w-5 h-5 text-amber-600 flex-shrink-0 mt-0.5" />
                      <div>
                        <p className="font-bold">Privacy Anonymization Protocol Applied</p>
                        <p className="mt-0.5 text-amber-800 leading-relaxed">
                          Personal identifying information has been expunged under right-to-erasure compliance. Clinical notes have been safely purged.
                        </p>
                      </div>
                    </div>
                  )}

                  {/* Patient & Consultation Summary */}
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                    {/* Contact Info */}
                    <div className="p-4 rounded-2xl bg-slate-50/80 border border-slate-200/80 space-y-3 shadow-2xs">
                      <span className="text-[11px] font-bold text-slate-400 uppercase tracking-wider block">
                        Contact Information
                      </span>

                      <div className="flex items-center justify-between">
                        <div className="flex items-center gap-2 text-xs">
                          <Phone className="w-4 h-4 text-savelix-purple" />
                          <a
                            href={`tel:${lead.phone}`}
                            className="font-mono font-bold text-slate-900 hover:text-savelix-purple transition-colors"
                          >
                            {lead.phone}
                          </a>
                        </div>
                        <button
                          onClick={handleCopyPhone}
                          className="p-1.5 text-slate-400 hover:text-slate-700 rounded-lg hover:bg-slate-200/70 transition-colors"
                          title="Copy phone"
                        >
                          {copiedPhone ? <Check className="w-3.5 h-3.5 text-emerald-600" /> : <Copy className="w-3.5 h-3.5" />}
                        </button>
                      </div>

                      {lead.email && (
                        <div className="flex items-center gap-2 text-xs text-slate-800">
                          <Mail className="w-4 h-4 text-slate-400" />
                          <a href={`mailto:${lead.email}`} className="hover:text-savelix-purple underline truncate font-medium">
                            {lead.email}
                          </a>
                        </div>
                      )}
                    </div>

                    {/* Consultation Intake */}
                    <div className="p-4 rounded-2xl bg-slate-50/80 border border-slate-200/80 space-y-3 shadow-2xs">
                      <span className="text-[11px] font-bold text-slate-400 uppercase tracking-wider block">
                        Consultation Intake
                      </span>

                      <div className="text-xs">
                        <span className="text-slate-400 block text-[11px] font-medium">Requested Service</span>
                        <span className="font-bold text-savelix-plum text-sm">{formatService(lead.service_requested)}</span>
                        {lead.custom_service_description && (
                          <div className="mt-1 inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full bg-savelix-lavender text-savelix-plum text-[11px] font-semibold border border-savelix-border/70">
                            Custom: {lead.custom_service_description}
                          </div>
                        )}
                      </div>

                      <div className="text-xs pt-1 border-t border-slate-200/60">
                        <span className="text-slate-400 block text-[11px] font-medium">Ingestion Source & Entry</span>
                        <div className="flex items-center gap-2 mt-0.5">
                          <span className="font-bold text-slate-800 capitalize">{formatSource(lead.source)}</span>
                          {lead.entry_point && (
                            <span className="text-[10px] bg-slate-200 text-slate-700 px-2 py-0.2 rounded font-mono font-medium">
                              {lead.entry_point}
                            </span>
                          )}
                        </div>
                      </div>
                    </div>
                  </div>

                  {/* Campaign Attribution */}
                  {(lead.utm_source || lead.utm_medium || lead.utm_campaign || lead.referrer) && (
                    <div className="p-4 rounded-2xl bg-slate-50/80 border border-slate-200/80 space-y-2 shadow-2xs">
                      <span className="text-[11px] font-bold text-slate-400 uppercase tracking-wider block">
                        Marketing Campaign Attribution
                      </span>
                      <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 text-xs pt-1">
                        {lead.utm_source && (
                          <div className="bg-white p-2.5 rounded-xl border border-slate-200/70">
                            <span className="text-[10px] text-slate-400 block font-medium">Source</span>
                            <span className="font-bold text-slate-800 capitalize">{lead.utm_source}</span>
                          </div>
                        )}
                        {lead.utm_medium && (
                          <div className="bg-white p-2.5 rounded-xl border border-slate-200/70">
                            <span className="text-[10px] text-slate-400 block font-medium">Medium</span>
                            <span className="font-semibold text-slate-700">{lead.utm_medium}</span>
                          </div>
                        )}
                        {lead.utm_campaign && (
                          <div className="bg-white p-2.5 rounded-xl border border-slate-200/70 col-span-2">
                            <span className="text-[10px] text-slate-400 block font-medium">Campaign</span>
                            <span className="font-semibold text-slate-700 truncate block">{lead.utm_campaign}</span>
                          </div>
                        )}
                      </div>
                      {lead.referrer && (
                        <div className="text-[11px] text-slate-500 pt-1">
                          <span className="text-slate-400">Referrer: </span>
                          <span className="font-mono text-slate-600 truncate">{lead.referrer}</span>
                        </div>
                      )}
                    </div>
                  )}

                  {/* Clinical Consultation Notes */}
                  <div className="p-4 sm:p-5 rounded-2xl border border-slate-200/90 bg-white space-y-2.5 shadow-2xs">
                    <div className="flex items-center justify-between pb-2 border-b border-slate-100">
                      <div className="flex items-center gap-2">
                        <FileText className="w-4 h-4 text-savelix-purple" />
                        <span className="text-xs font-bold text-slate-900 uppercase tracking-wider">
                          Confidential Clinical Notes
                        </span>
                      </div>
                      <span className="inline-flex items-center gap-1 text-[11px] text-emerald-800 bg-emerald-50 px-2.5 py-0.5 rounded-full font-semibold border border-emerald-200">
                        <Shield className="w-3 h-3 text-emerald-600" />
                        AES-256-GCM Decrypted
                      </span>
                    </div>

                    <div className="pt-2 text-xs sm:text-sm text-slate-700 leading-relaxed font-sans bg-slate-50/70 p-3.5 rounded-xl border border-slate-100 min-h-[72px] whitespace-pre-wrap">
                      {lead.clinical_notes || (
                        <span className="text-slate-400 italic">No additional clinical notes provided by patient at intake.</span>
                      )}
                    </div>

                    <p className="text-[10px] text-slate-400 pt-1">
                      Access to this consultation record is logged in compliance with healthcare data protection principles.
                    </p>
                  </div>

                  {/* Status History Timeline */}
                  <div className="space-y-3">
                    <div className="flex items-center justify-between">
                      <div className="flex items-center gap-2">
                        <Activity className="w-4 h-4 text-savelix-plum" />
                        <h3 className="text-xs font-bold text-slate-900 uppercase tracking-wider">
                          Append-Only Status History
                        </h3>
                      </div>
                      <span className="text-[11px] text-slate-500 font-mono font-medium">
                        {history.length} event{history.length === 1 ? '' : 's'}
                      </span>
                    </div>

                    {history.length === 0 ? (
                      <div className="p-4 rounded-xl bg-slate-50 border border-slate-100 text-xs text-slate-500 text-center">
                        No previous status events recorded.
                      </div>
                    ) : (
                      <div className="relative border-l-2 border-savelix-lavender ml-3.5 space-y-4 py-2">
                        {history.map((event, idx) => (
                          <div key={event.id || idx} className="relative pl-6">
                            <span className="absolute -left-[7px] top-1.5 w-3 h-3 rounded-full bg-savelix-plum ring-4 ring-white" />

                            <div className="bg-slate-50/90 rounded-2xl p-3.5 border border-slate-200/80 text-xs space-y-2 shadow-2xs">
                              <div className="flex items-center justify-between flex-wrap gap-1">
                                <div className="flex items-center gap-1.5 font-bold text-slate-900">
                                  {event.from_status ? (
                                    <>
                                      <LeadStatusBadge status={event.from_status} size="xs" />
                                      <span className="text-slate-400">&rarr;</span>
                                    </>
                                  ) : (
                                    <span className="text-[11px] text-slate-400 font-mono font-medium">Created:</span>
                                  )}
                                  <LeadStatusBadge status={event.to_status} size="xs" />
                                </div>
                                <span className="text-[11px] text-slate-400 flex items-center gap-1 font-medium">
                                  <Clock className="w-3 h-3" />
                                  {formatDate(event.created_at)}
                                </span>
                              </div>

                              <div className="flex items-center justify-between text-[11px] text-slate-500 pt-1.5 border-t border-slate-200/60">
                                <span>
                                  Actor: <strong className="text-slate-700 capitalize">{event.actor_type}</strong>
                                </span>
                                {event.actor_id && (
                                  <span className="font-mono text-[10px] text-slate-400 truncate max-w-[140px]">
                                    {event.actor_id}
                                  </span>
                                )}
                              </div>

                              {event.reason && (
                                <p className="text-xs text-slate-700 bg-white p-2.5 rounded-xl border border-slate-100 italic">
                                  "{event.reason}"
                                </p>
                              )}
                            </div>
                          </div>
                        ))}
                      </div>
                    )}
                  </div>

                  {/* Metadata & Audit Footer */}
                  <div className="p-3.5 bg-slate-50/90 rounded-xl border border-slate-200/70 text-[11px] text-slate-500 flex flex-col sm:flex-row items-start sm:items-center justify-between gap-1 shadow-2xs">
                    <span>Intake Created: <strong className="text-slate-700">{formatDate(lead.created_at)}</strong></span>
                    <span>Last Updated: <strong className="text-slate-700">{formatDate(lead.updated_at)}</strong></span>
                  </div>
                </>
              )}
            </div>
          </div>
        </div>
      </div>

      {/* Confirmation Modal */}
      {lead && pendingTargetStatus && (
        <LeadStatusConfirmModal
          isOpen={true}
          onClose={() => setPendingTargetStatus(null)}
          onConfirm={handleStatusTransitionConfirm}
          currentStatus={lead.canonical_status}
          targetStatus={pendingTargetStatus}
          referenceCode={lead.reference_code}
          patientName={lead.full_name}
        />
      )}
    </>
  );
};
