import React, { useState } from 'react';
import { AlertTriangle, ArrowRight, CheckCircle2, X } from 'lucide-react';
import { Button } from '../ui/Button.js';
import { LeadStatusBadge } from '../ui/Badge.js';
import type { LeadStatus } from '../../types/index.js';

interface LeadStatusConfirmModalProps {
  isOpen: boolean;
  onClose: () => void;
  onConfirm: (reason: string) => Promise<void>;
  currentStatus: LeadStatus;
  targetStatus: LeadStatus;
  referenceCode: string;
  patientName: string;
}

export const LeadStatusConfirmModal: React.FC<LeadStatusConfirmModalProps> = ({
  isOpen,
  onClose,
  onConfirm,
  currentStatus,
  targetStatus,
  referenceCode,
  patientName
}) => {
  const [reason, setReason] = useState('');
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  if (!isOpen) return null;

  const isTerminal = targetStatus === 'rejected' || targetStatus === 'completed';
  const isConversion = targetStatus === 'converted';

  const handleConfirm = async (e: React.FormEvent) => {
    e.preventDefault();
    setIsSubmitting(true);
    setError(null);
    try {
      await onConfirm(reason.trim());
      onClose();
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : 'Failed to update status.';
      setError(msg);
    } finally {
      setIsSubmitting(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 overflow-y-auto animate-fadeIn">
      <div className="flex min-h-screen items-center justify-center p-4 text-center">
        {/* Backdrop */}
        <div
          className="fixed inset-0 bg-slate-950/40 backdrop-blur-md transition-opacity"
          onClick={onClose}
          aria-hidden="true"
        />

        {/* Dialog Box */}
        <div className="relative w-full max-w-md transform rounded-3xl bg-white/95 backdrop-blur-2xl p-6 sm:p-7 text-left shadow-[0_20px_60px_-15px_rgba(48,43,80,0.18)] transition-all border border-slate-200/80 ring-1 ring-slate-900/5">
          <div className="flex items-center justify-between pb-4 border-b border-slate-100">
            <div className="flex items-center gap-2.5">
              {isTerminal ? (
                <div className="w-8 h-8 rounded-xl bg-rose-50 flex items-center justify-center text-rose-600 shadow-2xs">
                  <AlertTriangle className="w-4 h-4" />
                </div>
              ) : isConversion ? (
                <div className="w-8 h-8 rounded-xl bg-emerald-50 flex items-center justify-center text-emerald-600 shadow-2xs">
                  <CheckCircle2 className="w-4 h-4" />
                </div>
              ) : (
                <div className="w-8 h-8 rounded-xl bg-savelix-lavender flex items-center justify-center text-savelix-purple shadow-2xs">
                  <div className="w-3 h-3 rounded-full bg-savelix-purple animate-pulse" />
                </div>
              )}
              <div>
                <h3 className="text-base font-extrabold text-slate-900 tracking-tight">
                  Confirm Status Transition
                </h3>
                <p className="text-[11px] text-slate-400 font-medium">Clinical Workflow Confirmation</p>
              </div>
            </div>
            <button
              onClick={onClose}
              disabled={isSubmitting}
              className="text-slate-400 hover:text-slate-700 p-1.5 rounded-xl hover:bg-slate-100 transition-colors"
              aria-label="Close dialog"
            >
              <X className="w-5 h-5" />
            </button>
          </div>

          <form onSubmit={handleConfirm} className="mt-5 space-y-4">
            {/* Lead Summary */}
            <div className="bg-slate-50/90 p-3.5 rounded-2xl border border-slate-200/80 text-xs space-y-1.5 shadow-2xs">
              <div className="flex justify-between text-slate-500">
                <span>Reference Code:</span>
                <span className="font-mono font-bold text-savelix-plum">{referenceCode}</span>
              </div>
              <div className="flex justify-between text-slate-500">
                <span>Patient Name:</span>
                <span className="font-bold text-slate-900">{patientName}</span>
              </div>
            </div>

            {/* Transition Visualization */}
            <div className="flex items-center justify-center gap-3 p-3.5 bg-savelix-lilac/70 rounded-2xl border border-savelix-border/70 shadow-2xs">
              <LeadStatusBadge status={currentStatus} />
              <ArrowRight className="w-4 h-4 text-savelix-purple" />
              <LeadStatusBadge status={targetStatus} />
            </div>

            {/* Reason Input */}
            <div>
              <label htmlFor="transition-reason" className="block text-xs font-bold text-slate-700 mb-1.5">
                Clinical Transition Rationale (Optional)
              </label>
              <textarea
                id="transition-reason"
                rows={3}
                value={reason}
                onChange={(e) => setReason(e.target.value)}
                placeholder="Document reason for callback, clinical triage outcome, or status update..."
                className="w-full rounded-xl border border-slate-300 text-xs sm:text-sm p-3 focus:border-savelix-purple focus:ring-2 focus:ring-savelix-purple/20 transition-all text-slate-900 placeholder:text-slate-400"
                maxLength={500}
              />
              <div className="flex justify-end text-[10px] text-slate-400 mt-1">
                {reason.length}/500 characters
              </div>
            </div>

            {error && (
              <p className="text-xs text-rose-600 bg-rose-50 p-2.5 rounded-xl border border-rose-200" role="alert">
                {error}
              </p>
            )}

            {/* Buttons */}
            <div className="flex items-center justify-end gap-2.5 pt-2">
              <Button
                type="button"
                variant="outline"
                size="sm"
                onClick={onClose}
                disabled={isSubmitting}
                className="font-semibold"
              >
                Cancel
              </Button>
              <Button
                type="submit"
                variant={isTerminal ? 'danger' : 'primary'}
                size="sm"
                isLoading={isSubmitting}
                className="font-bold shadow-xs"
              >
                Confirm Update
              </Button>
            </div>
          </form>
        </div>
      </div>
    </div>
  );
};
