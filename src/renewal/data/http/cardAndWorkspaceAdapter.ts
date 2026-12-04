import type { PrCard } from '@/renewal/domain/card';
import type { Member, Workspace, WorkspaceRole } from '@/renewal/domain/workspace';
import type { CreateWorkspaceInput, InviteInfo, JoinResult } from '@/renewal/domain/auth';
import type { BannedMember, InviteView, WorkspaceSettings } from '@/renewal/domain/workspaceAdmin';
import type { CardPort, InvitePort, WorkspaceAdminPort, WorkspacePort } from '../ports';
import type { HttpClient } from './client';
import {
  mapAccount,
  mapInviteInfo,
  mapInviteView,
  mapJoinResult,
  mapMember,
  mapPrCard,
  mapWorkspaceSettings,
  toId,
  toNumId,
  type RawAccountSummary,
  type RawId,
  type RawInviteInfo,
  type RawInviteView,
  type RawMemberCard,
  type RawPrCard,
  type RawWorkspaceSettings,
} from './mappers';

interface RawWorkspace {
  id: RawId;
  name: string;
  iconUrl?: string | null;
  memberCount: number;
  myRole?: WorkspaceRole | null;
  archivedAt?: string | null;
}

export const createCardAdapter = (http: HttpClient): CardPort => ({
  async getMine(): Promise<PrCard> {
    const raw = await http.api<RawPrCard>('/api/cards/me');
    return mapPrCard(raw);
  },

  async saveMine(card: PrCard): Promise<PrCard> {
    const raw = await http.api<RawPrCard>('/api/cards/me', {
      method: 'PUT',
      body: {
        desiredRole1: card.desiredRole1 ?? null,
        desiredRole2: card.desiredRole2 ?? null,
        otherRoleText: card.otherRoleText ?? null,
        weeklyAvailableHours: card.weeklyAvailableHours ?? null,
        availableTimeSlots: card.availableTimeSlots,
        goalTemperature: card.goalTemperature ?? null,
        hashtags: card.hashtags,
        preferWorkstyleOptions: card.preferWorkstyleOptions,
        dislikeWorkstyleOptions: card.dislikeWorkstyleOptions,
        workstyleText: card.workstyleText ?? null,
        introduction: card.introduction ?? null,
        portfolio: card.portfolio ?? null,
        mbti: card.mbti ?? null,
        cardVisible: card.cardVisible,
      },
    });
    return mapPrCard(raw);
  },

  async setVisibility(visible: boolean): Promise<PrCard> {
    const raw = await http.api<RawPrCard>('/api/cards/me/visibility', {
      method: 'PATCH',
      body: { visible },
    });
    return mapPrCard(raw);
  },

  async searchHashtags(keyword: string): Promise<string[]> {
    const raw = await http.api<string[]>('/api/cards/hashtags', {
      query: { keyword },
    });
    return raw ?? [];
  },

  async deleteMine(): Promise<void> {
    await http.api<void>('/api/cards/me', { method: 'DELETE' });
  },
});

const toWorkspace = (raw: RawWorkspace, settings?: RawWorkspaceSettings | null): Workspace => ({
  id: toId(raw.id),
  name: raw.name,
  iconUrl: raw.iconUrl ?? null,
  memberCount: settings?.memberCount ?? raw.memberCount ?? 0,
  myRole: settings?.myRole ?? raw.myRole ?? 'MEMBER',
  archived: Boolean(settings?.archivedAt ?? raw.archivedAt),
});

export const createWorkspaceAdapter = (http: HttpClient): WorkspacePort => ({
  async listMine(): Promise<Workspace[]> {
    const list = await http.api<RawWorkspace[]>('/api/workspaces/my');
    const items = list ?? [];
    return Promise.all(
      items.map(async (raw) => {
        try {
          const settings = await http.api<RawWorkspaceSettings>(`/api/workspaces/${raw.id}/admin/settings`);
          return toWorkspace(raw, settings);
        } catch {
          return toWorkspace(raw);
        }
      }),
    );
  },

  async create(input: CreateWorkspaceInput): Promise<Workspace> {
    const raw = await http.api<RawWorkspace>('/api/workspaces', {
      method: 'POST',
      body: {
        name: input.name,
        ...(input.password ? { password: input.password } : {}),
      },
    });
    return {
      ...toWorkspace(raw),
      myRole: 'OWNER',
    };
  },

  async get(workspaceId: string): Promise<Workspace> {
    const [raw, settings] = await Promise.all([
      http.api<RawWorkspace>(`/api/workspaces/${workspaceId}`),
      http.api<RawWorkspaceSettings>(`/api/workspaces/${workspaceId}/admin/settings`).catch(() => null),
    ]);
    return toWorkspace(raw, settings);
  },

  async listMembers(workspaceId: string): Promise<Member[]> {
    const raw = await http.api<RawMemberCard[]>(`/api/workspaces/${workspaceId}/cards`);
    return (raw ?? []).map(mapMember);
  },

  async getMember(workspaceId: string, accountId: string): Promise<Member> {
    const raw = await http.api<RawMemberCard>(`/api/workspaces/${workspaceId}/cards/${accountId}`);
    return mapMember(raw);
  },
});

