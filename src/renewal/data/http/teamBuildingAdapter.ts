import type {
  CreateTeamInput,
  Inbox,
  RandomAssignResult,
  Recommendation,
  SessionManageView,
  SessionSettingsInput,
  Team,
  TeamBuildingBoard,
  TeamBuildingSession,
  TeamDetail,
} from '@/renewal/domain/teamBuilding';
import type { DashboardView } from '@/renewal/domain/dashboard';
import type { DashboardPort, TeamBuildingPort } from '../ports';
import type { HttpClient } from './client';
import {
  mapApplicationView,
  mapBoard,
  mapDashboard,
  mapRecommendation,
  mapSession,
  mapSessionManage,
  mapTeam,
  mapTeamDetail,
  toId,
  toNumId,
  type RawApplicationView,
  type RawBoard,
  type RawDashboard,
  type RawId,
  type RawRecommendation,
  type RawSession,
  type RawSessionManage,
  type RawTeamDetail,
} from './mappers';

interface RawLegacyTeam {
  id: RawId;
  workspaceId: RawId;
  name: string;
  leader?: { id: RawId } | null;
  members?: { accountId?: RawId; id?: RawId; account?: { id: RawId } }[] | null;
}

const mapLegacyTeam = (raw: RawLegacyTeam): Team => {
  const memberIds = (raw.members ?? [])
    .map((m) => m.accountId ?? m.account?.id ?? m.id)
    .filter((id): id is RawId => id !== undefined && id !== null)
    .map(toId);
  return {
    id: toId(raw.id),
    workspaceId: toId(raw.workspaceId),
    name: raw.name,
    leaderId: raw.leader?.id !== undefined ? toId(raw.leader.id) : memberIds[0] ?? '',
    memberIds,
    recruitRoles: [],
  };
};

