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
  ShieldAlert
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

      // Update lead with new status and incremented version
      const updated: LeadDetails = {
        ...lead,
        canonical_status: result.canonical_status,
        version: result.version,
        updated_at: result.updated_at
      };

      setLead(updated);
      onLeadUpdated?.(updated);

      // Re-fetch history to display the new append-only entry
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
      <div className="fixed inset-0 z-40 overflow-hidden">
        {/* Backdrop */}
        <div
          className="fixed inset-0 bg-slate-900/40 backdrop-blur-xs transition-opacity"
          onClick={onClose}
          aria-hidden="true"
        />

        <div className="fixed inset-y-0 right-0 max-w-full flex pl-10">
          <div className="w-screen max-w-2xl bg-white shadow-2xl flex flex-col border-l border-slate-200">
            {/* Drawer Header */}
            <div className="px-6 py-5 bg-slate-50/80 border-b border-slate-200 flex items-center justify-between">
              <div className="flex items-center gap-3">
                <div className="w-10 h-10 rounded-xl bg-savelix-plum text-white flex items-center justify-center font-bold text-lg shadow-sm">
                  {lead?.full_name?.charAt(0) || 'L'}
                </div>
                <div>
                  <div className="flex items-center gap-2">
                    <h2 className="text-base font-bold text-slate-900">
                      {lead?.full_name || 'Lead Details'}
                    </h2>
                    {lead && <LeadStatusBadge status={lead.canonical_status} />}
                  </div>
                  <div className="flex items-center gap-2 mt-0.5 text-xs text-slate-500">
                    <span className="font-mono font-medium text-slate-700">
                      {lead?.reference_code || 'Loading...'}
                    </span>
                    {lead && (
                      <>
                        <span>•</span>
                        <span className="bg-slate-200 px-1.5 py-0.2 rounded text-[11px] font-mono">
                          v{lead.version}
                        </span>
                      </>
                    )}
                  </div>
                </div>
              </div>

              <div className="flex items-center gap-2">
                {lead && (
                  <button
                    onClick={() => fetchLeadData(lead.id)}
                    disabled={isLoading}
                    className="p-2 text-slate-400 hover:text-slate-600 rounded-lg hover:bg-slate-100"
                    title="Refresh Lead"
                    aria-label="Refresh Lead"
                  >
                    <RefreshCw className={`w-4 h-4 ${isLoading ? 'animate-spin' : ''}`} />
                  </button>
                )}
                <button
                  onClick={onClose}
                  className="p-2 text-slate-400 hover:text-slate-600 rounded-lg hover:bg-slate-100 touch-target"
                  aria-label="Close details"
                >
                  <X className="w-5 h-5" />
                </button>
              </div>
            </div>

            {/* Drawer Body */}
            <div className="flex-1 overflow-y-auto p-6 space-y-6">
              {isLoading && !lead && (
                <div className="py-20 flex flex-col items-center justify-center text-slate-500">
                  <Spinner size="lg" label="Decrypting and loading lead records..." />
                  <p className="mt-3 text-xs font-medium">Authorizing & decrypting lead data...</p>
                </div>
              )}

              {error && (
                <div className="p-4 rounded-xl bg-rose-50 border border-rose-200 text-xs text-rose-800 flex items-start gap-3">
                  <AlertCircle className="w-5 h-5 text-rose-600 flex-shrink-0 mt-0.5" />
                  <div>
                    <p className="font-semibold">Notice</p>
                    <p className="mt-0.5">{error}</p>
                  </div>
                </div>
              )}

              {lead && (
                <>
                  {/* Status Transition Action Bar */}
                  <div className="p-4 rounded-xl bg-savelix-lilac/70 border border-savelix-lavender space-y-3">
                    <div className="flex items-center justify-between">
                      <span className="text-xs font-bold text-savelix-plum uppercase tracking-wider">
                        Canonical Status Workflow
                      </span>
                      <span className="text-[11px] text-slate-500">State Machine Enforced</span>
                    </div>

                    {isTerminal ? (
                      <div className="text-xs text-slate-600 bg-white p-3 rounded-lg border border-slate-200 flex items-center gap-2">
                        <Check className="w-4 h-4 text-emerald-600" />
                        <span>This lead is in terminal status ({lead.canonical_status}). No further transitions permitted.</span>
                      </div>
                    ) : (
                      <div>
                        <p className="text-xs text-slate-600 mb-2">
                          Available next transitions from <strong>{lead.canonical_status}</strong>:
                        </p>
                        <div className="flex flex-wrap gap-2">
                          {allowedTransitions.map((target) => (
                            <Button
                              key={target}
                              size="sm"
                              variant={target === 'rejected' ? 'danger' : 'outline'}
                              onClick={() => setPendingTargetStatus(target)}
                              rightIcon={<ChevronRight className="w-3.5 h-3.5" />}
                              className="text-xs py-1.5"
                            >
                              Transition to {formatService(target)}
                            </Button>
                          ))}
                        </div>
                      </div>
                    )}
                  </div>

                  {/* Anonymized Notice */}
                  {lead.is_anonymized && (
                    <div className="p-4 rounded-xl bg-amber-50 border border-amber-200 text-xs text-amber-900 flex items-start gap-3">
                      <ShieldAlert className="w-5 h-5 text-amber-600 flex-shrink-0 mt-0.5" />
                      <div>
                        <p className="font-bold">Privacy Anonymization Protocol Applied</p>
                        <p className="mt-0.5 text-amber-800">
                          Personal identifying information has been expunged under right-to-erasure compliance. Clinical notes have been safely purged.
                        </p>
                      </div>
                    </div>
                  )}

                  {/* Patient & Consultation Summary */}
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                    <div className="p-4 rounded-xl bg-slate-50 border border-slate-200 space-y-3">
                      <span className="text-[11px] font-bold text-slate-400 uppercase tracking-wider block">
                        Contact Information
                      </span>

                      <div className="flex items-center justify-between">
                        <div className="flex items-center gap-2 text-xs">
                          <Phone className="w-4 h-4 text-slate-400" />
                          <span className="font-mono font-semibold text-slate-800">{lead.phone}</span>
                        </div>
                        <button
                          onClick={handleCopyPhone}
                          className="p-1.5 text-slate-400 hover:text-slate-600 rounded hover:bg-slate-200"
                          title="Copy phone"
                        >
                          {copiedPhone ? <Check className="w-3.5 h-3.5 text-emerald-600" /> : <Copy className="w-3.5 h-3.5" />}
                        </button>
                      </div>

                      {lead.email && (
                        <div className="flex items-center gap-2 text-xs text-slate-800">
                          <Mail className="w-4 h-4 text-slate-400" />
                          <a href={`mailto:${lead.email}`} className="hover:text-savelix-purple underline truncate">
                            {lead.email}
                          </a>
                        </div>
                      )}
                    </div>

                    <div className="p-4 rounded-xl bg-slate-50 border border-slate-200 space-y-3">
                      <span className="text-[11px] font-bold text-slate-400 uppercase tracking-wider block">
                        Consultation Intake
                      </span>

                      <div className="text-xs">
                        <span className="text-slate-400 block text-[11px]">Requested Service</span>
                        <span className="font-semibold text-savelix-plum">{formatService(lead.service_requested)}</span>
                        {lead.custom_service_description && (
                          <div className="mt-1 inline-flex items-center gap-1 px-2 py-0.5 rounded bg-savelix-lavender text-savelix-plum text-[11px] font-medium border border-savelix-border/70">
                            Custom: {lead.custom_service_description}
                          </div>
                        )}
                      </div>

                      <div className="text-xs">
                        <span className="text-slate-400 block text-[11px]">Ingestion Source</span>
                        <span className="font-medium text-slate-800">{formatSource(lead.source)}</span>
                        {lead.source_page && (
                          <span className="text-slate-400 text-[11px] block truncate">{lead.source_page}</span>
                        )}
                      </div>

                      {/* Marketing Campaign & Attribution */}
                      {(lead.utm_source || lead.utm_medium || lead.utm_campaign || lead.referrer) && (
                        <div className="text-xs pt-2 border-t border-slate-100">
                          <span className="text-slate-400 block text-[11px] mb-1 font-semibold uppercase tracking-wider">
                            Campaign Attribution
                          </span>
                          <div className="grid grid-cols-2 gap-2 text-[11px] bg-slate-50 p-2.5 rounded-lg border border-slate-100">
                            {lead.utm_source && (
                              <div>
                                <span className="text-slate-400 block">Source:</span>
                                <span className="font-semibold text-slate-800 capitalize">{lead.utm_source}</span>
                              </div>
                            )}
                            {lead.utm_medium && (
                              <div>
                                <span className="text-slate-400 block">Medium:</span>
                                <span className="font-medium text-slate-700">{lead.utm_medium}</span>
                              </div>
                            )}
                            {lead.utm_campaign && (
                              <div className="col-span-2">
                                <span className="text-slate-400 block">Campaign:</span>
                                <span className="font-medium text-slate-700">{lead.utm_campaign}</span>
                              </div>
                            )}
                            {lead.referrer && (
                              <div className="col-span-2">
                                <span className="text-slate-400 block">Referrer:</span>
                                <span className="font-mono text-slate-600 truncate block">{lead.referrer}</span>
                              </div>
                            )}
                          </div>
                        </div>
                      )}
                    </div>
                  </div>

                  {/* Clinical Consultation Notes */}
                  <div className="p-4 rounded-xl border border-slate-200 bg-white space-y-2">
                    <div className="flex items-center justify-between pb-2 border-b border-slate-100">
                      <div className="flex items-center gap-2">
                        <FileText className="w-4 h-4 text-savelix-purple" />
                        <span className="text-xs font-bold text-slate-900 uppercase tracking-wider">
                          Confidential Clinical Notes
                        </span>
                      </div>
                      <span className="inline-flex items-center gap-1 text-[11px] text-emerald-700 bg-emerald-50 px-2 py-0.5 rounded font-medium border border-emerald-200">
                        <Shield className="w-3 h-3 text-emerald-600" />
                        AES-256-GCM Decrypted
                      </span>
                    </div>

                    <div className="pt-2 text-xs text-slate-700 leading-relaxed font-sans bg-slate-50/70 p-3 rounded-lg border border-slate-100 min-h-[70px] whitespace-pre-wrap">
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
                      <span className="text-[11px] text-slate-500 font-mono">
                        {history.length} event{history.length === 1 ? '' : 's'}
                      </span>
                    </div>

                    {history.length === 0 ? (
                      <div className="p-4 rounded-xl bg-slate-50 border border-slate-100 text-xs text-slate-500 text-center">
                        No previous status events recorded.
                      </div>
                    ) : (
                      <div className="relative border-l-2 border-savelix-lavender ml-3 space-y-4 py-2">
                        {history.map((event, idx) => (
                          <div key={event.id || idx} className="relative pl-6">
                            {/* Dot */}
                            <span className="absolute -left-[7px] top-1.5 w-3 h-3 rounded-full bg-savelix-plum ring-4 ring-white" />

                            <div className="bg-slate-50 rounded-lg p-3 border border-slate-200 text-xs space-y-1.5">
                              <div className="flex items-center justify-between flex-wrap gap-1">
                                <div className="flex items-center gap-1.5 font-semibold text-slate-900">
                                  {event.from_status ? (
                                    <>
                                      <LeadStatusBadge status={event.from_status} />
                                      <span className="text-slate-400">&rarr;</span>
                                    </>
                                  ) : (
                                    <span className="text-[11px] text-slate-400 font-mono">Created:</span>
                                  )}
                                  <LeadStatusBadge status={event.to_status} />
                                </div>
                                <span className="text-[11px] text-slate-400 flex items-center gap-1">
                                  <Clock className="w-3 h-3" />
                                  {formatDate(event.created_at)}
                                </span>
                              </div>

                              <div className="flex items-center justify-between text-[11px] text-slate-500 pt-1 border-t border-slate-100">
                                <span>
                                  Actor: <strong className="text-slate-700">{event.actor_type}</strong>
                                </span>
                                {event.actor_id && (
                                  <span className="font-mono text-[10px] text-slate-400 truncate max-w-[140px]">
                                    {event.actor_id}
                                  </span>
                                )}
                              </div>

                              {event.reason && (
                                <p className="text-xs text-slate-700 bg-white p-2 rounded border border-slate-100 italic">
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
                  <div className="p-3 bg-slate-50 rounded-lg border border-slate-200 text-[11px] text-slate-500 flex items-center justify-between">
                    <span>Intake Created: {formatDate(lead.created_at)}</span>
                    <span>Last Updated: {formatDate(lead.updated_at)}</span>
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
