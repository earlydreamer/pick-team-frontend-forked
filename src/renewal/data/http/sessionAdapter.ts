import type { Account } from '@/renewal/domain/workspace';
import type { LoginMethod, MyData } from '@/renewal/domain/account';
import type { OAuthProvider, SignUpInput } from '@/renewal/domain/auth';
import type { Agreements, PolicyConsent } from '@/renewal/domain/policy';
import { DataError, type AccountPort, type CardPort, type NotificationPort, type SessionPort, type WorkspacePort } from '../ports';
import type { HttpClient } from './client';
import { mapAccount, mapPolicyConsent, type RawAccountSummary, type RawPolicyConsent } from './mappers';

interface RawUserProfile extends RawAccountSummary {
  provider?: 'LOCAL' | 'GOOGLE' | 'KAKAO' | null;
}

interface RawJwtAuthResponse {
  accessToken?: string;
  refreshToken?: string;
  user?: RawUserProfile;
}

const mapLoginMethods = (provider?: string | null): LoginMethod[] => {
  if (provider === 'GOOGLE') return ['GOOGLE'];
  if (provider === 'KAKAO') return ['KAKAO'];
  return ['EMAIL'];
};

export const createSessionAdapter = (http: HttpClient): SessionPort => {
  const me = async (): Promise<Account | null> => {
    if (!http.getAccessToken()) return null;
    try {
      const profile = await http.api<RawUserProfile>('/api/users/me');
      return profile ? mapAccount(profile) : null;
    } catch (error) {
      if (error instanceof DataError && error.code === 'UNAUTHORIZED') {
        http.clearTokens();
        return null;
      }
      throw error;
    }
  };

  const signIn = async (email: string, password: string): Promise<Account> => {
    const res = await http.api<RawJwtAuthResponse>('/api/auth/login', {
      method: 'POST',
      body: { email, password },
      anonymous: true,
    });
    http.setTokens(res.accessToken, res.refreshToken);
    if (res.user) {
      return mapAccount(res.user);
    }
    const profile = await http.api<RawUserProfile>('/api/users/me');
    return mapAccount(profile);
  };

  const signOut = async (): Promise<void> => {
    try {
      if (http.getAccessToken()) {
        await http.api<void>('/api/auth/logout', { method: 'POST' });
      }
    } finally {
      http.clearTokens();
    }
  };

  const agreePolicies = async (agreements: Agreements): Promise<void> => {
    await http.api<RawPolicyConsent>('/api/policies/consent', {
      method: 'POST',
      body: {
        terms: agreements.terms,
        privacy: agreements.privacy,
        age: agreements.age,
      },
    });
  };

  return {
    me,
    signOut,
    signIn,

    async requestSignupCode(email: string): Promise<void> {
      await http.api<void>('/api/auth/email/request', {
        method: 'POST',
        body: { email },
        anonymous: true,
      });
    },

    async verifySignupCode(email: string, code: string): Promise<void> {
      const verified = await http.api<boolean>('/api/auth/email/verify', {
        method: 'POST',
        body: { email, verificationCode: code },
        anonymous: true,
      });
      if (verified === false) {
        throw new DataError('인증 코드가 올바르지 않아요.', 'INVALID');
      }
    },

    async signUp(input: SignUpInput): Promise<Account> {
      await http.api<void>('/api/users/register', {
        method: 'POST',
        body: {
          email: input.email,
          password: input.password,
          confirmPassword: input.password,
        },
        anonymous: true,
      });

      const account = await signIn(input.email, input.password);
      if (input.name.trim()) {
        await http.api<void>('/api/users/me', {
          method: 'PUT',
          body: { name: input.name.trim() },
        });
      }
      await agreePolicies(input.agreements);
      const updated = await http.api<RawUserProfile>('/api/users/me');
      return mapAccount(updated ?? { ...account, name: input.name.trim() || account.name });
    },

    async requestPasswordReset(email: string): Promise<void> {
      await http.api<void>('/api/auth/send-password-reset-email', {
        method: 'POST',
        body: { email },
        anonymous: true,
      });
    },

    async verifyResetCode(email: string, code: string): Promise<void> {
      const res = await http.api<{ valid?: boolean; message?: string }>('/api/auth/verify-reset-code', {
        method: 'POST',
        body: { email, resetCode: code },
        anonymous: true,
      });
      if (res && res.valid === false) {
        throw new DataError(res.message || '인증 코드가 올바르지 않아요.', 'INVALID');
      }
    },

    async resetPassword(email: string, code: string, newPassword: string): Promise<void> {
      await http.api<void>('/api/auth/reset-password', {
        method: 'POST',
        body: { email, resetCode: code, newPassword },
        anonymous: true,
      });
    },

    oauthStartUrl(provider: OAuthProvider): string {
      return `${http.baseUrl}/api/auth/oauth/${provider}/login`;
    },

    async oauthExchange(_provider: OAuthProvider, code: string): Promise<Account> {
      const res = await http.api<RawJwtAuthResponse>('/api/auth/oauth/exchange-token', {
        method: 'POST',
        body: { tempCode: code },
        anonymous: true,
      });
      http.setTokens(res.accessToken, res.refreshToken);
      if (res.user) {
        return mapAccount(res.user);
      }
      const profile = await http.api<RawUserProfile>('/api/users/me');
      return mapAccount(profile);
    },

    async updateProfileImage(file: File | null): Promise<Account> {
      if (file === null) {
        await http.api<void>('/api/users/me/profile-image', { method: 'DELETE' });
      } else {
        const formData = new FormData();
        formData.append('file', file);
        await http.api<string>('/api/users/me/profile-image', {
          method: 'POST',
          body: formData,
        });
      }
      const profile = await http.api<RawUserProfile>('/api/users/me');
      return mapAccount(profile);
    },

    async policyConsent(): Promise<PolicyConsent | null> {
      const res = await http.api<RawPolicyConsent | null>('/api/policies/consent');
      return mapPolicyConsent(res);
    },

    agreePolicies,
  };
};

