import { z } from 'zod';

export const LeadStatusSchema = z.enum([
  'new',
  'contacted',
  'follow_up',
  'converted',
  'not_interested',
  'unreachable',
  'rejected',
  'completed'
]);
export type LeadStatus = z.infer<typeof LeadStatusSchema>;

export const CANONICAL_LEAD_SOURCES = [
  'website',
  'instagram',
  'facebook',
  'whatsapp',
  'google',
  'referral',
  'direct',
  'other'
] as const;

export const LEGACY_LEAD_SOURCES = [
  'modal_appointment',
  'contact_page',
  'internship_enquiry',
  'manual_crm',
  'phone_inquiry',
  'meta_ads',
  'google_ads'
] as const;

export const LeadSourceSchema = z.enum([
  'website',
  'instagram',
  'facebook',
  'whatsapp',
  'google',
  'referral',
  'direct',
  'other',
  // Backward compatibility with legacy callers & test fixtures
  'modal_appointment',
  'contact_page',
  'internship_enquiry',
  'manual_crm',
  'phone_inquiry',
  'meta_ads',
  'google_ads'
]);
export type LeadSource = z.infer<typeof LeadSourceSchema>;

export const EntryPointSchema = z.enum([
  'contact_page',
  'booking_modal',
  'website_form',
  'other'
]);
export type EntryPoint = z.infer<typeof EntryPointSchema>;

export const ServiceOfferingSchema = z.enum([
  'psychiatric_care',
  'psychological_counselling',
  'psychiatric_rehabilitation',
  'family_counselling',
  'substance_use_support',
  'child_adolescent_counselling',
  'inpatient_safety_monitoring',
  'general_enquiry'
]);
export type ServiceOffering = z.infer<typeof ServiceOfferingSchema>;

// Public Lead Ingestion Schema
export const PublicLeadSubmissionSchema = z.object({
  full_name: z.string().trim().min(2, 'Name must be at least 2 characters').max(150),
  phone: z.string().trim().regex(/^\+[1-9]\d{7,14}$/, 'Phone number must be a valid E.164 formatted string (+91...)'),
  email: z.string().trim().email('Invalid email syntax').max(255).optional().or(z.literal('')),
  service_requested: ServiceOfferingSchema,
  custom_service_description: z.string().trim().max(255, 'Custom service description cannot exceed 255 characters').optional(),
  notes: z.string().trim().max(2000, 'Notes cannot exceed 2000 characters').optional(),
  source: LeadSourceSchema.optional(),
  entry_point: EntryPointSchema.optional(),
  source_page: z.string().trim().max(255).nullable().optional(),
  utm_source: z.string().trim().max(100).nullable().optional(),
  utm_medium: z.string().trim().max(100).nullable().optional(),
  utm_campaign: z.string().trim().max(150).nullable().optional(),
  utm_content: z.string().trim().max(150).nullable().optional(),
  utm_term: z.string().trim().max(150).nullable().optional(),
  referrer: z.string().trim().max(500).nullable().optional(),
  hp_clinical_validation: z.string().optional(),
  cf_turnstile_token: z.string().trim().max(2048, 'Turnstile token exceeds maximum length').optional().or(z.literal(''))
});
export type PublicLeadSubmission = z.infer<typeof PublicLeadSubmissionSchema>;

// Lead Status Mutation Schema
export const UpdateLeadStatusSchema = z.object({
  status: LeadStatusSchema,
  version: z.number().int().min(1, 'Version must be a positive integer'),
  reason: z.string().trim().max(500).optional(),
  metadata: z.record(z.string(), z.unknown()).optional()
});
export type UpdateLeadStatus = z.infer<typeof UpdateLeadStatusSchema>;

// General Lead Mutation Schema (Strictly Non-Status Fields)
export const UpdateLeadDetailsSchema = z.object({
  version: z.number().int().min(1, 'Version must be a positive integer'),
  assigned_to_user_id: z.string().uuid().nullable().optional()
}).refine(data => !('status' in data) && !('canonical_status' in data), {
  message: 'Status cannot be updated via this endpoint; use PATCH /leads/:id/status'
});
export type UpdateLeadDetails = z.infer<typeof UpdateLeadDetailsSchema>;

