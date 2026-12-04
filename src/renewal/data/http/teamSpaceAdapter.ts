import type { Announcement } from '@/renewal/domain/announcement';
import type { AnnouncementInput, Post, PostInput, ScheduleInput, TeamAnnouncement } from '@/renewal/domain/collab';
import { progressOf, type KanbanTask, type TaskAction, type TaskInput } from '@/renewal/domain/kanban';
import type { Schedule, ScheduleType, TeamInfoInput, TeamOverview, TeamSpace } from '@/renewal/domain/teamSpace';
import type { Team } from '@/renewal/domain/teamBuilding';
import { isManager } from '@/renewal/domain/workspace';
import { DataError, type AnnouncementPort, type SessionPort, type TeamSpacePort, type WorkspacePort } from '../ports';
import type { HttpClient } from './client';
import { mapKanbanTask, toId, toNumId, toOptId, type RawId, type RawKanbanTask } from './mappers';

interface RawKanbanList {
  id: RawId;
  kanbanListName: string;
  kanbanId: RawId;
  tasks?: RawKanbanTask[] | null;
  order?: number | null;
}

interface RawKanban {
  id: RawId;
  teamId: RawId;
  workspaceId: RawId;
  kanbanLists?: RawKanbanList[] | null;
}

interface RawTeam {
  id: RawId;
  name: string;
  workspaceId: RawId;
  leader?: { id: RawId } | null;
  members?: { accountId?: RawId; id?: RawId; account?: { id: RawId } }[] | null;
  boardId?: RawId | null;
}

interface RawSchedule {
  id: RawId;
  title: string;
  startDate: string;
  endDate: string;
  scheduleDesc?: string | null;
  type: ScheduleType;
  creatorId: RawId;
  teamId: RawId;
}

interface RawPage<T> {
  content?: T[] | null;
}

interface RawPost {
  id: RawId;
  title: string;
  content: string;
  authorId: RawId;
  createdAt: string;
  updatedAt?: string | null;
  commentCount?: number;
}

interface RawPostComment {
  id: RawId;
  content: string;
  authorId: RawId;
  createdAt: string;
}

interface RawAnnouncement {
  id: RawId;
  title: string;
  content?: string | null;
  accountId?: RawId | null;
  accountName?: string | null;
  teamId?: RawId | null;
  teamName?: string | null;
  createdAt: string;
  updatedAt?: string | null;
}

interface RawAnnouncementPage {
  announcements?: RawAnnouncement[] | null;
}

const mapSchedule = (raw: RawSchedule): Schedule => ({
  id: toId(raw.id),
  teamId: toId(raw.teamId),
  title: raw.title,
  description: raw.scheduleDesc ?? undefined,
  type: raw.type,
  startAt: raw.startDate,
  endAt: raw.endDate,
  personal: false,
  createdBy: toId(raw.creatorId),
});

const mapAnnouncement = (raw: RawAnnouncement): Announcement => ({
  id: toId(raw.id),
  title: raw.title,
  authorName: raw.accountName ?? '작성자',
  teamName: raw.teamName ?? undefined,
  teamId: toOptId(raw.teamId),
  content: raw.content ?? undefined,
  authorId: toOptId(raw.accountId),
  createdAt: raw.createdAt,
  updatedAt: raw.updatedAt ?? undefined,
});

const mapTeamAnnouncement = (raw: RawAnnouncement, fallbackTeamId: string): TeamAnnouncement => ({
  id: toId(raw.id),
  teamId: raw.teamId !== null && raw.teamId !== undefined ? toId(raw.teamId) : fallbackTeamId,
  title: raw.title,
  content: raw.content ?? '',
  authorId: raw.accountId !== null && raw.accountId !== undefined ? toId(raw.accountId) : '',
  authorName: raw.accountName ?? '작성자',
  createdAt: raw.createdAt,
  updatedAt: raw.updatedAt ?? undefined,
});

const toLocalDateTime = (dateOrIso?: string): string | null => {
  if (!dateOrIso) return null;
  if (/^\d{4}-\d{2}-\d{2}$/.test(dateOrIso)) {
    return `${dateOrIso}T23:59:00`;
  }
  return dateOrIso.replace(/Z$/, '');
};