export const createAccountAdapter = (
  http: HttpClient,
  deps: {
    session: SessionPort;
    cards: CardPort;
    workspaces: WorkspacePort;
    notifications: NotificationPort;
  },
): AccountPort => ({
  async myData(): Promise<MyData> {
    const [profile, card, workspaces, notificationSettings, policyConsent] = await Promise.all([
      http.api<RawUserProfile>('/api/users/me'),
      deps.cards.getMine(),
      deps.workspaces.listMine(),
      deps.notifications.getSettings(),
      deps.session.policyConsent(),
    ]);

    const deletionBlockers: string[] = [];
    for (const ws of workspaces) {
      if (ws.myRole === 'OWNER' && ws.memberCount > 1) {
        deletionBlockers.push(`'${ws.name}' 워크스페이스의 개설자 권한을 이양하거나 삭제해 주세요.`);
      }
    }

    return {
      account: mapAccount(profile),
      loginMethods: mapLoginMethods(profile.provider),
      card,
      workspaces: workspaces.map((ws) => ({
        id: ws.id,
        name: ws.name,
        role: ws.myRole,
      })),
      notificationSettings,
      policyConsent,
      deletionBlockers,
    };
  },

  async updateName(name: string): Promise<void> {
    await http.api<void>('/api/users/me', {
      method: 'PUT',
      body: { name: name.trim() },
    });
  },

  async changePassword(current: string, next: string): Promise<void> {
    await http.api<void>('/api/users/password', {
      method: 'PUT',
      body: { currentPassword: current, newPassword: next },
    });
  },

  async deleteAccount(_confirm: string): Promise<void> {
    await http.api<void>('/api/users', { method: 'DELETE' });
    http.clearTokens();
  },
});
