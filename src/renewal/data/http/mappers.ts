import type { Account, Member, MemberCardState, WorkspaceRole } from '@/renewal/domain/workspace';
import type { GoalTemperature, Mbti, PrCard, Role, TimeSlot, WeeklyHours, Workstyle } from '@/renewal/domain/card';
import type {
  ApplicationDirection,
  ApplicationStatus,
  ApplicationView,
  ManagedTeam,
  Recommendation,
  SessionManageView,
  SessionStatus,
  Team,
  TeamAggregate,
  TeamBuildingBoard,
  TeamBuildingSession,
  TeamDetail,
  TeamSummary,
} from '@/renewal/domain/teamBuilding';
import type { DashboardAlert, DashboardView } from '@/renewal/domain/dashboard';
import type { AdminReport, ReportAction, ReportEscalation, ReportHandler, ReportReason, ReportStatus, ReportTargetType } from '@/renewal/domain/report';
import type { AppNotification, NotificationCategory, NotificationPriority, NotificationSettings, NotificationType } from '@/renewal/domain/notification';
import type { InviteView, WorkspaceSettings } from '@/renewal/domain/workspaceAdmin';
import type { InviteInfo, JoinResult } from '@/renewal/domain/auth';
import type { PolicyConsent } from '@/renewal/domain/policy';
import type { MatchResult } from '@/renewal/domain/matching';
import type { KanbanTask, TaskStatus } from '@/renewal/domain/kanban';

export type RawId = string | number;

export const toId = (value: RawId): string => String(value);
export const toOptId = (value: RawId | null | undefined): string | undefined =>
  value === null || value === undefined ? undefined : String(value);

/** 백엔드 Long PathVariable / RequestBody용 숫자 변환 */
export const toNumId = (value: string): number => {
  const n = Number(value);
  return Number.isFinite(n) ? n : 0;
};

/* ── 계정 & PR 카드 ── */

export interface RawAccountSummary {
  id: RawId;
  name: string;
  email?: string | null;
  profileImageUrl?: string | null;
  role?: string | null;
  suspendedAt?: string | null;
}

export const mapAccount = (raw: RawAccountSummary): Account => ({
  id: toId(raw.id),
  name: raw.name ?? '',
  email: raw.email ?? '',
  profileImageUrl: raw.profileImageUrl ?? null,
  ...(raw.role === 'ADMIN' ? { systemRole: 'ADMIN' as const } : {}),
  ...(raw.suspendedAt ? { suspendedAt: raw.suspendedAt } : {}),
});

export interface RawPrCard {
  desiredRole1?: Role | null;
  desiredRole2?: Role | null;
  otherRoleText?: string | null;
  weeklyAvailableHours?: WeeklyHours | null;
  availableTimeSlots?: TimeSlot[] | null;
  goalTemperature?: number | null;
  hashtags?: string[] | null;
  preferWorkstyleOptions?: Workstyle[] | null;
  dislikeWorkstyleOptions?: Workstyle[] | null;
  workstyleText?: string | null;
  introduction?: string | null;
  portfolio?: string | null;
  mbti?: string | null;
  cardVisible?: boolean;
  consentGivenAt?: string | null;
}

const clampTemp = (value?: number | null): GoalTemperature | undefined => {
  if (value === null || value === undefined) return undefined;
  const rounded = Math.round(value);
  if (rounded >= 1 && rounded <= 5) return rounded as GoalTemperature;
  return undefined;
};

export const mapPrCard = (raw?: RawPrCard | null): PrCard => ({
  desiredRole1: raw?.desiredRole1 ?? undefined,
  desiredRole2: raw?.desiredRole2 ?? undefined,
  otherRoleText: raw?.otherRoleText ?? undefined,
  weeklyAvailableHours: raw?.weeklyAvailableHours ?? undefined,
  availableTimeSlots: raw?.availableTimeSlots ?? [],
  goalTemperature: clampTemp(raw?.goalTemperature),
  hashtags: raw?.hashtags ?? [],
  preferWorkstyleOptions: raw?.preferWorkstyleOptions ?? [],
  dislikeWorkstyleOptions: raw?.dislikeWorkstyleOptions ?? [],
  workstyleText: raw?.workstyleText ?? undefined,
  introduction: raw?.introduction ?? undefined,
  portfolio: raw?.portfolio ?? undefined,
  mbti: (raw?.mbti as Mbti | null | undefined) ?? undefined,
  cardVisible: Boolean(raw?.cardVisible),
  consentGivenAt: raw?.consentGivenAt ?? undefined,
});