export const createAnnouncementAdapter = (http: HttpClient): AnnouncementPort => ({
  async listRecent(workspaceId: string, limit: number): Promise<Announcement[]> {
    const page = await http.api<RawAnnouncementPage>(`/api/workspaces/${workspaceId}/announcement`, {
      query: { page: 0, size: Math.max(limit, 5) },
    });
    return (page?.announcements ?? []).slice(0, limit).map(mapAnnouncement);
  },

  async listWorkspace(workspaceId: string): Promise<TeamAnnouncement[]> {
    const page = await http.api<RawAnnouncementPage>(`/api/workspaces/${workspaceId}/announcement`, {
      query: { page: 0, size: 100 },
    });
    return (page?.announcements ?? [])
      .filter((item) => item.teamId === null || item.teamId === undefined)
      .map((item) => mapTeamAnnouncement(item, ''));
  },

  async createWorkspace(workspaceId: string, input: AnnouncementInput): Promise<string> {
    const created = await http.api<RawAnnouncement>(`/api/workspaces/${workspaceId}/announcement`, {
      method: 'POST',
      body: { title: input.title, content: input.content, teamId: null },
    });
    return toId(created.id);
  },

  async updateWorkspace(workspaceId: string, announcementId: string, input: AnnouncementInput): Promise<void> {
    await http.api<RawAnnouncement>(`/api/workspaces/${workspaceId}/announcement/${announcementId}`, {
      method: 'PATCH',
      body: { title: input.title, content: input.content },
    });
  },

  async removeWorkspace(workspaceId: string, announcementId: string): Promise<void> {
    await http.api<void>(`/api/workspaces/${workspaceId}/announcement/${announcementId}`, {
      method: 'DELETE',
    });
  },
});