export const createWorkspaceAdminAdapter = (http: HttpClient): WorkspaceAdminPort => ({
  async getSettings(workspaceId: string): Promise<WorkspaceSettings> {
    const raw = await http.api<RawWorkspaceSettings>(`/api/workspaces/${workspaceId}/admin/settings`);
    return mapWorkspaceSettings(raw);
  },

  async rename(workspaceId: string, name: string): Promise<void> {
    await http.api<void>(`/api/workspaces/${workspaceId}`, {
      method: 'PUT',
      body: { name },
    });
  },

  async refreshInvite(workspaceId: string, days: number | null): Promise<InviteView> {
    const raw = await http.api<RawInviteView>(`/api/workspaces/${workspaceId}/admin/invite/refresh`, {
      method: 'POST',
      body: { days },
    });
    return mapInviteView(raw);
  },

  async changeRole(workspaceId: string, accountId: string, role: 'ADMIN' | 'MEMBER'): Promise<void> {
    await http.api<void>(`/api/workspaces/${workspaceId}/admin/members/${accountId}/role`, {
      method: 'PATCH',
      body: { role },
    });
  },

  async transferOwnership(workspaceId: string, accountId: string, confirmName: string): Promise<void> {
    await http.api<void>(`/api/workspaces/${workspaceId}/admin/transfer-ownership`, {
      method: 'POST',
      body: { targetAccountId: toNumId(accountId), confirmName },
    });
  },

  async kick(workspaceId: string, accountId: string): Promise<void> {
    await http.api<void>(`/api/workspaces/${workspaceId}/members/${accountId}`, {
      method: 'DELETE',
    });
  },

  async ban(workspaceId: string, accountId: string): Promise<void> {
    await http.api<void>(`/api/workspaces/${workspaceId}/members/${accountId}/ban`, {
      method: 'POST',
    });
  },

  async listBans(workspaceId: string): Promise<BannedMember[]> {
    const raw = await http.api<(RawAccountSummary & { bannedAt?: string | null; updatedAt?: string | null })[]>(
      `/api/workspaces/${workspaceId}/blacklist`,
    );
    return (raw ?? []).map((item) => ({
      account: mapAccount(item),
      bannedAt: item.bannedAt ?? item.updatedAt ?? new Date().toISOString(),
    }));
  },

  async unban(workspaceId: string, accountId: string): Promise<void> {
    await http.api<void>(`/api/workspaces/${workspaceId}/members/${accountId}/ban`, {
      method: 'DELETE',
    });
  },

  async setPassword(workspaceId: string, password: string | null): Promise<void> {
    await http.api<void>(`/api/workspaces/${workspaceId}/admin/password`, {
      method: 'PATCH',
      body: { password },
    });
  },

  async leave(workspaceId: string): Promise<void> {
    await http.api<void>(`/api/workspaces/${workspaceId}/admin/leave`, {
      method: 'POST',
    });
  },

  async setArchived(workspaceId: string, archived: boolean): Promise<void> {
    await http.api<void>(`/api/workspaces/${workspaceId}/admin/archive`, {
      method: 'PATCH',
      body: { archived },
    });
  },

  async remove(workspaceId: string, _confirmName: string): Promise<void> {
    await http.api<void>(`/api/workspaces/${workspaceId}`, {
      method: 'DELETE',
    });
  },
});

export const createInviteAdapter = (http: HttpClient): InvitePort => ({
  async get(code: string): Promise<InviteInfo> {
    const raw = await http.api<RawInviteInfo>(`/api/invites/${encodeURIComponent(code)}`);
    return mapInviteInfo(raw);
  },

  async join(code: string, password?: string): Promise<JoinResult> {
    const raw = await http.api<{ workspaceId: RawId; alreadyMember: boolean }>(
      `/api/invites/${encodeURIComponent(code)}/join`,
      {
        method: 'POST',
        body: { password: password ?? null },
      },
    );
    return mapJoinResult(raw);
  },
});