export interface RawMemberCard {
  account: RawAccountSummary;
  role: WorkspaceRole;
  teamId?: RawId | null;
  cardState: MemberCardState;
  card?: RawPrCard | null;
}

export const mapMember = (raw: RawMemberCard): Member => ({
  account: mapAccount(raw.account),
  role: raw.role,
  teamId: toOptId(raw.teamId),
  cardState: raw.cardState,
  card: mapPrCard(raw.card),
});

/* ── 약관 동의 ── */

export interface RawPolicyConsent {
  version: string;
  agreedAt: string;
}

export const mapPolicyConsent = (raw: RawPolicyConsent | null | undefined): PolicyConsent | null =>
  raw ? { version: raw.version, agreedAt: raw.agreedAt } : null;

/* ── 팀 빌딩 ── */

export interface RawSession {
  id: RawId;
  workspaceId: RawId;
  status: SessionStatus;
  closesAt: string;
  teamCapacity: number;
}

export const mapSession = (raw: RawSession): TeamBuildingSession => ({
  id: toId(raw.id),
  workspaceId: toId(raw.workspaceId),
  status: raw.status,
  closesAt: raw.closesAt,
  teamCapacity: raw.teamCapacity,
});

export interface RawRecruitRole {
  role: Role;
  count: number;
  note?: string | null;
}

export interface RawTeamView {
  id: RawId;
  workspaceId: RawId;
  name: string;
  leaderId?: RawId | null;
  memberIds?: RawId[] | null;
  intro?: string | null;
  goalTemperature?: number | null;
  recruitRoles?: RawRecruitRole[] | null;
}

export const mapTeam = (raw: RawTeamView): Team => ({
  id: toId(raw.id),
  workspaceId: toId(raw.workspaceId),
  name: raw.name,
  leaderId: raw.leaderId !== null && raw.leaderId !== undefined ? toId(raw.leaderId) : '',
  memberIds: (raw.memberIds ?? []).map(toId),
  intro: raw.intro ?? undefined,
  goalTemperature: clampTemp(raw.goalTemperature),
  recruitRoles: (raw.recruitRoles ?? []).map((r) => ({
    role: r.role,
    count: r.count,
    ...(r.note ? { note: r.note } : {}),
  })),
});

export interface RawMatchResult {
  score: number;
  stars: number;
  reasons?: string[] | null;
}

export const mapMatchResult = (raw?: RawMatchResult | null): MatchResult | undefined => {
  if (!raw) return undefined;
  const stars = Math.min(5, Math.max(1, Math.round(raw.stars))) as MatchResult['stars'];
  return {
    score: raw.score,
    stars,
    reasons: raw.reasons ?? [],
  };
};

export interface RawTeamSummary {
  team: RawTeamView;
  capacity: number;
  openSeats: number;
  pendingApplies: number;
  myApplicationStatus?: ApplicationStatus | null;
  fit?: RawMatchResult | null;
}

export const mapTeamSummary = (raw: RawTeamSummary): TeamSummary => ({
  team: mapTeam(raw.team),
  capacity: raw.capacity,
  openSeats: raw.openSeats,
  pendingApplies: raw.pendingApplies,
  myApplicationStatus: raw.myApplicationStatus ?? undefined,
  fit: mapMatchResult(raw.fit),
});

export interface RawMyStatus {
  isParticipant?: boolean;
  participant?: boolean;
  cardPublic?: boolean;
  teamId?: RawId | null;
  isLeader?: boolean;
  leader?: boolean;
  sentPending?: number;
  receivedPending?: number;
}

export interface RawBoard {
  session: RawSession;
  me: RawMyStatus;
  teams?: RawTeamSummary[] | null;
}

export const mapBoard = (raw: RawBoard): TeamBuildingBoard => ({
  session: mapSession(raw.session),
  me: {
    isParticipant: Boolean(raw.me.isParticipant ?? raw.me.participant),
    cardPublic: Boolean(raw.me.cardPublic),
    teamId: toOptId(raw.me.teamId),
    isLeader: Boolean(raw.me.isLeader ?? raw.me.leader),
    sentPending: raw.me.sentPending ?? 0,
    receivedPending: raw.me.receivedPending ?? 0,
  },
  teams: (raw.teams ?? []).map(mapTeamSummary),
});