export const createTeamSpaceAdapter = (
  http: HttpClient,
  deps: {
    session: SessionPort;
    workspaces: WorkspacePort;
  },
): TeamSpacePort => {
  const confirmedRoleTeams = new Set<string>();

  const loadKanban = async (workspaceId: string, teamId: string): Promise<RawKanban> => {
    try {
      return await http.api<RawKanban>(`/api/kanban/team/${teamId}`);
    } catch (error) {
      if (error instanceof DataError && error.code === 'NOT_FOUND') {
        return http.api<RawKanban>('/api/kanban', {
          method: 'POST',
          body: { teamId: toNumId(teamId), workspaceId: toNumId(workspaceId), name: '칸반 보드', order: 0 },
        });
      }
      throw error;
    }
  };

  const ensureList = async (kanban: RawKanban, target: 'TODO' | 'IN_PROGRESS'): Promise<RawKanbanList> => {
    const lists = kanban.kanbanLists ?? [];
    if (target === 'IN_PROGRESS') {
      const existing = lists.find((l) => /진행|progress|doing/i.test(l.kanbanListName)) ?? lists[1];
      if (existing) return existing;
      return http.api<RawKanbanList>('/api/kanban/lists', {
        method: 'POST',
        body: { kanbanId: toNumId(toId(kanban.id)), kanbanListName: '진행 중', order: lists.length },
      });
    }
    const existing = lists.find((l) => /할\s*일|todo/i.test(l.kanbanListName)) ?? lists[0];
    if (existing) return existing;
    return http.api<RawKanbanList>('/api/kanban/lists', {
      method: 'POST',
      body: { kanbanId: toNumId(toId(kanban.id)), kanbanListName: '할 일', order: 0 },
    });
  };

  const listTasks = async (workspaceId: string, teamId: string): Promise<KanbanTask[]> => {
    const kanban = await loadKanban(workspaceId, teamId);
    const result: KanbanTask[] = [];
    for (const list of kanban.kanbanLists ?? []) {
      for (const task of list.tasks ?? []) {
        result.push(mapKanbanTask(task, teamId, list.kanbanListName));
      }
    }
    return result;
  };

  const listSchedules = async (_workspaceId: string, teamId: string): Promise<Schedule[]> => {
    const page = await http.raw<RawPage<RawSchedule>>(`/api/teams/${teamId}/schedules`, {
      query: { page: 0, size: 200 },
    });
    return (page?.content ?? []).map(mapSchedule);
  };

  const listAnnouncements = async (workspaceId: string, teamId: string): Promise<TeamAnnouncement[]> => {
    const page = await http.api<RawAnnouncementPage>(`/api/workspaces/${workspaceId}/announcement`, {
      query: { teamId, page: 0, size: 100 },
    });
    return (page?.announcements ?? []).map((item) => mapTeamAnnouncement(item, teamId));
  };

  const findTaskMeta = async (workspaceId: string, teamId: string, taskId: string) => {
    const kanban = await loadKanban(workspaceId, teamId);
    for (const list of kanban.kanbanLists ?? []) {
      const found = (list.tasks ?? []).find((t) => toId(t.id) === taskId);
      if (found) return { kanban, list, task: found };
    }
    throw new DataError('태스크를 찾을 수 없어요.', 'NOT_FOUND');
  };

  return {
    async get(workspaceId: string, teamId: string): Promise<TeamSpace> {
      const [me, rawTeam, allMembers] = await Promise.all([
        deps.session.me(),
        http.api<RawTeam>(`/api/teams/${teamId}`),
        deps.workspaces.listMembers(workspaceId),
      ]);

      const memberIds = (rawTeam.members ?? [])
        .map((m) => m.accountId ?? m.account?.id ?? m.id)
        .filter((id): id is RawId => id !== undefined && id !== null)
        .map(toId);
      const leaderId = rawTeam.leader?.id !== undefined ? toId(rawTeam.leader.id) : memberIds[0] ?? '';

      const team: Team = {
        id: toId(rawTeam.id),
        workspaceId: toId(rawTeam.workspaceId),
        name: rawTeam.name,
        leaderId,
        memberIds,
        recruitRoles: [],
      };

      const memberSet = new Set(memberIds);
      const members = allMembers.filter((m) => memberSet.has(m.account.id));
      const staff = allMembers.filter((m) => isManager(m.role)).map((m) => m.account);
      const myId = me?.id ?? '';
      const myWsMember = allMembers.find((m) => m.account.id === myId);
      const isMember = memberSet.has(myId);
      const isLeader = leaderId === myId;
      const isManagerViewer = !isMember && isManager(myWsMember?.role);

      if (!isMember && !isManagerViewer) {
        throw new DataError('팀 스페이스에 접근할 수 없어요.', 'NOT_FOUND');
      }

      return {
        team,
        members,
        staff,
        access: { isMember, isLeader, isManagerViewer },
      };
    },

    async overview(workspaceId: string, teamId: string): Promise<TeamOverview> {
      const [space, tasks] = await Promise.all([this.get(workspaceId, teamId), listTasks(workspaceId, teamId)]);
      const progress = progressOf(tasks);

      if (space.access.isManagerViewer) {
        return {
          progress,
          scheduleCount: 0,
          rolesConfirmed: confirmedRoleTeams.has(teamId),
        };
      }

      const [schedules, announcements] = await Promise.all([
        listSchedules(workspaceId, teamId).catch(() => []),
        listAnnouncements(workspaceId, teamId).catch(() => []),
      ]);

      const now = Date.now();
      const upcoming = schedules
        .filter((s) => new Date(s.endAt).getTime() >= now)
        .sort((a, b) => a.startAt.localeCompare(b.startAt))[0];
      const latest = announcements[0];

      return {
        progress,
        nextSchedule: upcoming ? { id: upcoming.id, title: upcoming.title, type: upcoming.type, startAt: upcoming.startAt } : undefined,
        latestAnnouncement: latest ? { id: latest.id, title: latest.title, createdAt: latest.createdAt } : undefined,
        scheduleCount: schedules.length,
        rolesConfirmed: confirmedRoleTeams.has(teamId),
      };
    },

    async confirmRoles(_workspaceId: string, teamId: string): Promise<void> {
      confirmedRoleTeams.add(teamId);
    },

    listTasks,

    async createTask(workspaceId: string, teamId: string, input: TaskInput): Promise<{ taskId: string }> {
      const kanban = await loadKanban(workspaceId, teamId);
      const todoList = await ensureList(kanban, 'TODO');
      const created = await http.api<RawKanbanTask>('/api/kanban/tasks', {
        method: 'POST',
        body: {
          subject: input.title,
          content: input.content ?? '',
          deadline: toLocalDateTime(input.deadline),
          kanbanListId: toNumId(toId(todoList.id)),
          order: (todoList.tasks ?? []).length,
          assigneeIds: input.assigneeIds.map(toNumId),
        },
      });
      return { taskId: toId(created.id) };
    },

    async updateTask(workspaceId: string, teamId: string, taskId: string, input: TaskInput): Promise<void> {
      const { list, task } = await findTaskMeta(workspaceId, teamId, taskId);
      await http.api<RawKanbanTask>(`/api/kanban/tasks/${taskId}`, {
        method: 'PUT',
        body: {
          subject: input.title,
          content: input.content ?? '',
          deadline: toLocalDateTime(input.deadline),
          kanbanListId: toNumId(toId(list.id)),
          order: task.order ?? 0,
          isApproved: Boolean(task.isApproved ?? task.approved),
          assigneeIds: input.assigneeIds.map(toNumId),
        },
      });
    },

    async transitionTask(workspaceId: string, teamId: string, taskId: string, action: TaskAction, note?: string): Promise<void> {
      if (action === 'request') {
        await http.api<RawKanbanTask>(`/api/kanban/cards/${taskId}/completion-request`, {
          method: 'POST',
          body: { message: note ?? '' },
        });
        return;
      }
      if (action === 'approve' || action === 'reject') {
        await http.api<RawKanbanTask>(`/api/kanban/cards/${taskId}/completion-approval`, {
          method: 'POST',
          body: { approved: action === 'approve', approvalMessage: note ?? '' },
        });
        return;
      }

      const { kanban, task } = await findTaskMeta(workspaceId, teamId, taskId);
      const targetList = await ensureList(kanban, action === 'back' ? 'TODO' : 'IN_PROGRESS');
      await http.api<RawKanbanTask>(`/api/kanban/tasks/${taskId}`, {
        method: 'PUT',
        body: {
          subject: task.subject,
          content: task.content ?? '',
          deadline: task.deadline ?? null,
          kanbanListId: toNumId(toId(targetList.id)),
          order: task.order ?? 0,
          isApproved: false,
          assigneeIds: (task.members ?? []).map((m) => toNumId(toId(m.accountId))),
        },
      });
    },

    async deleteTask(_workspaceId: string, _teamId: string, taskId: string): Promise<void> {
      await http.api<void>(`/api/kanban/tasks/${taskId}`, { method: 'DELETE' });
    },

    async addComment(_workspaceId: string, _teamId: string, taskId: string, content: string): Promise<void> {
      await http.api<void>(`/api/kanban/tasks/${taskId}/comments`, {
        method: 'POST',
        body: { comment: content, kanbanTaskId: toNumId(taskId) },
      });
    },

    listSchedules,

    async createSchedule(_workspaceId: string, teamId: string, input: ScheduleInput): Promise<{ scheduleId: string }> {
      const created = await http.raw<RawSchedule>(`/api/teams/${teamId}/schedules`, {
        method: 'POST',
        body: {
          title: input.title,
          startDate: toLocalDateTime(input.startAt),
          endDate: toLocalDateTime(input.endAt),
          scheduleDesc: input.description ?? '',
          type: input.type,
        },
      });
      return { scheduleId: toId(created.id) };
    },

    async updateSchedule(_workspaceId: string, teamId: string, scheduleId: string, input: ScheduleInput): Promise<void> {
      await http.raw<RawSchedule>(`/api/teams/${teamId}/schedules/${scheduleId}`, {
        method: 'PUT',
        body: {
          title: input.title,
          startDate: toLocalDateTime(input.startAt),
          endDate: toLocalDateTime(input.endAt),
          scheduleDesc: input.description ?? '',
          type: input.type,
        },
      });
    },

    async deleteSchedule(_workspaceId: string, teamId: string, scheduleId: string): Promise<void> {
      await http.raw<void>(`/api/teams/${teamId}/schedules/${scheduleId}`, { method: 'DELETE' });
    },

    async listPosts(_workspaceId: string, teamId: string): Promise<Post[]> {
      const page = await http.raw<RawPage<RawPost>>(`/api/teams/${teamId}/posts`, {
        query: { page: 0, size: 100 },
      });
      const items = page?.content ?? [];
      return Promise.all(
        items.map(async (raw): Promise<Post> => {
          let comments: RawPostComment[] = [];
          if ((raw.commentCount ?? 0) > 0) {
            const cPage = await http
              .raw<RawPage<RawPostComment>>(`/api/posts/${raw.id}/comments`, { query: { page: 0, size: 100 } })
              .catch(() => ({ content: [] }));
            comments = cPage?.content ?? [];
          }
          return {
            id: toId(raw.id),
            teamId,
            title: raw.title,
            content: raw.content,
            authorId: toId(raw.authorId),
            createdAt: raw.createdAt,
            updatedAt: raw.updatedAt ?? raw.createdAt,
            comments: comments.map((c) => ({
              id: toId(c.id),
              authorId: toId(c.authorId),
              content: c.content,
              createdAt: c.createdAt,
            })),
          };
        }),
      );
    },

    async createPost(_workspaceId: string, teamId: string, input: PostInput): Promise<{ postId: string }> {
      const board = await http.raw<{ id: RawId }>(`/api/teams/${teamId}/board`);
      const created = await http.raw<RawPost>(`/api/teams/${teamId}/posts`, {
        method: 'POST',
        body: { title: input.title, content: input.content, boardId: toNumId(toId(board.id)) },
      });
      return { postId: toId(created.id) };
    },

    async updatePost(_workspaceId: string, _teamId: string, postId: string, input: PostInput): Promise<void> {
      await http.raw<RawPost>(`/api/posts/${postId}`, {
        method: 'PATCH',
        body: { title: input.title, content: input.content },
      });
    },

    async deletePost(_workspaceId: string, _teamId: string, postId: string): Promise<void> {
      await http.raw<void>(`/api/posts/${postId}`, { method: 'DELETE' });
    },

    async addPostComment(_workspaceId: string, _teamId: string, postId: string, content: string): Promise<void> {
      await http.raw<RawPostComment>(`/api/posts/${postId}/comments`, {
        method: 'POST',
        body: { content },
      });
    },

    async deletePostComment(_workspaceId: string, _teamId: string, _postId: string, commentId: string): Promise<void> {
      await http.raw<void>(`/api/comments/${commentId}`, { method: 'DELETE' });
    },

    listAnnouncements,

    async createAnnouncement(workspaceId: string, teamId: string, input: AnnouncementInput): Promise<{ announcementId: string }> {
      const created = await http.api<RawAnnouncement>(`/api/workspaces/${workspaceId}/announcement`, {
        method: 'POST',
        body: { title: input.title, content: input.content, teamId: toNumId(teamId) },
      });
      return { announcementId: toId(created.id) };
    },

    async updateAnnouncement(workspaceId: string, _teamId: string, announcementId: string, input: AnnouncementInput): Promise<void> {
      await http.api<RawAnnouncement>(`/api/workspaces/${workspaceId}/announcement/${announcementId}`, {
        method: 'PATCH',
        body: { title: input.title, content: input.content },
      });
    },

    async deleteAnnouncement(workspaceId: string, _teamId: string, announcementId: string): Promise<void> {
      await http.api<void>(`/api/workspaces/${workspaceId}/announcement/${announcementId}`, { method: 'DELETE' });
    },

    async updateTeamInfo(_workspaceId: string, teamId: string, input: TeamInfoInput): Promise<void> {
      await http.api<void>(`/api/teams/${teamId}`, {
        method: 'PUT',
        body: { name: input.name },
      });
    },

    async requestDelegation(): Promise<void> {
      throw new DataError('팀장 위임 API는 아직 서버에서 준비 중이에요.', 'INVALID');
    },

    async cancelDelegation(): Promise<void> {
      throw new DataError('팀장 위임 취소 API는 아직 서버에서 준비 중이에요.', 'INVALID');
    },

    async respondDelegation(): Promise<void> {
      throw new DataError('팀장 위임 응답 API는 아직 서버에서 준비 중이에요.', 'INVALID');
    },

    async removeMember(): Promise<void> {
      throw new DataError('팀원 내보내기 API는 아직 서버에서 준비 중이에요.', 'INVALID');
    },

    async leaveTeam(_workspaceId: string, teamId: string): Promise<{ disbanded: boolean }> {
      await http.api<void>(`/api/teams/${teamId}/leave`, { method: 'POST' });
      return { disbanded: false };
    },

    async deleteTeam(_workspaceId: string, teamId: string, _confirmName: string): Promise<void> {
      await http.api<void>(`/api/teams/${teamId}`, { method: 'DELETE' });
    },
  };
};
