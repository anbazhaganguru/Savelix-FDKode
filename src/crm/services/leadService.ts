import { apiClient } from './apiClient.js';
import type { LeadStatus, LeadSource, ServiceOffering } from '../types/index.js';
import type {
  AnalyticsSourceType,
  AnalyticsOverviewResponse,
  CsvImportMode,
  InstagramAnalyticsReport,
  OAuthUrlResponse,
  SocialCsvImportResponse,
  SocialCsvPlatform,
  SyncResult,
  YouTubeAnalyticsReport
} from '../types/analytics.js';

export type { LeadStatus, LeadSource, ServiceOffering };

export interface LeadListItem {
  id: string;
  reference_code: string;
  full_name: string;
  phone: string;
  email: string | null;
  service_requested: ServiceOffering;
  custom_service_description?: string | null;
  canonical_status: LeadStatus;
  source: LeadSource;
  is_anonymized: boolean;
  assigned_to_user_id: string | null;
  version: number;
  created_at: string;
  updated_at: string;
}

export interface LeadDetails extends LeadListItem {
  clinical_notes: string | null;
  source_page: string | null;
  utm_source?: string | null;
  utm_medium?: string | null;
  utm_campaign?: string | null;
  utm_content?: string | null;
  utm_term?: string | null;
  referrer?: string | null;
}

export interface DashboardMetrics {
  pipeline: {
    new_count: number;
    contacted_count: number;
    follow_up_count: number;
    converted_count: number;
    rejected_count: number;
    unreachable_count: number;
    not_interested_count: number;
    completed_count: number;
    total_active_leads: number;
  };
  source_breakdown: Array<{ source: string; count: number; percentage?: number }>;
  entry_point_breakdown?: Array<{ entry_point: string; count: number; percentage?: number }>;
  recent_trend: Array<{ date: string; count: number }>;
  total_in_period?: number;
}

export interface WebsiteAnalytics {
  total_inquiries: number;
  status_distribution: Record<string, number>;
  service_distribution: Array<{ service: string; count: number }>;
  utm_sources: Array<{ source: string; count: number }>;
  utm_campaigns: Array<{ campaign: string; count: number }>;
  daily_volume: Array<{ date: string; count: number }>;
  conversion_rate: number;
  reporting_window_days?: number;
}

export interface AuditLogEntry {
  id: string;
  timestamp: string;
  actor_type: string;
  actor_id: string;
  action: string;
  target_type: string;
  target_id: string;
  outcome: string;
  error_code: string | null;
  details: Record<string, unknown>;
}

export interface LeadHistoryItem {
  id: string;
  from_status: LeadStatus | null;
  to_status: LeadStatus;
  actor_type: string;
  actor_id: string;
  reason: string | null;
  metadata: Record<string, unknown>;
  created_at: string;
}

export interface LeadListParams {
  status?: LeadStatus;
  source?: LeadSource;
  service?: ServiceOffering;
  search?: string;
  page?: number;
  limit?: number;
  sort?: string;
}

export interface LeadListResponse {
  success: boolean;
  data: {
    leads: LeadListItem[];
    total: number;
    page: number;
    limit: number;
    total_pages: number;
  };
}

export interface LeadDetailsResponse {
  success: boolean;
  data: LeadDetails;
}

export interface LeadHistoryResponse {
  success: boolean;
  data: {
    history: LeadHistoryItem[];
  };
}

export interface UpdateStatusPayload {
  status: LeadStatus;
  version: number;
  reason?: string;
  metadata?: Record<string, unknown>;
}

export interface UpdateStatusResponse {
  success: boolean;
  data: {
    id: string;
    reference_code: string;
    canonical_status: LeadStatus;
    version: number;
    updated_at: string;
  };
}

