import {
  canAddMembers,
  canDeleteRoom,
  canLeaveRoom,
  canRenameRoom,
  searchMessages as filterMessages,
  type ChatMessage,
  type ChatRoom,
  type ChatRoomKind,
  type ChatRoomSummary,
  type VideoChannel,
} from '@/renewal/domain/chat';
import type { Account } from '@/renewal/domain/workspace';
import { DataError, type ChatPort, type ChatRoomDetail, type SessionPort, type VideoPort } from '../ports';
import type { HttpClient } from './client';
import { mapAccount, toId, toNumId, type RawAccountSummary, type RawId } from './mappers';

interface RawChatRoom {
  id: RawId;
  name?: string | null;
  type?: string | null;
  workspaceId: RawId;
  createdAt?: string | null;
  memberCount?: number;
}

interface RawChatMember {
  id: RawId;
  account: RawId;
  name: string;
  profileImageUrl?: string | null;
}

interface RawChatMessage {
  id: RawId;
  content: string;
  senderId?: RawId | null;
  chatRoomId: RawId;
  sentAt: string;
}

interface RawChatMessageList {
  messages?: RawChatMessage[] | null;
}

interface RawVideoChannel {
  id: RawId;
  name: string;
  teamId?: RawId | null;
}

interface RawVideoMember extends RawAccountSummary {
  userId?: RawId;
}

const mapRoomKind = (type?: string | null): ChatRoomKind => {
  const upper = (type ?? '').toUpperCase();
  if (upper === 'DM' || upper === 'DIRECT') return 'DM';
  if (upper === 'TEAM') return 'TEAM';
  return 'GROUP';
};

const mapMessage = (raw: RawChatMessage): ChatMessage => ({
  id: toId(raw.id),
  roomId: toId(raw.chatRoomId),
  authorId: raw.senderId !== null && raw.senderId !== undefined ? toId(raw.senderId) : undefined,
  content: raw.content,
  createdAt: raw.sentAt,
});

export const createChatAdapter = (
  http: HttpClient,
  deps: { session: SessionPort },
): ChatPort => {
  const mutedRooms = new Set<string>();

  const requireMe = async (): Promise<Account> => {
    const me = await deps.session.me();
    if (!me) throw new DataError('로그인이 필요해요.', 'UNAUTHORIZED');
    return me;
  };

  const fetchMembers = async (workspaceId: string, roomId: string): Promise<Account[]> => {
    const raw = await http.api<RawChatMember[]>(`/api/workspaces/${workspaceId}/chat-rooms/${roomId}/members`);
    return (raw ?? []).map((m) => ({
      id: toId(m.account),
      name: m.name ?? '',
      email: '',
      profileImageUrl: m.profileImageUrl ?? null,
    }));
  };

  const listMessages = async (workspaceId: string, roomId: string): Promise<ChatMessage[]> => {
    const res = await http.raw<RawChatMessageList>(
      `/api/workspaces/${workspaceId}/chat-rooms/${roomId}/messages`,
      { query: { page: 0, size: 100 } },
    );
    return (res?.messages ?? []).map(mapMessage);
  };

  return {
    async listRooms(workspaceId: string): Promise<ChatRoomSummary[]> {
      const me = await requireMe();
      const rawRooms = await http.api<RawChatRoom[]>(
        `/api/workspaces/${workspaceId}/chat-rooms/accounts/${me.id}`,
      );
      return Promise.all(
        (rawRooms ?? []).map(async (raw): Promise<ChatRoomSummary> => {
          const roomId = toId(raw.id);
          const members = await fetchMembers(workspaceId, roomId).catch(() => []);
          const room: ChatRoom = {
            id: roomId,
            workspaceId: toId(raw.workspaceId ?? workspaceId),
            kind: mapRoomKind(raw.type),
            title: raw.name ?? undefined,
            memberIds: members.map((m) => m.id),
            createdBy: members[0]?.id ?? me.id,
            createdAt: raw.createdAt ?? new Date().toISOString(),
          };
          return {
            room,
            title: raw.name || members.filter((m) => m.id !== me.id).map((m) => m.name).join(', ') || '채팅방',
            unread: 0,
            muted: mutedRooms.has(roomId),
          };
        }),
      );
    },

    async getRoom(workspaceId: string, roomId: string): Promise<ChatRoomDetail> {
      const [me, rooms, members] = await Promise.all([
        requireMe(),
        this.listRooms(workspaceId),
        fetchMembers(workspaceId, roomId),
      ]);
      const found = rooms.find((r) => r.room.id === roomId);
      if (!found) {
        throw new DataError('채팅방을 찾을 수 없어요.', 'NOT_FOUND');
      }
      const viewer = { accountId: me.id, isTeamLeader: false };
      return {
        room: found.room,
        title: found.title,
        members,
        muted: found.muted,
        permissions: {
          rename: canRenameRoom(found.room, viewer),
          addMembers: canAddMembers(found.room, viewer),
          leave: canLeaveRoom(found.room),
          delete: canDeleteRoom(found.room, viewer),
        },
      };
    },

    listMessages,

    async sendMessage(workspaceId: string, roomId: string, content: string): Promise<ChatMessage> {
      const me = await requireMe();
      const raw = await http.raw<RawChatMessage>(`/api/workspaces/${workspaceId}/chat-rooms/${roomId}/messages`, {
        method: 'POST',
        body: {
          senderId: toNumId(me.id),
          senderName: me.name,
          content,
        },
      });
      return mapMessage(raw);
    },

    async markRead(workspaceId: string, roomId: string): Promise<void> {
      await http.api<void>(`/api/workspaces/${workspaceId}/chat-rooms/${roomId}/last-read-refresh`, {
        method: 'PATCH',
      });
    },

    async searchMessages(workspaceId: string, roomId: string, keyword: string): Promise<ChatMessage[]> {
      const messages = await listMessages(workspaceId, roomId);
      return filterMessages(messages, keyword);
    },

    async createRoom(workspaceId: string, input: { title?: string; memberIds: string[] }): Promise<{ roomId: string }> {
      const isDm = input.memberIds.length === 1 && !input.title?.trim();
      const endpoint = isDm
        ? `/api/workspaces/${workspaceId}/chat-rooms/create-dm`
        : `/api/workspaces/${workspaceId}/chat-rooms/create`;
      const raw = await http.api<RawChatRoom>(endpoint, {
        method: 'POST',
        body: {
          workspaceId: toNumId(workspaceId),
          name: input.title?.trim() || '새 채팅방',
          type: isDm ? 'DM' : 'GROUP',
          chatMemberIdList: input.memberIds.map(toNumId),
        },
      });
      return { roomId: toId(raw.id) };
    },

    async openDm(workspaceId: string, accountId: string): Promise<{ roomId: string }> {
      const raw = await http.api<RawChatRoom>(`/api/workspaces/${workspaceId}/chat-rooms/create-dm`, {
        method: 'POST',
        body: {
          workspaceId: toNumId(workspaceId),
          name: 'DM',
          type: 'DM',
          chatMemberIdList: [toNumId(accountId)],
        },
      });
      return { roomId: toId(raw.id) };
    },

    async renameRoom(workspaceId: string, roomId: string, title: string): Promise<void> {
      await http.api<RawChatRoom>(`/api/workspaces/${workspaceId}/chat-rooms/${roomId}/updateTitle`, {
        method: 'PATCH',
        body: { name: title },
      });
    },

    async addMembers(workspaceId: string, roomId: string, memberIds: string[]): Promise<void> {
      for (const accountId of memberIds) {
        await http.api<void>(`/api/workspaces/${workspaceId}/chat-rooms/${roomId}/join`, {
          method: 'POST',
          body: { accountId: toNumId(accountId) },
        });
      }
    },

    async leaveRoom(workspaceId: string, roomId: string): Promise<void> {
      await http.api<void>(`/api/workspaces/${workspaceId}/chat-rooms/${roomId}/leave`, {
        method: 'PATCH',
      });
    },

    async deleteRoom(): Promise<void> {
      throw new DataError('채팅방 삭제 API는 아직 서버에서 준비 중이에요.', 'INVALID');
    },

    async setMuted(workspaceId: string, roomId: string, muted: boolean): Promise<void> {
      const suffix = muted ? 'disable' : 'enable';
      await http.api<void>(`/api/workspaces/${workspaceId}/chat-rooms/${roomId}/notification/${suffix}`, {
        method: 'PATCH',
      });
      if (muted) mutedRooms.add(roomId);
      else mutedRooms.delete(roomId);
    },
  };
};