export interface RawApplicationView {
  id: RawId;
  sessionId: RawId;
  direction: ApplicationDirection;
  applicantId: RawId;
  applicantName?: string | null;
  teamId: RawId;
  teamName?: string | null;
  message?: string | null;
  status: ApplicationStatus;
  reason?: string | null;
  createdAt: string;
  decidedAt?: string | null;
}

export const mapApplicationView = (raw: RawApplicationView): ApplicationView => ({
  application: {
    id: toId(raw.id),
    sessionId: toId(raw.sessionId),
    direction: raw.direction,
    applicantId: toId(raw.applicantId),
    teamId: toId(raw.teamId),
    message: raw.message ?? undefined,
    status: raw.status,
    reason: raw.reason ?? undefined,
    createdAt: raw.createdAt,
    decidedAt: raw.decidedAt ?? undefined,
  },
  team: {
    id: toId(raw.teamId),
    name: raw.teamName ?? '',
  },
  applicant: {
    id: toId(raw.applicantId),
    name: raw.applicantName ?? '',
    email: '',
  },
});

export interface RawTeamDetail {
  summary: RawTeamSummary;
  members?: RawMemberCard[] | null;
  aggregate?: { commonTimeSlots?: TimeSlot[] | null; averageTemperature?: number | null } | null;
  receivedApplications?: RawApplicationView[] | null;
}

export const mapTeamDetail = (raw: RawTeamDetail): TeamDetail => {
  const aggregate: TeamAggregate = {
    commonTimeSlots: raw.aggregate?.commonTimeSlots ?? [],
    averageTemperature: raw.aggregate?.averageTemperature ?? undefined,
  };
  return {
    ...mapTeamSummary(raw.summary),
    members: (raw.members ?? []).map(mapMember),
    aggregate,
    receivedApplications: raw.receivedApplications ? raw.receivedApplications.map(mapApplicationView) : undefined,
  };
};

export interface RawRecommendation {
  kind: 'TEAM' | 'MEMBER';
  summary?: RawTeamSummary | null;
  member?: RawMemberCard | null;
  fit: RawMatchResult;
  canScout?: boolean | null;
}

export const mapRecommendation = (raw: RawRecommendation): Recommendation | null => {
  const fit = mapMatchResult(raw.fit);
  if (!fit) return null;
  if (raw.kind === 'TEAM' && raw.summary) {
    return { kind: 'TEAM', summary: mapTeamSummary(raw.summary), fit };
  }
  if (raw.kind === 'MEMBER' && raw.member) {
    return { kind: 'MEMBER', member: mapMember(raw.member), fit, canScout: Boolean(raw.canScout) };
  }
  return null;
};

export interface RawManagedTeam {
  team: RawTeamView;
  members?: RawMemberCard[] | null;
  openSeats: number;
}

export interface RawSessionManage {
  session?: RawSession | null;
  participants: number;
  assigned: number;
  unassigned?: RawMemberCard[] | null;
  cardNotWritten: number;
  teams?: RawManagedTeam[] | null;
  pendingApplications: number;
}

export const mapSessionManage = (raw: RawSessionManage): SessionManageView => ({
  session: raw.session ? mapSession(raw.session) : null,
  participants: raw.participants,
  assigned: raw.assigned,
  unassigned: (raw.unassigned ?? []).map(mapMember),
  cardNotWritten: raw.cardNotWritten,
  teams: (raw.teams ?? []).map(
    (item): ManagedTeam => ({
      team: mapTeam(item.team),
      members: (item.members ?? []).map(mapMember),
      openSeats: item.openSeats,
    }),
  ),
  pendingApplications: raw.pendingApplications,
});

/* ── 강사 대시보드 ── */

export interface RawDashboard {
  workspace: { name: string; memberCount: number; capacity?: number | null };
  cards: { participants: number; written: number; notWritten: number };
  teamBuilding?: { status: SessionStatus; closesAt: string; assigned: number; unassigned: number } | null;
  progress?: { teamId: RawId; teamName: string; completionRate: number; pendingApprovals: number }[] | null;
  approvals?: {
    id: RawId;
    teamId: RawId;
    teamName: string;
    taskTitle: string;
    requester?: RawAccountSummary | null;
    requestedAt?: string | null;
  }[] | null;
  alerts?: {
    kind: 'INACTIVE_TEAM' | 'BAN_HISTORY';
    teamId?: RawId | null;
    teamName?: string | null;
    days?: number | null;
    account?: RawAccountSummary | null;
    count?: number | null;
  }[] | null;
}