/**
 * Authoritative Status Transition Matrix matching backend leadStateMachine.ts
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

export function getAllowedTransitions(currentStatus: LeadStatus): readonly LeadStatus[] {
  return ALLOWED_STATUS_TRANSITIONS[currentStatus] || [];
}

export function isTransitionAllowed(fromStatus: LeadStatus, toStatus: LeadStatus): boolean {
  if (fromStatus === toStatus) return false;
  const allowed = ALLOWED_STATUS_TRANSITIONS[fromStatus];
  return allowed ? allowed.includes(toStatus) : false;
}

export const leadService = {
  async fetchLeads(params: LeadListParams = {}): Promise<LeadListResponse['data']> {
    const query = new URLSearchParams();
    if (params.status) query.set('status', params.status);
    if (params.source) query.set('source', params.source);
    if (params.service) query.set('service', params.service);
    if (params.search && params.search.trim()) query.set('search', params.search.trim());
    if (params.page) query.set('page', String(params.page));
    if (params.limit) query.set('limit', String(params.limit));
    if (params.sort) query.set('sort', params.sort);

    const qs = query.toString();
    const endpoint = `/api/v1/crm/leads${qs ? `?${qs}` : ''}`;
    const res = await apiClient<LeadListResponse>(endpoint, { method: 'GET' });
    return res.data;
  },

  async fetchLeadById(id: string): Promise<LeadDetails> {
    const res = await apiClient<LeadDetailsResponse>(`/api/v1/crm/leads/${id}`, {
      method: 'GET'
    });
    return res.data;
  },

  async fetchLeadHistory(id: string): Promise<LeadHistoryItem[]> {
    const res = await apiClient<LeadHistoryResponse>(`/api/v1/crm/leads/${id}/history`, {
      method: 'GET'
    });
    return res.data.history;
  },

  async updateLeadStatus(id: string, payload: UpdateStatusPayload): Promise<UpdateStatusResponse['data']> {
    const res = await apiClient<UpdateStatusResponse>(`/api/v1/crm/leads/${id}/status`, {
      method: 'PATCH',
      body: JSON.stringify(payload)
    });
    return res.data;
  },

  async fetchDashboardMetrics(params?: { days?: number; startDate?: string; endDate?: string }): Promise<DashboardMetrics> {
    const query = new URLSearchParams();
    if (params?.days !== undefined) query.set('days', String(params.days));
    if (params?.startDate) query.set('startDate', params.startDate);
    if (params?.endDate) query.set('endDate', params.endDate);
    const qs = query.toString() ? `?${query.toString()}` : '';

    const res = await apiClient<{ success: boolean; data: DashboardMetrics }>(`/api/v1/crm/dashboard/metrics${qs}`, {
      method: 'GET'
    });
    return res.data;
  },

  async fetchWebsiteAnalytics(params?: { days?: number; startDate?: string; endDate?: string }): Promise<WebsiteAnalytics> {
    const query = new URLSearchParams();
    if (params?.days !== undefined) query.set('days', String(params.days));
    if (params?.startDate) query.set('startDate', params.startDate);
    if (params?.endDate) query.set('endDate', params.endDate);
    const qs = query.toString() ? `?${query.toString()}` : '';

    const res = await apiClient<{ success: boolean; data: WebsiteAnalytics }>(`/api/v1/crm/analytics/website${qs}`, {
      method: 'GET'
    });
    return res.data;
  },

  async fetchAnalyticsOverview(): Promise<AnalyticsOverviewResponse> {
    const res = await apiClient<{ success: boolean; data: AnalyticsOverviewResponse }>('/api/v1/crm/analytics/overview', {
      method: 'GET'
    });
    return res.data;
  },

  async getOAuthUrl(platform: 'meta' | 'google'): Promise<OAuthUrlResponse> {
    const res = await apiClient<{ success: boolean; data: OAuthUrlResponse }>(`/api/v1/crm/analytics/oauth/${platform}/url`, {
      method: 'GET'
    });
    return res.data;
  },

  async syncAnalyticsSource(sourceType: AnalyticsSourceType): Promise<SyncResult> {
    const res = await apiClient<{ success: boolean; data: SyncResult }>(`/api/v1/crm/analytics/${sourceType}/sync`, {
      method: 'POST'
    });
    return res.data;
  },

  async disconnectAnalyticsSource(sourceType: AnalyticsSourceType): Promise<{ success: boolean; message: string }> {
    const res = await apiClient<{ success: boolean; data: { success: boolean; message: string } }>(`/api/v1/crm/analytics/${sourceType}/disconnect`, {
      method: 'POST'
    });
    return res.data;
  },

  async importSocialAnalyticsCsv(
    platform: SocialCsvPlatform,
    file: File,
    options?: { mode?: CsvImportMode; snapshotDate?: string }
  ): Promise<SocialCsvImportResponse> {
    const query = new URLSearchParams();
    query.set('fileName', file.name);
    if (options?.mode) query.set('mode', options.mode);
    if (options?.snapshotDate) query.set('snapshotDate', options.snapshotDate);

    const buffer = await file.arrayBuffer();
    const res = await apiClient<{ success: boolean; data: SocialCsvImportResponse }>(
      `/api/v1/crm/analytics/${platform}/import?${query.toString()}`,
      {
        method: 'POST',
        headers: {
          'Content-Type': 'application/octet-stream'
        },
        body: buffer
      }
    );
    return res.data;
  },

  async fetchSocialAnalyticsReport<T extends InstagramAnalyticsReport | YouTubeAnalyticsReport>(
    platform: SocialCsvPlatform,
    params?: { snapshotDate?: string; startDate?: string; endDate?: string }
  ): Promise<T> {
    const query = new URLSearchParams();
    if (params?.snapshotDate) query.set('snapshotDate', params.snapshotDate);
    if (params?.startDate) query.set('startDate', params.startDate);
    if (params?.endDate) query.set('endDate', params.endDate);
    const qs = query.toString() ? `?${query.toString()}` : '';

    const res = await apiClient<{ success: boolean; data: T }>(
      `/api/v1/crm/analytics/${platform}/report${qs}`,
      { method: 'GET' }
    );
    return res.data;
  },

  async fetchAuditLogs(limit = 10, offset = 0): Promise<{ logs: AuditLogEntry[]; total: number; has_more: boolean }> {
    const res = await apiClient<{ success: boolean; data: { logs: AuditLogEntry[]; total: number; has_more: boolean } }>(
      `/api/v1/crm/audit-logs?limit=${limit}&offset=${offset}`,
      {
        method: 'GET'
      }
    );
    return res.data;
  }
};

