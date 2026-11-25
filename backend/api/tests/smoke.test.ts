import { describe, it, expect } from 'vitest';
import { LeadStatusSchema, PublicLeadSubmissionSchema, LoginRequestSchema } from '@savelix/shared-types';

describe('Shared Types Smoke Test', () => {
  it('validates canonical lead statuses correctly', () => {
    expect(LeadStatusSchema.parse('new')).toBe('new');
    expect(LeadStatusSchema.parse('contacted')).toBe('contacted');
    expect(() => LeadStatusSchema.parse('invalid_status')).toThrow();
  });

  it('validates public lead submission schema and rejects invalid phone', () => {
    const invalidPayload = {
      full_name: 'Test Visitor',
      phone: '12345', // Not E.164
      service_requested: 'psychiatric_care',
      cf_turnstile_token: 'dummy_token'
    };
    expect(() => PublicLeadSubmissionSchema.parse(invalidPayload)).toThrow();
  });

  it('validates login request schema correctly', () => {
    const validLogin = {
      email: 'coordinator@savelixclinic.com',
      password: 'SafePassword123!'
    };
    expect(LoginRequestSchema.parse(validLogin)).toEqual(validLogin);
  });
});

