import { LOCAL_VISION_SERVER_URL } from '../cad/localVisionClient';

export type AuthUserRole = 'master' | 'user';
export type AccountStatus = 'pending' | 'approved' | 'rejected';

export interface AuthUser {
  id: string;
  nickname: string;
  role: AuthUserRole;
  status: AccountStatus;
}

export interface MasterMailItem {
  id: string;
  status: AccountStatus;
  createdAt: number;
  decidedAt: number | null;
  decidedBy: string | null;
}

export interface LeaderboardUser {
  id: string;
  role: AuthUserRole;
  onlineWins: number;
}

export function isMasterNickname(name?: string | null, role?: string | null): boolean {
  return role === 'master' || (name ?? '').trim().toUpperCase() === 'SATO';
}

export async function fetchUsersLeaderboard(): Promise<LeaderboardUser[]> {
  try {
    const res = await fetch(`${LOCAL_VISION_SERVER_URL}/api/users/leaderboard`);
    if (!res.ok) return [];
    const data = (await res.json()) as { users?: LeaderboardUser[] };
    return Array.isArray(data.users) ? data.users : [];
  } catch {
    return [];
  }
}

const TOKEN_STORAGE_KEY = 'battlebot_auth_token_v1';

export function loadSavedAuthToken(): string | null {
  try {
    return localStorage.getItem(TOKEN_STORAGE_KEY);
  } catch {
    return null;
  }
}

export function saveAuthToken(token: string | null): void {
  try {
    if (token) {
      localStorage.setItem(TOKEN_STORAGE_KEY, token);
    } else {
      localStorage.removeItem(TOKEN_STORAGE_KEY);
    }
  } catch {
    // ignore storage quota errors
  }
}

async function parseJsonError(res: Response, fallback: string): Promise<string> {
  try {
    const data = (await res.json()) as { detail?: string; message?: string };
    if (typeof data.detail === 'string' && data.detail.trim()) return data.detail;
    if (typeof data.message === 'string' && data.message.trim()) return data.message;
  } catch {
    // ignore parse failure
  }
  return fallback;
}

export async function registerAccount(
  id: string,
  password: string
): Promise<{ id: string; status: AccountStatus; message: string }> {
  const res = await fetch(`${LOCAL_VISION_SERVER_URL}/api/auth/register`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ id: id.trim(), password }),
  });
  if (!res.ok) {
    throw new Error(await parseJsonError(res, `계정 생성 신청 실패 (${res.status})`));
  }
  return (await res.json()) as { id: string; status: AccountStatus; message: string };
}

export async function loginAccount(
  id: string,
  password: string
): Promise<{ token: string; user: AuthUser; pendingCount: number }> {
  const res = await fetch(`${LOCAL_VISION_SERVER_URL}/api/auth/login`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ id: id.trim(), password }),
  });
  if (!res.ok) {
    throw new Error(await parseJsonError(res, `로그인 실패 (${res.status})`));
  }
  return (await res.json()) as { token: string; user: AuthUser; pendingCount: number };
}

export async function fetchCurrentUser(
  token: string
): Promise<{ user: AuthUser; pendingCount: number } | null> {
  try {
    const res = await fetch(`${LOCAL_VISION_SERVER_URL}/api/auth/me`, {
      headers: { Authorization: `Bearer ${token}` },
    });
    if (!res.ok) return null;
    const data = (await res.json()) as { user?: AuthUser; pendingCount?: number };
    if (!data.user) return null;
    return { user: data.user, pendingCount: Number(data.pendingCount || 0) };
  } catch {
    return null;
  }
}

export async function logoutAccount(token: string | null): Promise<void> {
  if (!token) return;
  try {
    await fetch(`${LOCAL_VISION_SERVER_URL}/api/auth/logout`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${token}` },
    });
  } catch {
    // ignore network error on logout
  }
}

export async function fetchMasterMail(
  token: string
): Promise<{ pendingCount: number; requests: MasterMailItem[] }> {
  const res = await fetch(`${LOCAL_VISION_SERVER_URL}/api/auth/admin/mail`, {
    headers: { Authorization: `Bearer ${token}` },
  });
  if (!res.ok) {
    throw new Error(await parseJsonError(res, `메일함 조회 실패 (${res.status})`));
  }
  const data = (await res.json()) as {
    pendingCount?: number;
    requests?: MasterMailItem[];
  };
  return {
    pendingCount: Number(data.pendingCount || 0),
    requests: Array.isArray(data.requests) ? data.requests : [],
  };
}

export async function decideSignupRequest(
  token: string,
  userId: string,
  decision: 'approve' | 'reject'
): Promise<{ userId: string; status: AccountStatus; pendingCount: number; message: string }> {
  const res = await fetch(`${LOCAL_VISION_SERVER_URL}/api/auth/admin/decision`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${token}`,
    },
    body: JSON.stringify({ userId, decision }),
  });
  if (!res.ok) {
    throw new Error(await parseJsonError(res, `승인 처리 실패 (${res.status})`));
  }
  return (await res.json()) as {
    userId: string;
    status: AccountStatus;
    pendingCount: number;
    message: string;
  };
}
