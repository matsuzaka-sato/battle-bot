import { LOCAL_VISION_SERVER_URL } from '../cad/localVisionClient';
import { compressThumbnail, GarageRobotEntry } from '../cad/garageStorage';
import { RobotCADBlueprint } from '../cad/types';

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
  onlineWins?: number;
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

export const MASTER_NEON_CLASS = 'master-neon-text';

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

export async function fetchMasterMail(token: string): Promise<{
  storageMode: 'postgres' | 'sqlite';
  pendingCount: number;
  pendingRequests: MasterMailItem[];
  approvedUsers: MasterMailItem[];
  requests: MasterMailItem[];
}> {
  const res = await fetch(`${LOCAL_VISION_SERVER_URL}/api/auth/admin/mail`, {
    headers: { Authorization: `Bearer ${token}` },
  });
  if (!res.ok) {
    throw new Error(await parseJsonError(res, `메일함 조회 실패 (${res.status})`));
  }
  const data = (await res.json()) as {
    storageMode?: 'postgres' | 'sqlite';
    pendingCount?: number;
    pendingRequests?: MasterMailItem[];
    approvedUsers?: MasterMailItem[];
    requests?: MasterMailItem[];
  };
  const pendingRequests = Array.isArray(data.pendingRequests) ? data.pendingRequests : [];
  const approvedUsers = Array.isArray(data.approvedUsers) ? data.approvedUsers : [];
  return {
    storageMode: data.storageMode === 'postgres' ? 'postgres' : 'sqlite',
    pendingCount: Number(data.pendingCount ?? pendingRequests.length),
    pendingRequests,
    approvedUsers,
    requests: Array.isArray(data.requests) ? data.requests : [...pendingRequests, ...approvedUsers],
  };
}

export async function exportUsersBackup(
  token: string,
  securityCode: string
): Promise<{ exportedAt: number; storageMode: string; users: unknown[] }> {
  const res = await fetch(`${LOCAL_VISION_SERVER_URL}/api/auth/admin/backup`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${token}`,
    },
    body: JSON.stringify({ securityCode: securityCode.trim() }),
  });
  if (!res.ok) {
    throw new Error(await parseJsonError(res, `백업 생성 실패 (${res.status})`));
  }
  return (await res.json()) as { exportedAt: number; storageMode: string; users: unknown[] };
}

export async function restoreUsersBackup(
  token: string,
  securityCode: string,
  users: unknown[]
): Promise<{ restoredCount: number; message: string }> {
  const res = await fetch(`${LOCAL_VISION_SERVER_URL}/api/auth/admin/restore`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${token}`,
    },
    body: JSON.stringify({ securityCode: securityCode.trim(), users }),
  });
  if (!res.ok) {
    throw new Error(await parseJsonError(res, `백업 복원 실패 (${res.status})`));
  }
  return (await res.json()) as { restoredCount: number; message: string };
}

export async function sendServerNotice(
  token: string,
  text: string
): Promise<{ deliveredTo: number }> {
  const res = await fetch(`${LOCAL_VISION_SERVER_URL}/api/admin/notice`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${token}`,
    },
    body: JSON.stringify({ text: text.trim() }),
  });
  if (!res.ok) {
    throw new Error(await parseJsonError(res, `서버 공지 전송 실패 (${res.status})`));
  }
  return (await res.json()) as { deliveredTo: number };
}

export async function fetchUserGarage(token: string): Promise<GarageRobotEntry[]> {
  try {
    const res = await fetch(`${LOCAL_VISION_SERVER_URL}/api/garage`, {
      headers: { Authorization: `Bearer ${token}` },
    });
    if (!res.ok) return [];
    const data = (await res.json()) as { robots?: GarageRobotEntry[] };
    return Array.isArray(data.robots) ? data.robots : [];
  } catch {
    return [];
  }
}

export async function saveUserGarageRobot(
  token: string,
  bp: RobotCADBlueprint
): Promise<GarageRobotEntry[]> {
  const thumb = await compressThumbnail(bp.sourceImageUrl);
  const compactBp: RobotCADBlueprint = {
    ...bp,
    sourceImageUrl: thumb,
  };
  const res = await fetch(`${LOCAL_VISION_SERVER_URL}/api/garage`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${token}`,
    },
    body: JSON.stringify({ blueprint: compactBp }),
  });
  if (!res.ok) {
    throw new Error(await parseJsonError(res, `차고지 저장 실패 (${res.status})`));
  }
  const data = (await res.json()) as { robots?: GarageRobotEntry[] };
  return Array.isArray(data.robots) ? data.robots : [];
}

export async function deleteUserGarageRobot(
  token: string,
  robotId: string
): Promise<GarageRobotEntry[]> {
  const res = await fetch(
    `${LOCAL_VISION_SERVER_URL}/api/garage/${encodeURIComponent(robotId)}`,
    {
      method: 'DELETE',
      headers: { Authorization: `Bearer ${token}` },
    }
  );
  if (!res.ok) {
    throw new Error(await parseJsonError(res, `차고지 삭제 실패 (${res.status})`));
  }
  const data = (await res.json()) as { robots?: GarageRobotEntry[] };
  return Array.isArray(data.robots) ? data.robots : [];
}

export async function verifyMasterSecurityCode(
  token: string,
  securityCode: string
): Promise<boolean> {
  const res = await fetch(`${LOCAL_VISION_SERVER_URL}/api/auth/admin/verify-code`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${token}`,
    },
    body: JSON.stringify({ securityCode: securityCode.trim() }),
  });
  if (!res.ok) {
    throw new Error(await parseJsonError(res, '보안 코드가 올바르지 않습니다.'));
  }
  return true;
}

export async function decideSignupRequest(
  token: string,
  userId: string,
  decision: 'approve' | 'reject',
  securityCode?: string
): Promise<{
  userId: string;
  status: AccountStatus;
  deleted?: boolean;
  pendingCount: number;
  message: string;
}> {
  const res = await fetch(`${LOCAL_VISION_SERVER_URL}/api/auth/admin/decision`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${token}`,
    },
    body: JSON.stringify({
      userId,
      decision,
      securityCode: securityCode ? securityCode.trim() : undefined,
    }),
  });
  if (!res.ok) {
    throw new Error(await parseJsonError(res, `승인 처리 실패 (${res.status})`));
  }
  return (await res.json()) as {
    userId: string;
    status: AccountStatus;
    deleted?: boolean;
    pendingCount: number;
    message: string;
  };
}

export async function updateApprovedUser(
  token: string,
  params: {
    userId: string;
    securityCode: string;
    newUserId?: string;
    newPassword?: string;
  }
): Promise<{ oldUserId: string; newUserId: string; message: string }> {
  const res = await fetch(`${LOCAL_VISION_SERVER_URL}/api/auth/admin/update-user`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${token}`,
    },
    body: JSON.stringify({
      userId: params.userId,
      securityCode: params.securityCode.trim(),
      newUserId: params.newUserId?.trim() || '',
      newPassword: params.newPassword || '',
    }),
  });
  if (!res.ok) {
    throw new Error(await parseJsonError(res, `유저 정보 변경 실패 (${res.status})`));
  }
  return (await res.json()) as { oldUserId: string; newUserId: string; message: string };
}