export const mapDashboard = (raw: RawDashboard): DashboardView => {
  const alerts: DashboardAlert[] = [];
  for (const item of raw.alerts ?? []) {
    if (item.kind === 'INACTIVE_TEAM' && item.teamId !== null && item.teamId !== undefined) {
      alerts.push({
        kind: 'INACTIVE_TEAM',
        teamId: toId(item.teamId),
        teamName: item.teamName ?? '',
        days: item.days ?? 0,
      });
    } else if (item.kind === 'BAN_HISTORY' && item.account) {
      alerts.push({
        kind: 'BAN_HISTORY',
        account: mapAccount(item.account),
        count: item.count ?? 1,
      });
    }
  }

  return {
    workspace: {
      name: raw.workspace.name,
      memberCount: raw.workspace.memberCount,
      capacity: raw.workspace.capacity ?? undefined,
    },
    cards: raw.cards,
    teamBuilding: raw.teamBuilding ?? null,
    progress: (raw.progress ?? []).map((p) => ({
      teamId: toId(p.teamId),
      teamName: p.teamName,
      completionRate: p.completionRate,
      pendingApprovals: p.pendingApprovals,
    })),
    approvals: (raw.approvals ?? []).map((a) => ({
      id: toId(a.id),
      teamId: toId(a.teamId),
      teamName: a.teamName,
      taskTitle: a.taskTitle,
      requester: a.requester ? mapAccount(a.requester) : { id: '', name: '담당자 없음', email: '' },
      requestedAt: a.requestedAt ?? new Date().toISOString(),
    })),
    alerts,
  };
};

/* ── 초대 & 워크스페이스 관리 ── */

export interface RawInviteInfo {
  code: string;
  workspaceId: RawId;
  workspaceName: string;
  ownerName: string;
  expiresAt?: string | null;
  requiresPassword: boolean;
  alreadyMember: boolean;
}

export const mapInviteInfo = (raw: RawInviteInfo): InviteInfo => ({
  code: raw.code,
  workspaceId: toId(raw.workspaceId),
  workspaceName: raw.workspaceName,
  ownerName: raw.ownerName,
  expiresAt: raw.expiresAt ?? null,
  requiresPassword: Boolean(raw.requiresPassword),
  alreadyMember: Boolean(raw.alreadyMember),
});

export const mapJoinResult = (raw: { workspaceId: RawId; alreadyMember: boolean }): JoinResult => ({
  workspaceId: toId(raw.workspaceId),
  alreadyMember: Boolean(raw.alreadyMember),
});

export interface RawInviteView {
  code: string;
  expiresAt?: string | null;
  usedCount: number;
  expired?: boolean;
}

export const mapInviteView = (raw: RawInviteView): InviteView => ({
  code: raw.code,
  expiresAt: raw.expiresAt ?? null,
  usedCount: raw.usedCount ?? 0,
});

export interface RawWorkspaceSettings {
  id: RawId;
  name: string;
  myRole: WorkspaceRole;
  memberCount: number;
  capacity?: number | null;
  hasPassword: boolean;
  archivedAt?: string | null;
  invite?: RawInviteView | null;
}

export const mapWorkspaceSettings = (raw: RawWorkspaceSettings): WorkspaceSettings => ({
  id: toId(raw.id),
  name: raw.name,
  myRole: raw.myRole,
  memberCount: raw.memberCount,
  capacity: raw.capacity ?? undefined,
  hasPassword: Boolean(raw.hasPassword),
  archivedAt: raw.archivedAt ?? null,
  invite: raw.invite
    ? {
        ...mapInviteView(raw.invite),
        expired: Boolean(raw.invite.expired),
      }
    : null,
});

/* ── 신고 ── */

export interface RawAdminReport {
  id: RawId;
  targetType: ReportTargetType;
  targetId: RawId;
  workspaceId: RawId;
  workspaceName: string;
  targetAccount: { id: RawId; name: string };
  snapshot: string;
  reason: ReportReason;
  detail?: string | null;
  status: ReportStatus;
  action?: ReportAction | null;
  adminMemo?: string | null;
  createdAt: string;
  resolvedAt?: string | null;
  targetExists: boolean;
  escalation?: ReportEscalation | null;
  handledBy?: ReportHandler | null;
}