export const createVideoAdapter = (
  http: HttpClient,
  deps: { session: SessionPort },
): VideoPort => ({
  async listChannels(workspaceId: string): Promise<VideoChannel[]> {
    const raw = await http.raw<RawVideoChannel[]>(`/api/workspaces/${workspaceId}/video-channels`);
    return (raw ?? []).map((ch) => ({
      id: toId(ch.id),
      workspaceId,
      teamId: ch.teamId !== null && ch.teamId !== undefined ? toId(ch.teamId) : '',
      name: ch.name,
    }));
  },

  async getChannel(workspaceId: string, channelId: string): Promise<{ channel: VideoChannel; participants: Account[] }> {
    const [rawChannel, rawMembers] = await Promise.all([
      http.raw<RawVideoChannel>(`/api/workspaces/${workspaceId}/video-channels/${channelId}`),
      http.raw<RawVideoMember[]>(`/api/workspaces/${workspaceId}/video-channels/${channelId}/video-members`).catch(() => []),
    ]);
    return {
      channel: {
        id: toId(rawChannel.id),
        workspaceId,
        teamId: rawChannel.teamId !== null && rawChannel.teamId !== undefined ? toId(rawChannel.teamId) : '',
        name: rawChannel.name,
      },
      participants: (rawMembers ?? []).map((m) =>
        mapAccount({
          id: m.userId ?? m.id,
          name: m.name,
          email: m.email,
          profileImageUrl: m.profileImageUrl,
        }),
      ),
    };
  },

  async join(workspaceId: string, channelId: string): Promise<void> {
    await http.raw<void>(`/api/workspaces/${workspaceId}/video-channels/${channelId}`, {
      method: 'POST',
    });
  },

  async leave(workspaceId: string, channelId: string): Promise<void> {
    const me = await deps.session.me();
    if (!me) throw new DataError('로그인이 필요해요.', 'UNAUTHORIZED');
    await http.raw<void>(`/api/workspaces/${workspaceId}/video-channels/${channelId}/video-members/${me.id}`, {
      method: 'DELETE',
    });
  },
});
