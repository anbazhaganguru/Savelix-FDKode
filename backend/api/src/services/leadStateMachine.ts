import type { LeadStatus } from '@savelix/shared-types';
import { AppError } from '../errors/AppError.js';

/**
 * Master State Machine Transition Matrix
 * 
 * Rules:
 * - 'new': initial triage stage; can advance to 'contacted', 'unreachable', or 'rejected'.
 * - 'contacted': initial contact made; can advance to 'follow_up', 'converted', 'not_interested', or 'unreachable'.
 * - 'follow_up': scheduled check-in; can cycle to 'contacted', or advance to 'converted', 'not_interested', or 'unreachable'.
 * - 'converted': care agreement / appointment confirmed; advances to 'completed'.
 * - 'unreachable': phone unanswered; can be retried ('contacted') or closed as 'rejected'.
 * - 'not_interested': patient declined care; can be re-engaged ('contacted') per clinical policy.
 * - 'rejected': terminal state (out of scope, non-psychiatric inquiry, spam). No further transitions permitted.
 * - 'completed': terminal state (consultation / treatment finished, intake closed). No further transitions permitted.
 */
export const ALLOWED_STATUS_TRANSITIONS: Record<LeadStatus, readonly LeadStatus[]> = {
  new: ['contacted', 'unreachable', 'rejected'],
  contacted: ['follow_up', 'converted', 'not_interested', 'unreachable'],
  follow_up: ['contacted', 'converted', 'not_interested', 'unreachable'],
  converted: ['completed'],
  unreachable: ['contacted', 'rejected'],
  not_interested: ['contacted'],
  rejected: [],
  completed: []
};

/**
 * Checks whether transitioning from `fromStatus` to `toStatus` is permitted.
 */
export function isValidStatusTransition(fromStatus: LeadStatus, toStatus: LeadStatus): boolean {
  if (fromStatus === toStatus) {
    return false;
  }
  const allowed = ALLOWED_STATUS_TRANSITIONS[fromStatus];
  return allowed ? allowed.includes(toStatus) : false;
}

/**
 * Asserts that the transition is valid, throwing a formatted ValidationError (HTTP 422) if invalid.
 */
export function assertValidStatusTransition(fromStatus: LeadStatus, toStatus: LeadStatus): void {
  if (fromStatus === toStatus) {
    throw new AppError(
      `Lead is already in '${fromStatus}' status. A status update must specify a different target status.`,
      422,
      'INVALID_STATUS_TRANSITION',
      { from_status: fromStatus, to_status: toStatus }
    );
  }

  const allowed = ALLOWED_STATUS_TRANSITIONS[fromStatus] || [];
  if (!allowed.includes(toStatus)) {
    const allowedMsg = allowed.length > 0 ? allowed.join(', ') : 'none (terminal state)';
    throw new AppError(
      `Cannot transition lead status from '${fromStatus}' to '${toStatus}'. Allowed next statuses: ${allowedMsg}`,
      422,
      'INVALID_STATUS_TRANSITION',
      {
        from_status: fromStatus,
        to_status: toStatus,
        allowed_transitions: allowed
      }
    );
  }
}