export const mapAdminReport = (raw: RawAdminReport): AdminReport => ({
  id: toId(raw.id),
  targetType: raw.targetType,
  targetId: toId(raw.targetId),
  workspaceId: toId(raw.workspaceId),
  workspaceName: raw.workspaceName,
  targetAccount: { id: toId(raw.targetAccount.id), name: raw.targetAccount.name },
  snapshot: raw.snapshot,
  reason: raw.reason,
  detail: raw.detail ?? undefined,
  status: raw.status,
  action: raw.action && raw.action !== 'DISMISS' ? raw.action : undefined,
  adminMemo: raw.adminMemo ?? undefined,
  createdAt: raw.createdAt,
  resolvedAt: raw.resolvedAt ?? undefined,
  targetExists: Boolean(raw.targetExists),
  escalation: raw.escalation ?? undefined,
  handledBy: raw.handledBy ?? undefined,
});

/* ── 알림 ── */

export interface RawNotificationItem {
  id: RawId;
  accountId: RawId;
  workspaceId?: RawId | null;
  type: string;
  category: NotificationCategory;
  priority: NotificationPriority;
  title: string;
  link: string;
  read: boolean;
  createdAt: string;
  groupKey?: string | null;
  count?: number | null;
  groupStartedAt?: string | null;
}

export const mapNotification = (raw: RawNotificationItem): AppNotification => ({
  id: toId(raw.id),
  accountId: toId(raw.accountId),
  workspaceId: toOptId(raw.workspaceId),
  type: raw.type as NotificationType,
  category: raw.category,
  priority: raw.priority,
  title: raw.title,
  link: raw.link,
  read: Boolean(raw.read),
  createdAt: raw.createdAt,
  groupKey: raw.groupKey ?? undefined,
  count: raw.count ?? undefined,
  groupStartedAt: raw.groupStartedAt ?? undefined,
});

export interface RawNotificationSettings {
  enabled: boolean;
  categories?: Partial<Record<NotificationCategory, boolean>> | null;
}

export const mapNotificationSettings = (raw: RawNotificationSettings): NotificationSettings => ({
  enabled: Boolean(raw.enabled),
  categories: {
    TEAM_BUILDING: raw.categories?.TEAM_BUILDING ?? true,
    KANBAN: raw.categories?.KANBAN ?? true,
    SCHEDULE: raw.categories?.SCHEDULE ?? true,
    ANNOUNCEMENT: raw.categories?.ANNOUNCEMENT ?? true,
    CHAT: raw.categories?.CHAT ?? true,
    MEMBERSHIP: raw.categories?.MEMBERSHIP ?? true,
  },
});

/* ── 칸반 상태 매핑 ── */

export interface RawKanbanTask {
  id: RawId;
  subject: string;
  content?: string | null;
  deadline?: string | null;
  kanbanListId: RawId;
  order?: number | null;
  isApproved?: boolean | null;
  approved?: boolean | null;
  completionRequested?: boolean | null;
  completionRequestMessage?: string | null;
  comments?: { id: RawId; comment: string; accountId: RawId; createdAt: string }[] | null;
  members?: { accountId: RawId }[] | null;
  createdAt?: string | null;
  updatedAt?: string | null;
}

export const inferTaskStatus = (task: RawKanbanTask, listName?: string): TaskStatus => {
  if (Boolean(task.isApproved ?? task.approved)) return 'DONE';
  if (Boolean(task.completionRequested)) return 'APPROVAL_PENDING';
  const normalized = (listName ?? '').trim().toLowerCase();
  if (normalized.includes('진행') || normalized.includes('progress') || normalized.includes('doing')) {
    return 'IN_PROGRESS';
  }
  if (normalized.includes('완료') || normalized.includes('done')) {
    return 'DONE';
  }
  return 'TODO';
};

export const mapKanbanTask = (raw: RawKanbanTask, teamId: string, listName?: string): KanbanTask => ({
  id: toId(raw.id),
  teamId,
  title: raw.subject,
  content: raw.content ?? undefined,
  deadline: raw.deadline ? raw.deadline.slice(0, 10) : undefined,
  status: inferTaskStatus(raw, listName),
  assigneeIds: (raw.members ?? []).map((m) => toId(m.accountId)),
  createdBy: raw.members?.[0] ? toId(raw.members[0].accountId) : '',
  createdAt: raw.createdAt ?? new Date().toISOString(),
  updatedAt: raw.updatedAt ?? raw.createdAt ?? new Date().toISOString(),
  completionRequestMessage: raw.completionRequestMessage ?? undefined,
  comments: (raw.comments ?? []).map((c) => ({
    id: toId(c.id),
    authorId: toId(c.accountId),
    content: c.comment,
    createdAt: c.createdAt,
  })),
});
