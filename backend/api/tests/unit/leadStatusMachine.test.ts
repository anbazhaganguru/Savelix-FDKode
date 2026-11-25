import { describe, it, expect } from 'vitest';
import {
  ALLOWED_STATUS_TRANSITIONS,
  isValidStatusTransition,
  assertValidStatusTransition
} from '../../src/services/leadStateMachine.js';
import type { LeadStatus } from '@savelix/shared-types';

describe('Canonical Lead Status State Machine', () => {
  it('allows valid initial transitions from new', () => {
    expect(isValidStatusTransition('new', 'contacted')).toBe(true);
    expect(isValidStatusTransition('new', 'unreachable')).toBe(true);
    expect(isValidStatusTransition('new', 'rejected')).toBe(true);
  });

  it('rejects skipping directly from new to converted or completed', () => {
    expect(isValidStatusTransition('new', 'converted')).toBe(false);
    expect(isValidStatusTransition('new', 'completed')).toBe(false);

    expect(() => assertValidStatusTransition('new', 'converted')).toThrowError(
      /Cannot transition lead status from 'new' to 'converted'/
    );
  });

  it('allows full progression path from new -> contacted -> converted -> completed', () => {
    expect(isValidStatusTransition('new', 'contacted')).toBe(true);
    expect(isValidStatusTransition('contacted', 'converted')).toBe(true);
    expect(isValidStatusTransition('converted', 'completed')).toBe(true);
  });

  it('allows follow_up cycles and re-engagement from not_interested', () => {
    expect(isValidStatusTransition('contacted', 'follow_up')).toBe(true);
    expect(isValidStatusTransition('follow_up', 'contacted')).toBe(true);
    expect(isValidStatusTransition('not_interested', 'contacted')).toBe(true);
  });

  it('treats rejected and completed as terminal states with no transitions permitted', () => {
    const allStatuses: LeadStatus[] = [
      'new',
      'contacted',
      'follow_up',
      'converted',
      'not_interested',
      'unreachable',
      'rejected',
      'completed'
    ];

    for (const target of allStatuses) {
      expect(isValidStatusTransition('rejected', target)).toBe(false);
      expect(isValidStatusTransition('completed', target)).toBe(false);
    }
  });

  it('rejects transitioning to the exact same status', () => {
    expect(isValidStatusTransition('contacted', 'contacted')).toBe(false);
    expect(() => assertValidStatusTransition('contacted', 'contacted')).toThrowError(
      /Lead is already in 'contacted' status/
    );
  });
});

