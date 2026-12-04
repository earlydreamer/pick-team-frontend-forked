import { describe, expect, it, vi } from 'vitest';
import { DataError } from '../ports';
import { createHttpDataSource, normalizeBaseUrl, type TokenStorage } from './index';

const createMemoryStorage = (): TokenStorage => {
  const store = new Map<string, string>();
  return {
    getItem: (k) => store.get(k) ?? null,
    setItem: (k, v) => {
      store.set(k, v);
    },
    removeItem: (k) => {
      store.delete(k);
    },
  };
};

const jsonResponse = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json' },
  });

const apiOk = (data: unknown, message = 'ok') => jsonResponse({ success: true, message, data });

describe('http data source', () => {
  it('baseUrl 끝 슬래시와 /api 접미사를 정규화한다', () => {
    expect(normalizeBaseUrl('')).toBe('');
    expect(normalizeBaseUrl('http://localhost:8081/')).toBe('http://localhost:8081');
    expect(normalizeBaseUrl('http://localhost:8081/api/')).toBe('http://localhost:8081');
    expect(normalizeBaseUrl('https://api.pickteam.dev/api')).toBe('https://api.pickteam.dev');
  });

  it('RFC 9457 extensions.errorCode(CARD_REQUIRED, GONE 등)와 네트워크 오류를 DataError로 매핑한다', async () => {
    const fetchMock = vi
      .fn<typeof fetch>()
      .mockResolvedValueOnce(
        jsonResponse(
          {
            status: 422,
            detail: '공개 PR 카드를 먼저 작성해 주세요.',
            extensions: { errorCode: 'CARD_REQUIRED' },
          },
          422,
        ),
      )
      .mockResolvedValueOnce(
        jsonResponse(
          {
            status: 410,
            detail: '만료된 초대 링크입니다.',
            extensions: { errorCode: 'GONE' },
          },
          410,
        ),
      )
      .mockRejectedValueOnce(new TypeError('Failed to fetch'));

    const storage = createMemoryStorage();
    storage.setItem('auth_token', 'tok-1');
    const ds = createHttpDataSource({ baseUrl: 'http://localhost:8080', fetchImpl: fetchMock, storage });

    await expect(ds.teamBuilding.apply('10', '20', '지원합니다')).rejects.toMatchObject({
      name: 'DataError',
      code: 'CARD_REQUIRED',
      message: '공개 PR 카드를 먼저 작성해 주세요.',
    });

    await expect(ds.invites.get('EXPIRED')).rejects.toMatchObject({
      name: 'DataError',
      code: 'GONE',
    });

    await expect(ds.cards.getMine()).rejects.toMatchObject({
      name: 'DataError',
      code: 'NETWORK',
    });
  });

  it('401 발생 시 refresh_token으로 토큰을 1회 갱신하고 원래 요청을 재시도한다', async () => {
    const fetchMock = vi
      .fn<typeof fetch>()
      .mockResolvedValueOnce(jsonResponse({ detail: 'expired' }, 401))
      .mockResolvedValueOnce(
        apiOk({
          accessToken: 'new-access',
          refreshToken: 'new-refresh',
        }),
      )
      .mockResolvedValueOnce(
        apiOk({
          desiredRole1: 'BACKEND',
          desiredRole2: 'INFRA',
          weeklyAvailableHours: 'H10_20',
          availableTimeSlots: ['EVENING'],
          hashtags: ['Spring'],
          preferWorkstyleOptions: ['ASYNC_FIRST'],
          dislikeWorkstyleOptions: [],
          cardVisible: true,
          consentGivenAt: '2026-12-01T10:00:00',
        }),
      );

    const storage = createMemoryStorage();
    storage.setItem('auth_token', 'old-access');
    storage.setItem('refresh_token', 'old-refresh');

    const ds = createHttpDataSource({ baseUrl: 'http://localhost:8080/api', fetchImpl: fetchMock, storage });
    const card = await ds.cards.getMine();

    expect(card.desiredRole1).toBe('BACKEND');
    expect(card.cardVisible).toBe(true);
    expect(storage.getItem('auth_token')).toBe('new-access');
    expect(storage.getItem('refresh_token')).toBe('new-refresh');

    expect(fetchMock).toHaveBeenCalledTimes(3);
    expect(fetchMock.mock.calls[1][0]).toBe('http://localhost:8080/api/auth/refresh');
    const retryHeaders = fetchMock.mock.calls[2][1]?.headers as Record<string, string>;
    expect(retryHeaders.Authorization).toBe('Bearer new-access');
  });

  it('로그인·약관 동의·PR 카드·멤버 카드 갤러리를 백엔드 계약에 맞게 변환한다', async () => {
    const fetchMock = vi.fn<typeof fetch>(async (url, init) => {
      const path = String(url);
      if (path.endsWith('/api/auth/login') && init?.method === 'POST') {
        return apiOk({
          accessToken: 'jwt-a',
          refreshToken: 'jwt-r',
          user: { id: 7, name: '김민수', email: 'ms@test.com', role: 'ADMIN' },
        });
      }
      if (path.endsWith('/api/policies/consent') && init?.method === 'GET') {
        return apiOk({ version: '2026-11-05', agreedAt: '2026-12-01T09:00:00' });
      }
      if (path.endsWith('/api/workspaces/10/cards') && (!init?.method || init.method === 'GET')) {
        return apiOk([
          {
            account: { id: 7, name: '김민수', email: 'ms@test.com', profileImageUrl: null },
            role: 'OWNER',
            teamId: 33,
            cardState: 'PUBLIC',
            card: {
              desiredRole1: 'BACKEND',
              desiredRole2: 'FULLSTACK',
              weeklyAvailableHours: 'H20_30',
              availableTimeSlots: ['EVENING', 'WEEKEND'],
              goalTemperature: 4,
              hashtags: ['Java'],
              preferWorkstyleOptions: ['STRUCTURED'],
              dislikeWorkstyleOptions: [],
              cardVisible: true,
            },
          },
        ]);
      }
      throw new Error(`unexpected ${init?.method ?? 'GET'} ${path}`);
    });

    const storage = createMemoryStorage();
    const ds = createHttpDataSource({ baseUrl: '', fetchImpl: fetchMock, storage });

    const account = await ds.session.signIn('ms@test.com', 'Password1!');
    expect(account).toEqual({
      id: '7',
      name: '김민수',
      email: 'ms@test.com',
      profileImageUrl: null,
      systemRole: 'ADMIN',
    });
    expect(storage.getItem('auth_token')).toBe('jwt-a');

    const consent = await ds.session.policyConsent();
    expect(consent).toEqual({ version: '2026-11-05', agreedAt: '2026-12-01T09:00:00' });

    const members = await ds.workspaces.listMembers('10');
    expect(members).toHaveLength(1);
    expect(members[0].teamId).toBe('33');
    expect(members[0].card.goalTemperature).toBe(4);
  });

  it('팀 빌딩 보드(Jackson boolean 필드 포함)·팀 상세·인박스를 도메인 모델로 정규화한다', async () => {
    const fetchMock = vi.fn<typeof fetch>(async (url) => {
      const path = String(url);
      if (path.endsWith('/api/workspaces/10/team-building/board')) {
        return apiOk({
          session: { id: 1, workspaceId: 10, status: 'OPEN', closesAt: '2026-12-20T18:00:00', teamCapacity: 4 },
          me: { participant: true, cardPublic: true, teamId: null, leader: false, sentPending: 1, receivedPending: 2 },
          teams: [
            {
              team: {
                id: 50,
                workspaceId: 10,
                name: '알파팀',
                leaderId: 11,
                memberIds: [11, 12],
                intro: '백엔드 구합니다',
                goalTemperature: 5,
                recruitRoles: [{ role: 'BACKEND', count: 1, note: 'Spring' }],
              },
              capacity: 4,
              openSeats: 2,
              pendingApplies: 1,
              myApplicationStatus: 'PENDING',
              fit: { score: 85, stars: 5, reasons: ['백엔드 희망, 팀에 필요한 역할'] },
            },
          ],
        });
      }
      if (path.endsWith('/api/workspaces/10/team-building/teams/50')) {
        return apiOk({
          summary: {
            team: { id: 50, workspaceId: 10, name: '알파팀', leaderId: 11, memberIds: [11], recruitRoles: [] },
            capacity: 4,
            openSeats: 3,
            pendingApplies: 1,
          },
          members: [],
          aggregate: { commonTimeSlots: ['EVENING'], averageTemperature: 4.5 },
          receivedApplications: [
            {
              id: 901,
              sessionId: 1,
              direction: 'APPLY',
              applicantId: 22,
              applicantName: '이서연',
              teamId: 50,
              teamName: '알파팀',
              message: '함께하고 싶어요',
              status: 'PENDING',
              createdAt: '2026-12-04T12:00:00',
            },
          ],
        });
      }
      throw new Error(`unexpected ${path}`);
    });

    const ds = createHttpDataSource({ baseUrl: '', fetchImpl: fetchMock, storage: createMemoryStorage() });

    const board = await ds.teamBuilding.getBoard('10');
    expect(board.session.id).toBe('1');
    expect(board.me.isParticipant).toBe(true);
    expect(board.me.isLeader).toBe(false);
    expect(board.teams[0].team.id).toBe('50');
    expect(board.teams[0].fit?.stars).toBe(5);

    const detail = await ds.teamBuilding.getTeamDetail('10', '50');
    expect(detail.team.name).toBe('알파팀');
    expect(detail.aggregate.commonTimeSlots).toEqual(['EVENING']);
    expect(detail.receivedApplications?.[0]).toMatchObject({
      application: { id: '901', applicantId: '22', teamId: '50', direction: 'APPLY' },
      team: { id: '50', name: '알파팀' },
      applicant: { id: '22', name: '이서연' },
    });
  });

  it('강사 대시보드·초대·워크스페이스 관리·신고·알림 엔드포인트를 정확히 호출한다', async () => {
    const calls: { url: string; method: string; body?: unknown }[] = [];
    const fetchMock = vi.fn<typeof fetch>(async (url, init) => {
      const u = String(url);
      const method = init?.method ?? 'GET';
      const body = init?.body ? JSON.parse(String(init.body)) : undefined;
      calls.push({ url: u, method, body });

      if (u.endsWith('/api/workspaces/10/dashboard')) {
        return apiOk({
          workspace: { name: 'KOSTA 295', memberCount: 20, capacity: 30 },
          cards: { participants: 18, written: 15, notWritten: 3 },
          teamBuilding: null,
          progress: [{ teamId: 50, teamName: '알파팀', completionRate: 75, pendingApprovals: 1 }],
          approvals: [
            {
              id: 300,
              teamId: 50,
              teamName: '알파팀',
              taskTitle: 'API 연결',
              requester: { id: 22, name: '이서연', email: 'sy@test.com' },
              requestedAt: '2026-12-04T10:00:00',
            },
          ],
          alerts: [{ kind: 'INACTIVE_TEAM', teamId: 51, teamName: '베타팀', days: 8 }],
        });
      }
      if (u.endsWith('/api/workspaces/10/dashboard/remind-cards')) {
        return apiOk({ count: 3 });
      }
      if (u.endsWith('/api/invites/SUMMER26/join')) {
        return apiOk({ workspaceId: 10, alreadyMember: false });
      }
      if (u.endsWith('/api/workspaces/10/admin/archive')) {
        return apiOk(null);
      }
      if (u.endsWith('/api/reports')) {
        return apiOk({
          id: 77,
          targetType: 'USER',
          targetId: 22,
          workspaceId: 10,
          workspaceName: 'KOSTA 295',
          targetAccount: { id: 22, name: '이서연' },
          snapshot: '사용자 이서연',
          reason: 'ABUSE',
          status: 'RECEIVED',
          createdAt: '2026-12-04T12:00:00',
          targetExists: true,
        });
      }
      if (u.endsWith('/api/notifications/unread-summary')) {
        return apiOk({ total: 4, byWorkspace: { 10: 2, 11: 2 } });
      }
      return apiOk(null);
    });

    const ds = createHttpDataSource({ baseUrl: '', fetchImpl: fetchMock, storage: createMemoryStorage() });

    const dash = await ds.dashboard.get('10');
    expect(dash.progress[0].teamId).toBe('50');
    expect(dash.approvals[0].id).toBe('300');
    expect(dash.alerts[0]).toEqual({ kind: 'INACTIVE_TEAM', teamId: '51', teamName: '베타팀', days: 8 });

    const reminded = await ds.dashboard.remindCardWriters('10');
    expect(reminded.count).toBe(3);

    const join = await ds.invites.join('SUMMER26', 'pass1234');
    expect(join).toEqual({ workspaceId: '10', alreadyMember: false });

    await ds.workspaceAdmin.setArchived('10', true);
    await ds.reports.submit({ targetType: 'USER', targetId: '22', workspaceId: '10', reason: 'ABUSE', detail: '욕설' });

    const summary = await ds.notifications.unreadSummary();
    expect(summary).toEqual({ total: 4, byWorkspace: { '10': 2, '11': 2 } });

    expect(calls.find((c) => c.url.endsWith('/api/reports'))?.body).toEqual({
      targetType: 'USER',
      targetId: 22,
      workspaceId: 10,
      reason: 'ABUSE',
      detail: '욕설',
    });
  });

  it('팀 스페이스 칸반 리스트·플래그를 4단계 상태로 매핑하고 완료 요청/승인을 호출한다', async () => {
    const fetchMock = vi.fn<typeof fetch>(async (url, init) => {
      const u = String(url);
      if (u.endsWith('/api/kanban/team/50')) {
        return apiOk({
          id: 5,
          teamId: 50,
          workspaceId: 10,
          kanbanLists: [
            {
              id: 101,
              kanbanId: 5,
              kanbanListName: '할 일',
              tasks: [{ id: 1, subject: '설계', kanbanListId: 101, isApproved: false, completionRequested: false, members: [{ accountId: 7 }] }],
            },
            {
              id: 102,
              kanbanId: 5,
              kanbanListName: '진행 중',
              tasks: [
                { id: 2, subject: '구현', kanbanListId: 102, isApproved: false, completionRequested: false },
                { id: 3, subject: '리뷰 요청', kanbanListId: 102, isApproved: false, completionRequested: true, completionRequestMessage: '확인 부탁해요' },
                { id: 4, subject: '배포 완료', kanbanListId: 102, isApproved: true, completionRequested: false },
              ],
            },
          ],
        });
      }
      if (u.endsWith('/api/kanban/cards/2/completion-request') && init?.method === 'POST') {
        return apiOk({ id: 2, subject: '구현', kanbanListId: 102, completionRequested: true });
      }
      throw new Error(`unexpected ${init?.method ?? 'GET'} ${u}`);
    });

    const ds = createHttpDataSource({ baseUrl: '', fetchImpl: fetchMock, storage: createMemoryStorage() });
    const tasks = await ds.teamSpace.listTasks('10', '50');
    expect(tasks.map((t) => [t.id, t.status])).toEqual([
      ['1', 'TODO'],
      ['2', 'IN_PROGRESS'],
      ['3', 'APPROVAL_PENDING'],
      ['4', 'DONE'],
    ]);

    await ds.teamSpace.transitionTask('10', '50', '2', 'request', '검토 부탁합니다');
    const reqCall = fetchMock.mock.calls.find(([url]) => String(url).endsWith('/api/kanban/cards/2/completion-request'));
    expect(reqCall).toBeDefined();
    expect(JSON.parse(String(reqCall?.[1]?.body))).toEqual({ message: '검토 부탁합니다' });

    await expect(ds.teamSpace.requestDelegation('10', '50', '8')).rejects.toBeInstanceOf(DataError);
  });
});