export const createTeamBuildingAdapter = (http: HttpClient): TeamBuildingPort => ({
  async getSession(workspaceId: string): Promise<TeamBuildingSession | null> {
    const raw = await http.api<RawSession | null>(`/api/workspaces/${workspaceId}/team-building/session`);
    return raw ? mapSession(raw) : null;
  },

  async listTeams(workspaceId: string): Promise<Team[]> {
    const raw = await http.api<RawLegacyTeam[]>(`/api/teams/workspace/${workspaceId}`);
    return (raw ?? []).map(mapLegacyTeam);
  },

  async getBoard(workspaceId: string): Promise<TeamBuildingBoard> {
    const raw = await http.api<RawBoard>(`/api/workspaces/${workspaceId}/team-building/board`);
    return mapBoard(raw);
  },

  async getTeamDetail(workspaceId: string, teamId: string): Promise<TeamDetail> {
    const raw = await http.api<RawTeamDetail>(`/api/workspaces/${workspaceId}/team-building/teams/${teamId}`);
    return mapTeamDetail(raw);
  },

  async recommendations(workspaceId: string): Promise<Recommendation[]> {
    const raw = await http.api<RawRecommendation[]>(`/api/workspaces/${workspaceId}/team-building/recommendations`);
    return (raw ?? []).map(mapRecommendation).filter((item): item is Recommendation => item !== null);
  },

  async inbox(workspaceId: string): Promise<Inbox> {
    const raw = await http.api<{ received?: RawApplicationView[]; sent?: RawApplicationView[] }>(
      `/api/workspaces/${workspaceId}/team-building/inbox`,
    );
    return {
      received: (raw?.received ?? []).map(mapApplicationView),
      sent: (raw?.sent ?? []).map(mapApplicationView),
    };
  },

  async apply(workspaceId: string, teamId: string, message?: string): Promise<void> {
    await http.api<void>(`/api/workspaces/${workspaceId}/team-building/applications`, {
      method: 'POST',
      body: { teamId: toNumId(teamId), message: message ?? null },
    });
  },

  async scout(workspaceId: string, accountId: string, message?: string): Promise<void> {
    await http.api<void>(`/api/workspaces/${workspaceId}/team-building/scouts`, {
      method: 'POST',
      body: { accountId: toNumId(accountId), message: message ?? null },
    });
  },

  async accept(workspaceId: string, applicationId: string): Promise<void> {
    await http.api<void>(`/api/workspaces/${workspaceId}/team-building/applications/${applicationId}/accept`, {
      method: 'POST',
    });
  },

  async decline(workspaceId: string, applicationId: string): Promise<void> {
    await http.api<void>(`/api/workspaces/${workspaceId}/team-building/applications/${applicationId}/decline`, {
      method: 'POST',
    });
  },

  async withdraw(workspaceId: string, applicationId: string): Promise<void> {
    await http.api<void>(`/api/workspaces/${workspaceId}/team-building/applications/${applicationId}/withdraw`, {
      method: 'POST',
    });
  },

  async createTeam(workspaceId: string, input: CreateTeamInput): Promise<{ teamId: string }> {
    const raw = await http.api<{ teamId: RawId }>(`/api/workspaces/${workspaceId}/team-building/teams`, {
      method: 'POST',
      body: {
        name: input.name,
        intro: input.intro ?? null,
        goalTemperature: input.goalTemperature ?? null,
        recruitRoles: input.recruitRoles.map((r) => ({
          role: r.role,
          count: r.count,
          note: r.note ?? null,
        })),
      },
    });
    return { teamId: toId(raw.teamId) };
  },

  async getManageView(workspaceId: string): Promise<SessionManageView> {
    const raw = await http.api<RawSessionManage>(`/api/workspaces/${workspaceId}/team-building/manage`);
    return mapSessionManage(raw);
  },

  async createSession(workspaceId: string, input: SessionSettingsInput): Promise<void> {
    await http.api<RawSession>(`/api/workspaces/${workspaceId}/team-building/session`, {
      method: 'POST',
      body: { closesAt: input.closesAt, teamCapacity: input.teamCapacity },
    });
  },

  async updateSession(workspaceId: string, input: SessionSettingsInput): Promise<void> {
    await http.api<RawSession>(`/api/workspaces/${workspaceId}/team-building/session`, {
      method: 'PATCH',
      body: { closesAt: input.closesAt, teamCapacity: input.teamCapacity },
    });
  },

  async openSession(workspaceId: string): Promise<void> {
    await http.api<RawSession>(`/api/workspaces/${workspaceId}/team-building/session/open`, {
      method: 'POST',
    });
  },

  async closeSession(workspaceId: string): Promise<void> {
    await http.api<RawSession>(`/api/workspaces/${workspaceId}/team-building/session/close`, {
      method: 'POST',
    });
  },

  async assignMember(workspaceId: string, accountId: string, teamId: string): Promise<void> {
    await http.api<void>(`/api/workspaces/${workspaceId}/team-building/manage/assign`, {
      method: 'POST',
      body: { accountId: toNumId(accountId), teamId: toNumId(teamId) },
    });
  },

  async unassignMember(workspaceId: string, accountId: string): Promise<void> {
    await http.api<void>(`/api/workspaces/${workspaceId}/team-building/manage/assign/${accountId}`, {
      method: 'DELETE',
    });
  },

  async addTeamSlot(workspaceId: string, name: string): Promise<{ teamId: string }> {
    const raw = await http.api<{ teamId: RawId }>(`/api/workspaces/${workspaceId}/team-building/manage/team-slots`, {
      method: 'POST',
      body: { name },
    });
    return { teamId: toId(raw.teamId) };
  },

  async randomAssign(workspaceId: string): Promise<RandomAssignResult> {
    return http.api<RandomAssignResult>(`/api/workspaces/${workspaceId}/team-building/manage/random-assign`, {
      method: 'POST',
    });
  },

  async resolveSession(workspaceId: string): Promise<void> {
    await http.api<RawSession>(`/api/workspaces/${workspaceId}/team-building/session/resolve`, {
      method: 'POST',
    });
  },
});

export const createDashboardAdapter = (http: HttpClient): DashboardPort => ({
  async get(workspaceId: string): Promise<DashboardView> {
    const raw = await http.api<RawDashboard>(`/api/workspaces/${workspaceId}/dashboard`);
    return mapDashboard(raw);
  },

  async approve(workspaceId: string, approvalId: string): Promise<void> {
    await http.api<void>(`/api/workspaces/${workspaceId}/dashboard/approvals/${approvalId}/approve`, {
      method: 'POST',
    });
  },

  async remindCardWriters(workspaceId: string): Promise<{ count: number }> {
    const raw = await http.api<{ count?: number }>(`/api/workspaces/${workspaceId}/dashboard/remind-cards`, {
      method: 'POST',
    });
    return { count: raw?.count ?? 0 };
  },
});

export { mapTeam };
