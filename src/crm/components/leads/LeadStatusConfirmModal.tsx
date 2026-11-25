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
    <div className="fixed inset-0 z-50 overflow-y-auto">
      <div className="flex min-h-screen items-center justify-center p-4 text-center">
        {/* Backdrop */}
        <div
          className="fixed inset-0 bg-slate-900/50 backdrop-blur-xs transition-opacity"
          onClick={onClose}
          aria-hidden="true"
        />

        {/* Dialog Box */}
        <div className="relative w-full max-w-md transform rounded-2xl bg-white p-6 text-left shadow-2xl transition-all border border-slate-200">
          <div className="flex items-center justify-between pb-4 border-b border-slate-100">
            <div className="flex items-center gap-2">
              {isTerminal ? (
                <AlertTriangle className="w-5 h-5 text-rose-600" />
              ) : isConversion ? (
                <CheckCircle2 className="w-5 h-5 text-emerald-600" />
              ) : (
                <div className="w-3 h-3 rounded-full bg-savelix-purple" />
              )}
              <h3 className="text-base font-bold text-slate-900">
                Confirm Status Transition
              </h3>
            </div>
            <button
              onClick={onClose}
              disabled={isSubmitting}
              className="text-slate-400 hover:text-slate-600 p-1 rounded-lg"
              aria-label="Close dialog"
            >
              <X className="w-5 h-5" />
            </button>
          </div>

          <form onSubmit={handleConfirm} className="mt-4 space-y-4">
            {/* Lead Summary */}
            <div className="bg-slate-50 p-3 rounded-lg border border-slate-200 text-xs space-y-1">
              <div className="flex justify-between text-slate-600">
                <span>Reference:</span>
                <span className="font-mono font-semibold text-slate-900">{referenceCode}</span>
              </div>
              <div className="flex justify-between text-slate-600">
                <span>Patient:</span>
                <span className="font-semibold text-slate-900">{patientName}</span>
              </div>
            </div>

            {/* Transition Visualization */}
            <div className="flex items-center justify-center gap-3 p-3 bg-savelix-lilac/70 rounded-xl border border-savelix-lavender">
              <LeadStatusBadge status={currentStatus} />
              <ArrowRight className="w-4 h-4 text-savelix-purple" />
              <LeadStatusBadge status={targetStatus} />
            </div>

            {/* Special notices for terminal or conversion transitions */}
            {isTerminal && (
              <div className="text-xs text-rose-800 bg-rose-50 p-3 rounded-lg border border-rose-200 leading-relaxed">
                <strong>Terminal State Notice:</strong> Once moved to <em>{targetStatus}</em>, the intake is permanently closed. Further automated or manual transitions cannot be made per the canonical state machine.
              </div>
            )}

            {isConversion && (
              <div className="text-xs text-emerald-800 bg-emerald-50 p-3 rounded-lg border border-emerald-200 leading-relaxed">
                <strong>Conversion Notice:</strong> Transitioning to <em>converted</em> confirms patient appointment verification and triggers downstream clinic intake tracking.
              </div>
            )}

            {/* Error Banner */}
            {error && (
              <div className="text-xs text-rose-700 bg-rose-50 p-3 rounded-lg border border-rose-200" role="alert">
                {error}
              </div>
            )}

            {/* Optional Reason Input */}
            <div>
              <label htmlFor="transition-reason" className="block text-xs font-semibold text-slate-700 mb-1">
                Coordinator Transition Rationale (Optional)
              </label>
              <textarea
                id="transition-reason"
                rows={2}
                maxLength={500}
                placeholder="e.g. Phone consultation completed, patient confirmed appointment on Tuesday."
                value={reason}
                onChange={(e) => setReason(e.target.value)}
                className="w-full text-xs rounded-lg border border-slate-300 p-2.5 focus:border-savelix-purple focus:ring-1 focus:ring-savelix-purple"
              />
              <span className="text-[11px] text-slate-400 block mt-0.5 text-right">{reason.length}/500</span>
            </div>

            {/* Action Buttons */}
            <div className="flex items-center justify-end gap-3 pt-3 border-t border-slate-100">
              <Button
                type="button"
                variant="ghost"
                size="sm"
                onClick={onClose}
                disabled={isSubmitting}
              >
                Cancel
              </Button>
              <Button
                type="submit"
                variant={isTerminal ? 'danger' : 'primary'}
                size="sm"
                isLoading={isSubmitting}
              >
                Apply Canonical Transition
              </Button>
            </div>
          </form>
        </div>
      </div>
    </div>
  );
};

