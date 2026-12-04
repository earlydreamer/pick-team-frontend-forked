import type { AdminReport, ReportAction, ReportInput, ReportStatus } from '@/renewal/domain/report';
import type { AppNotification, NotificationCategory, NotificationSettings } from '@/renewal/domain/notification';
import type { NotificationPort, ReportPort } from '../ports';
import type { HttpClient } from './client';
import {
  mapAdminReport,
  mapNotification,
  mapNotificationSettings,
  toNumId,
  type RawAdminReport,
  type RawNotificationItem,
  type RawNotificationSettings,
} from './mappers';

export const createReportAdapter = (http: HttpClient): ReportPort => ({
  async submit(input: ReportInput): Promise<void> {
    await http.api<RawAdminReport>('/api/reports', {
      method: 'POST',
      body: {
        targetType: input.targetType,
        targetId: toNumId(input.targetId),
        workspaceId: toNumId(input.workspaceId),
        reason: input.reason,
        detail: input.detail ?? null,
      },
    });
  },

  async listAdmin(status?: ReportStatus): Promise<AdminReport[]> {
    const raw = await http.api<RawAdminReport[]>('/api/admin/reports', {
      query: status ? { status } : undefined,
    });
    return (raw ?? []).map(mapAdminReport);
  },

  async startReview(reportId: string): Promise<void> {
    await http.api<void>(`/api/admin/reports/${reportId}/review`, { method: 'POST' });
  },

  async resolve(reportId: string, action: ReportAction, memo?: string): Promise<void> {
    await http.api<void>(`/api/admin/reports/${reportId}/resolve`, {
      method: 'POST',
      body: { action, memo: memo ?? null },
    });
  },

  async listWorkspace(workspaceId: string): Promise<AdminReport[]> {
    const raw = await http.api<RawAdminReport[]>(`/api/workspaces/${workspaceId}/reports`);
    return (raw ?? []).map(mapAdminReport);
  },

  async getOpenCount(workspaceId: string): Promise<number> {
    const raw = await http.api<{ count?: number }>(`/api/workspaces/${workspaceId}/reports/open-count`);
    return raw?.count ?? 0;
  },

  async startWorkspaceReview(workspaceId: string, reportId: string): Promise<void> {
    await http.api<void>(`/api/workspaces/${workspaceId}/reports/${reportId}/review`, {
      method: 'POST',
    });
  },

  async resolveInWorkspace(workspaceId: string, reportId: string, action: ReportAction, memo?: string): Promise<void> {
    await http.api<void>(`/api/workspaces/${workspaceId}/reports/${reportId}/resolve`, {
      method: 'POST',
      body: { action, memo: memo ?? null },
    });
  },

  async escalate(workspaceId: string, reportId: string, memo?: string): Promise<void> {
    await http.api<void>(`/api/workspaces/${workspaceId}/reports/${reportId}/escalate`, {
      method: 'POST',
      body: { memo: memo ?? null },
    });
  },
});

export const createNotificationAdapter = (http: HttpClient): NotificationPort => ({
  async list(input: { category?: NotificationCategory; limit: number }): Promise<{ items: AppNotification[]; hasMore: boolean }> {
    const raw = await http.api<{ items?: RawNotificationItem[]; hasMore?: boolean }>('/api/notifications', {
      query: {
        category: input.category,
        limit: input.limit,
      },
    });
    return {
      items: (raw?.items ?? []).map(mapNotification),
      hasMore: Boolean(raw?.hasMore),
    };
  },

  async unreadSummary(): Promise<{ total: number; byWorkspace: Record<string, number> }> {
    const raw = await http.api<{ total?: number; byWorkspace?: Record<string, number> }>('/api/notifications/unread-summary');
    const byWorkspace: Record<string, number> = {};
    Object.entries(raw?.byWorkspace ?? {}).forEach(([k, v]) => {
      byWorkspace[String(k)] = v;
    });
    return {
      total: raw?.total ?? 0,
      byWorkspace,
    };
  },

  async markWorkspaceSeen(workspaceId: string): Promise<void> {
    await http.api<void>(`/api/notifications/workspaces/${workspaceId}/seen`, {
      method: 'POST',
    });
  },

  async markRead(id: string): Promise<void> {
    await http.api<void>(`/api/notifications/${id}/read`, { method: 'PATCH' });
  },

  async markAllRead(category?: NotificationCategory): Promise<void> {
    await http.api<void>('/api/notifications/read-all', {
      method: 'POST',
      query: category ? { category } : undefined,
    });
  },

  async remove(id: string): Promise<void> {
    await http.api<void>(`/api/notifications/${id}`, { method: 'DELETE' });
  },

  async getSettings(): Promise<NotificationSettings> {
    const raw = await http.api<RawNotificationSettings>('/api/notifications/settings');
    return mapNotificationSettings(raw);
  },

  async updateSettings(settings: NotificationSettings): Promise<void> {
    await http.api<RawNotificationSettings>('/api/notifications/settings', {
      method: 'PUT',
      body: {
        enabled: settings.enabled,
        categories: settings.categories,
      },
    });
  },
});
