import React, { useEffect, useState } from 'react';
import {
  AlertTriangle,
  Check,
  ChevronDown,
  ChevronUp,
  Clock,
  Database,
  Download,
  KeyRound,
  Lock,
  Mail,
  Megaphone,
  RefreshCw,
  Send,
  ShieldCheck,
  Trash2,
  Upload,
  UserCog,
  UserPlus,
  Users,
  X,
} from 'lucide-react';
import {
  AuthUser,
  decideSignupRequest,
  exportUsersBackup,
  fetchMasterMail,
  loginAccount,
  MasterMailItem,
  registerAccount,
  restoreUsersBackup,
  sendServerNotice,
  updateApprovedUser,
  verifyMasterSecurityCode,
} from '../auth/authClient';

interface AuthDialogModalProps {
  mode: 'login' | 'register';
  onClose: () => void;
  onSwitchMode: (mode: 'login' | 'register') => void;
  onLoginSuccess: (token: string, user: AuthUser, pendingCount: number) => void;
}

export const AuthDialogModal: React.FC<AuthDialogModalProps> = ({
  mode,
  onClose,
  onSwitchMode,
  onLoginSuccess,
}) => {
  const [userId, setUserId] = useState('');
  const [password, setPassword] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [successMsg, setSuccessMsg] = useState<string | null>(null);

  useEffect(() => {
    setErrorMsg(null);
    setSuccessMsg(null);
  }, [mode]);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMsg(null);
    setSuccessMsg(null);
    const trimmedId = userId.trim();
    if (!trimmedId || !password) {
      setErrorMsg('ID와 비밀번호를 모두 입력해 주세요.');
      return;
    }

    setSubmitting(true);
    try {
      if (mode === 'register') {
        const res = await registerAccount(trimmedId, password);
        setSuccessMsg(res.message);
        setPassword('');
      } else {
        const res = await loginAccount(trimmedId, password);
        onLoginSuccess(res.token, res.user, res.pendingCount);
        onClose();
      }
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : '요청 처리 중 오류가 발생했습니다.');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 bg-slate-950/75 backdrop-blur-sm flex items-center justify-center p-4"
      onClick={onClose}
    >
      <div
        className="w-full max-w-md bg-slate-900 border border-slate-700 rounded-2xl shadow-2xl overflow-hidden"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="px-5 py-4 border-b border-slate-800 flex items-center justify-between bg-slate-950/70">
          <div className="flex items-center gap-2">
            {mode === 'register' ? (
              <UserPlus className="w-4 h-4 text-sky-400" />
            ) : (
              <KeyRound className="w-4 h-4 text-emerald-400" />
            )}
            <h2 className="text-sm font-bold text-white">
              {mode === 'register' ? '회원가입 (계정 생성 신청)' : '로그인'}
            </h2>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="p-1 rounded-lg text-slate-400 hover:text-white hover:bg-slate-800 transition"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <form onSubmit={(e) => void handleSubmit(e)} className="p-5 space-y-4">
          {mode === 'register' && (
            <div className="px-3.5 py-2.5 rounded-xl bg-amber-950/70 border border-amber-500/70 flex items-center gap-2 text-xs font-bold text-amber-200">
              <AlertTriangle className="w-4 h-4 text-amber-400 shrink-0" />
              <span>개인정보 입력 금지, 그냥 놀이용임</span>
            </div>
          )}

          <div className="text-xs text-slate-400 leading-relaxed">
            {mode === 'register'
              ? '사용할 ID와 비밀번호를 입력해 계정 생성을 신청하세요. 마스터 관리자의 허가가 완료되면 로그인할 수 있으며, 닉네임은 ID로 자동 설정됩니다.'
              : '허가된 ID와 비밀번호로 로그인하세요. 로그인 시 게임 내 닉네임이 자동으로 ID로 설정됩니다.'}
          </div>

          <div className="space-y-1.5">
            <label className="text-xs font-semibold text-slate-300 block">ID</label>
            <input
              type="text"
              autoFocus
              value={userId}
              maxLength={20}
              onChange={(e) => setUserId(e.target.value)}
              placeholder="2~20자 ID (공백 불가)"
              className="w-full px-3.5 py-2.5 rounded-xl bg-slate-950 border border-slate-700 text-sm text-white placeholder-slate-500 focus:outline-none focus:border-sky-500"
            />
          </div>

          <div className="space-y-1.5">
            <label className="text-xs font-semibold text-slate-300 block">비밀번호</label>
            <input
              type="password"
              value={password}
              maxLength={64}
              onChange={(e) => setPassword(e.target.value)}
              placeholder="비밀번호 입력 (4자 이상)"
              className="w-full px-3.5 py-2.5 rounded-xl bg-slate-950 border border-slate-700 text-sm text-white placeholder-slate-500 focus:outline-none focus:border-sky-500"
            />
          </div>

          {errorMsg && (
            <div className="px-3.5 py-2.5 rounded-xl bg-rose-950/70 border border-rose-600/70 text-xs text-rose-200 font-semibold">
              {errorMsg}
            </div>
          )}

          {successMsg && (
            <div className="px-3.5 py-3 rounded-xl bg-emerald-950/70 border border-emerald-500/70 text-xs text-emerald-200 font-semibold space-y-2">
              <div>{successMsg}</div>
              <button
                type="button"
                onClick={() => onSwitchMode('login')}
                className="text-[11px] font-bold text-sky-300 hover:text-sky-200 underline"
              >
                로그인 화면으로 이동 →
              </button>
            </div>
          )}

          <button
            type="submit"
            disabled={submitting}
            className={`w-full py-2.5 rounded-xl text-sm font-bold text-white shadow-lg transition disabled:opacity-50 ${
              mode === 'register'
                ? 'bg-sky-600 hover:bg-sky-500'
                : 'bg-emerald-600 hover:bg-emerald-500'
            }`}
          >
            {submitting
              ? '처리 중...'
              : mode === 'register'
              ? '계정 생성 신청하기'
              : '로그인'}
          </button>

          <div className="pt-1 text-center text-xs text-slate-400">
            {mode === 'register' ? (
              <>
                이미 허가된 계정이 있나요?{' '}
                <button
                  type="button"
                  onClick={() => onSwitchMode('login')}
                  className="text-emerald-400 hover:text-emerald-300 font-semibold"
                >
                  로그인하기
                </button>
              </>
            ) : (
              <>
                아직 계정이 없나요?{' '}
                <button
                  type="button"
                  onClick={() => onSwitchMode('register')}
                  className="text-sky-400 hover:text-sky-300 font-semibold"
                >
                  회원가입 신청하기
                </button>
              </>
            )}
          </div>
        </form>
      </div>
    </div>
  );
};

interface MasterMailModalProps {
  token: string;
  onClose: () => void;
  onPendingCountChange: (count: number) => void;
}

export const MasterMailModal: React.FC<MasterMailModalProps> = ({
  token,
  onClose,
  onPendingCountChange,
}) => {
  const [activeSection, setActiveSection] = useState<'pending' | 'users'>('pending');
  const [storageMode, setStorageMode] = useState<'postgres' | 'sqlite'>('sqlite');
  const [pendingRequests, setPendingRequests] = useState<MasterMailItem[]>([]);
  const [approvedUsers, setApprovedUsers] = useState<MasterMailItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [feedback, setFeedback] = useState<string | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [backupCodeOpen, setBackupCodeOpen] = useState<'backup' | 'restore' | null>(null);
  const [backupCodeInput, setBackupCodeInput] = useState('');
  const [pendingRestoreUsers, setPendingRestoreUsers] = useState<unknown[] | null>(null);

  // Collapsible per-user popup state (collapsed by default; click user row to expand!)
  const [expandedUserId, setExpandedUserId] = useState<string | null>(null);
  const [unlockedUserId, setUnlockedUserId] = useState<string | null>(null);
  const [verifiedCode, setVerifiedCode] = useState('');
  const [codeDraft, setCodeDraft] = useState('');
  const [codeChecking, setCodeChecking] = useState(false);
  const [codeError, setCodeError] = useState<string | null>(null);

  // Edit form fields inside the unlocked user popup
  const [newIdDraft, setNewIdDraft] = useState('');
  const [newPasswordDraft, setNewPasswordDraft] = useState('');

  const loadMail = async () => {
    setLoading(true);
    setErrorMsg(null);
    try {
      const res = await fetchMasterMail(token);
      setStorageMode(res.storageMode);
      setPendingRequests(res.pendingRequests);
      setApprovedUsers(res.approvedUsers);
      onPendingCountChange(res.pendingCount);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : '메일함을 불러오지 못했습니다.');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    void loadMail();
  }, [token]);

  const handlePendingDecision = async (targetId: string, decision: 'approve' | 'reject') => {
    setBusyId(targetId);
    setFeedback(null);
    setErrorMsg(null);
    try {
      const res = await decideSignupRequest(token, targetId, decision);
      setFeedback(res.message);
      onPendingCountChange(res.pendingCount);
      await loadMail();
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : '처리 중 오류가 발생했습니다.');
    } finally {
      setBusyId(null);
    }
  };

  const toggleUserPopup = (userId: string) => {
    setCodeError(null);
    setFeedback(null);
    setErrorMsg(null);
    if (expandedUserId === userId) {
      // Collapse & re-lock
      setExpandedUserId(null);
      setUnlockedUserId(null);
      setVerifiedCode('');
      setCodeDraft('');
      setNewIdDraft('');
      setNewPasswordDraft('');
    } else {
      // Expand this user's popup (starts locked behind security code!)
      setExpandedUserId(userId);
      setUnlockedUserId(null);
      setVerifiedCode('');
      setCodeDraft('');
      setNewIdDraft(userId);
      setNewPasswordDraft('');
    }
  };

  const handleVerifyCode = async (userId: string) => {
    setCodeError(null);
    if (!codeDraft.trim()) {
      setCodeError('보안 코드를 입력해 주세요.');
      return;
    }
    setCodeChecking(true);
    try {
      await verifyMasterSecurityCode(token, codeDraft);
      setUnlockedUserId(userId);
      setVerifiedCode(codeDraft.trim());
      setNewIdDraft(userId);
      setNewPasswordDraft('');
    } catch (err) {
      setCodeError(err instanceof Error ? err.message : '보안 코드가 올바르지 않습니다.');
    } finally {
      setCodeChecking(false);
    }
  };

  const handleChangeUserId = async (userId: string) => {
    const nextId = newIdDraft.trim();
    if (!nextId || nextId === userId) {
      setErrorMsg('현재와 다른 새 ID를 입력해 주세요.');
      return;
    }
    setBusyId(userId);
    setFeedback(null);
    setErrorMsg(null);
    try {
      const res = await updateApprovedUser(token, {
        userId,
        securityCode: verifiedCode,
        newUserId: nextId,
      });
      setFeedback(res.message);
      setExpandedUserId(res.newUserId);
      setUnlockedUserId(res.newUserId);
      setNewIdDraft(res.newUserId);
      await loadMail();
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'ID 변경에 실패했습니다.');
    } finally {
      setBusyId(null);
    }
  };

  const handleChangeUserPassword = async (userId: string) => {
    if (newPasswordDraft.length < 4) {
      setErrorMsg('새 비밀번호는 4자 이상 입력해 주세요.');
      return;
    }
    setBusyId(userId);
    setFeedback(null);
    setErrorMsg(null);
    try {
      const res = await updateApprovedUser(token, {
        userId,
        securityCode: verifiedCode,
        newPassword: newPasswordDraft,
      });
      setFeedback(res.message);
      setNewPasswordDraft('');
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : '비밀번호 변경에 실패했습니다.');
    } finally {
      setBusyId(null);
    }
  };

  const handleRevokeApprovedUser = async (userId: string) => {
    setBusyId(userId);
    setFeedback(null);
    setErrorMsg(null);
    try {
      const res = await decideSignupRequest(token, userId, 'reject', verifiedCode);
      setFeedback(res.message);
      onPendingCountChange(res.pendingCount);
      setExpandedUserId(null);
      setUnlockedUserId(null);
      setVerifiedCode('');
      setCodeDraft('');
      await loadMail();
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : '유저 비허가 처리에 실패했습니다.');
    } finally {
      setBusyId(null);
    }
  };

  const handleBackupConfirm = async () => {
    setErrorMsg(null);
    setFeedback(null);
    const code = backupCodeInput.trim();
    if (!code) {
      setErrorMsg('보안 코드를 입력해 주세요.');
      return;
    }
    try {
      if (backupCodeOpen === 'backup') {
        const data = await exportUsersBackup(token, code);
        const blob = new Blob([JSON.stringify(data, null, 2)], { type: 'application/json' });
        const url = URL.createObjectURL(blob);
        const a = document.createElement('a');
        a.href = url;
        a.download = `battlebot-users-backup-${new Date().toISOString().slice(0, 10)}.json`;
        a.click();
        URL.revokeObjectURL(url);
        setFeedback(`총 ${data.users.length}개 계정 백업 파일이 다운로드되었습니다.`);
      } else if (backupCodeOpen === 'restore' && pendingRestoreUsers) {
        const res = await restoreUsersBackup(token, code, pendingRestoreUsers);
        setFeedback(res.message);
        await loadMail();
      }
      setBackupCodeOpen(null);
      setBackupCodeInput('');
      setPendingRestoreUsers(null);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : '백업/복원 처리에 실패했습니다.');
    }
  };

  const handleRestoreFileChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    setErrorMsg(null);
    try {
      const text = await file.text();
      const parsed = JSON.parse(text) as { users?: unknown[] };
      if (!Array.isArray(parsed.users)) {
        throw new Error('올바른 유저 백업 JSON 파일이 아닙니다.');
      }
      setPendingRestoreUsers(parsed.users);
      setBackupCodeInput('');
      setBackupCodeOpen('restore');
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : '백업 파일을 읽을 수 없습니다.');
    }
  };

  const formatTime = (ms: number) => {
    try {
      return new Date(ms).toLocaleString('ko-KR', {
        month: '2-digit',
        day: '2-digit',
        hour: '2-digit',
        minute: '2-digit',
      });
    } catch {
      return '';
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 bg-slate-950/75 backdrop-blur-sm flex items-center justify-center p-4"
      onClick={onClose}
    >
      <div
        className="w-full max-w-2xl max-h-[84vh] bg-slate-900 border border-pink-500/50 rounded-2xl shadow-2xl flex flex-col overflow-hidden"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Header */}
        <div className="px-5 py-3.5 border-b border-slate-800 bg-slate-950/80 flex items-center justify-between">
          <div className="flex items-center gap-2.5">
            <div className="w-8 h-8 rounded-xl bg-pink-500/20 border border-pink-400/50 flex items-center justify-center">
              <Mail className="w-4 h-4 text-pink-300" />
            </div>
            <div>
              <h2 className="text-sm font-bold text-white flex items-center gap-2 flex-wrap">
                마스터 메일함 · 유저 관리
                <span className="text-[10px] font-mono px-2 py-0.5 rounded-full bg-pink-500/20 border border-pink-400/50 text-pink-300">
                  MASTER · SATO
                </span>
                <span
                  className={`inline-flex items-center gap-1 text-[10px] font-mono px-2 py-0.5 rounded-full border ${
                    storageMode === 'postgres'
                      ? 'bg-emerald-950/80 border-emerald-500/60 text-emerald-300'
                      : 'bg-sky-950/80 border-sky-500/50 text-sky-300'
                  }`}
                >
                  <Database className="w-3 h-3" />
                  {storageMode === 'postgres'
                    ? '영구 클라우드 DB (PostgreSQL)'
                    : '로컬 영구 DB (SQLite WAL)'}
                </span>
              </h2>
              <p className="text-[11px] text-slate-400">
                허가된 계정은 유저 목록으로 이동하며, 비허가 시 목록에서 즉시 삭제됩니다.
              </p>
            </div>
          </div>

          <div className="flex items-center gap-1.5">
            <button
              type="button"
              onClick={() => void loadMail()}
              className="flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-slate-800 hover:bg-slate-700 border border-slate-700 text-xs font-semibold text-slate-200 transition"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
              새로고침
            </button>
            <button
              type="button"
              onClick={onClose}
              className="p-1.5 rounded-lg text-slate-400 hover:text-white hover:bg-slate-800 transition"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        </div>

        {/* 2 Primary Sections: 가입 신청 (메일함) | 유저 목록 */}
        <div className="px-5 py-2.5 border-b border-slate-800 bg-slate-900/90 flex items-center gap-2">
          <button
            type="button"
            onClick={() => setActiveSection('pending')}
            className={`px-3.5 py-1.5 rounded-xl text-xs font-bold border flex items-center gap-1.5 transition ${
              activeSection === 'pending'
                ? 'bg-amber-600 border-amber-400 text-white shadow'
                : 'bg-slate-950 border-slate-800 text-slate-400 hover:text-slate-200'
            }`}
          >
            <Mail className="w-3.5 h-3.5" />
            가입 신청
            <span className="px-1.5 py-0.2 rounded-full bg-slate-950/60 text-[10px] font-mono">
              {pendingRequests.length}
            </span>
          </button>

          <button
            type="button"
            onClick={() => setActiveSection('users')}
            className={`px-3.5 py-1.5 rounded-xl text-xs font-bold border flex items-center gap-1.5 transition ${
              activeSection === 'users'
                ? 'bg-pink-600 border-pink-400 text-white shadow'
                : 'bg-slate-950 border-slate-800 text-slate-400 hover:text-slate-200'
            }`}
          >
            <Users className="w-3.5 h-3.5" />
            유저
            <span className="px-1.5 py-0.2 rounded-full bg-slate-950/60 text-[10px] font-mono">
              {approvedUsers.length}
            </span>
          </button>
        </div>

        {/* Feedback / Error Banner */}
        {(feedback || errorMsg) && (
          <div className="px-5 pt-3 space-y-1.5">
            {feedback && (
              <div className="px-3.5 py-2 rounded-xl bg-emerald-950/70 border border-emerald-500/60 text-xs text-emerald-200 font-semibold">
                {feedback}
              </div>
            )}
            {errorMsg && (
              <div className="px-3.5 py-2 rounded-xl bg-rose-950/70 border border-rose-500/60 text-xs text-rose-200 font-semibold">
                {errorMsg}
              </div>
            )}
          </div>
        )}

        {/* Content List */}
        <div className="flex-1 overflow-y-auto p-5 space-y-2.5">
          {activeSection === 'pending' ? (
            pendingRequests.length === 0 ? (
              <div className="py-12 text-center text-xs text-slate-500 bg-slate-950/60 rounded-xl border border-dashed border-slate-800">
                현재 대기 중인 가입 신청 메일이 없습니다.
              </div>
            ) : (
              pendingRequests.map((item) => {
                const isBusy = busyId === item.id;
                return (
                  <div
                    key={item.id}
                    className="p-3.5 rounded-xl border bg-slate-950 border-amber-500/40 flex items-center justify-between gap-3"
                  >
                    <div className="min-w-0 space-y-1">
                      <div className="flex items-center gap-2 flex-wrap">
                        <span className="text-sm font-bold text-white font-mono">
                          {item.id}
                        </span>
                        <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-amber-500/20 border border-amber-500/50 text-amber-300 text-[10px] font-bold">
                          <Clock className="w-3 h-3" />
                          승인 대기
                        </span>
                      </div>
                      <div className="text-[11px] text-slate-400">
                        가입 신청 도착: {formatTime(item.createdAt)}
                      </div>
                    </div>

                    <div className="flex items-center gap-1.5 shrink-0">
                      <button
                        type="button"
                        disabled={isBusy}
                        onClick={() => void handlePendingDecision(item.id, 'approve')}
                        className="px-3 py-1.5 rounded-lg text-xs font-bold flex items-center gap-1 bg-emerald-600 hover:bg-emerald-500 disabled:opacity-50 text-white shadow transition"
                      >
                        <Check className="w-3.5 h-3.5" />
                        허가
                      </button>
                      <button
                        type="button"
                        disabled={isBusy}
                        onClick={() => void handlePendingDecision(item.id, 'reject')}
                        className="px-3 py-1.5 rounded-lg text-xs font-bold flex items-center gap-1 bg-rose-600 hover:bg-rose-500 disabled:opacity-50 text-white shadow transition"
                      >
                        <X className="w-3.5 h-3.5" />
                        비허가
                      </button>
                    </div>
                  </div>
                );
              })
            )
          ) : approvedUsers.length === 0 ? (
            <div className="py-12 text-center text-xs text-slate-500 bg-slate-950/60 rounded-xl border border-dashed border-slate-800">
              아직 허가된 유저가 없습니다. 가입 신청 탭에서 유저를 허가하면 이곳으로 이동합니다.
            </div>
          ) : (
            approvedUsers.map((item) => {
              const isExpanded = expandedUserId === item.id;
              const isUnlocked = unlockedUserId === item.id;
              const isBusy = busyId === item.id;

              return (
                <div
                  key={item.id}
                  className={`rounded-xl border transition overflow-hidden ${
                    isExpanded
                      ? 'bg-slate-950 border-pink-500/60 shadow-lg'
                      : 'bg-slate-950/80 border-slate-800 hover:border-slate-600'
                  }`}
                >
                  {/* Collapsed Header Row (Click to toggle popup!) */}
                  <button
                    type="button"
                    onClick={() => toggleUserPopup(item.id)}
                    className="w-full px-4 py-3 flex items-center justify-between gap-3 text-left"
                  >
                    <div className="min-w-0 space-y-0.5">
                      <div className="flex items-center gap-2 flex-wrap">
                        <span className="text-sm font-bold text-white font-mono">
                          {item.id}
                        </span>
                        <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-emerald-500/15 border border-emerald-500/40 text-emerald-300 text-[10px] font-bold">
                          <ShieldCheck className="w-3 h-3" />
                          허가된 유저
                        </span>
                        <span className="text-[11px] font-mono text-amber-300 font-bold">
                          {item.onlineWins ?? 0}승
                        </span>
                      </div>
                      <div className="text-[10px] text-slate-500">
                        승인: {formatTime(item.decidedAt ?? item.createdAt)} · 클릭하여 관리 팝업 열기
                      </div>
                    </div>

                    <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-slate-900 border border-slate-700 text-[11px] font-semibold text-slate-300 shrink-0">
                      <UserCog className="w-3.5 h-3.5 text-pink-400" />
                      {isExpanded ? '접기' : '관리'}
                      {isExpanded ? (
                        <ChevronUp className="w-3.5 h-3.5" />
                      ) : (
                        <ChevronDown className="w-3.5 h-3.5" />
                      )}
                    </span>
                  </button>

                  {/* Collapsible Popup Panel (Hidden until clicked!) */}
                  {isExpanded && (
                    <div className="px-4 pb-4 pt-3 border-t border-slate-800/90 bg-slate-900/70 space-y-3">
                      {!isUnlocked ? (
                        /* Step 1: Master Security Code Gate */
                        <div className="space-y-2.5">
                          <div className="flex items-center gap-1.5 text-xs font-bold text-amber-300">
                            <Lock className="w-3.5 h-3.5" />
                            보안 코드 인증 (비허가 · ID/비밀번호 변경)
                          </div>
                          <div className="flex items-center gap-2">
                            <input
                              type="password"
                              value={codeDraft}
                              onChange={(e) => setCodeDraft(e.target.value)}
                              onKeyDown={(e) => {
                                if (e.key === 'Enter') {
                                  e.preventDefault();
                                  void handleVerifyCode(item.id);
                                }
                              }}
                              placeholder="마스터 보안 코드 입력..."
                              className="flex-1 px-3 py-2 rounded-xl bg-slate-950 border border-slate-700 text-xs text-white placeholder-slate-500 focus:outline-none focus:border-pink-500"
                            />
                            <button
                              type="button"
                              disabled={codeChecking}
                              onClick={() => void handleVerifyCode(item.id)}
                              className="px-4 py-2 rounded-xl bg-pink-600 hover:bg-pink-500 disabled:opacity-50 text-white text-xs font-bold shadow transition"
                            >
                              {codeChecking ? '확인 중...' : '보안 코드 확인'}
                            </button>
                          </div>
                          {codeError && (
                            <div className="text-[11px] font-semibold text-rose-300">
                              {codeError}
                            </div>
                          )}
                        </div>
                      ) : (
                        /* Step 2: Unlocked User Controls (ID Change + Password Change + Revoke/Delete) */
                        <div className="space-y-3">
                          <div className="flex items-center justify-between text-[11px]">
                            <span className="font-bold text-emerald-300 flex items-center gap-1">
                              <ShieldCheck className="w-3.5 h-3.5" />
                              보안 코드 인증 완료 — [{item.id}] 계정 관리
                            </span>
                          </div>

                          {/* Change ID */}
                          <div className="space-y-1">
                            <label className="text-[11px] font-semibold text-slate-300 block">
                              아이디(닉네임) 변경
                            </label>
                            <div className="flex items-center gap-2">
                              <input
                                type="text"
                                value={newIdDraft}
                                maxLength={20}
                                onChange={(e) => setNewIdDraft(e.target.value)}
                                placeholder="새 ID (2~20자)"
                                className="flex-1 px-3 py-1.5 rounded-lg bg-slate-950 border border-slate-700 text-xs text-white focus:outline-none focus:border-sky-500"
                              />
                              <button
                                type="button"
                                disabled={isBusy}
                                onClick={() => void handleChangeUserId(item.id)}
                                className="px-3 py-1.5 rounded-lg bg-sky-600 hover:bg-sky-500 disabled:opacity-50 text-white text-xs font-bold transition shrink-0"
                              >
                                ID 변경
                              </button>
                            </div>
                          </div>

                          {/* Change Password */}
                          <div className="space-y-1">
                            <label className="text-[11px] font-semibold text-slate-300 block">
                              비밀번호 변경
                            </label>
                            <div className="flex items-center gap-2">
                              <input
                                type="password"
                                value={newPasswordDraft}
                                maxLength={64}
                                onChange={(e) => setNewPasswordDraft(e.target.value)}
                                placeholder="새 비밀번호 (4자 이상)"
                                className="flex-1 px-3 py-1.5 rounded-lg bg-slate-950 border border-slate-700 text-xs text-white focus:outline-none focus:border-indigo-500"
                              />
                              <button
                                type="button"
                                disabled={isBusy}
                                onClick={() => void handleChangeUserPassword(item.id)}
                                className="px-3 py-1.5 rounded-lg bg-indigo-600 hover:bg-indigo-500 disabled:opacity-50 text-white text-xs font-bold transition shrink-0"
                              >
                                비밀번호 변경
                              </button>
                            </div>
                          </div>

                          {/* Revoke / Delete User */}
                          <div className="pt-2 border-t border-slate-800 flex items-center justify-between gap-2">
                            <span className="text-[11px] text-slate-400">
                              비허가 시 유저가 목록에서 삭제되고 즉시 로그인할 수 없게 됩니다.
                            </span>
                            <button
                              type="button"
                              disabled={isBusy}
                              onClick={() => void handleRevokeApprovedUser(item.id)}
                              className="px-3 py-1.5 rounded-lg bg-rose-600 hover:bg-rose-500 disabled:opacity-50 text-white text-xs font-bold flex items-center gap-1 transition shrink-0"
                            >
                              <Trash2 className="w-3.5 h-3.5" />
                              비허가
                            </button>
                          </div>
                        </div>
                      )}
                    </div>
                  )}
                </div>
              );
            })
          )}
        </div>

        {/* Footer: Persistent DB Backup / Restore (Master + Security Code Gated) */}
        <div className="px-5 py-2.5 border-t border-slate-800 bg-slate-950/80 space-y-2 shrink-0">
          <div className="flex items-center justify-between gap-2 flex-wrap">
            <span className="text-[11px] text-slate-400">
              {storageMode === 'postgres'
                ? '모든 가입 계정과 승리수는 영구 PostgreSQL DB에 자동 저장됩니다.'
                : '로컬 SQLite에 영구 저장 중 · 필요 시 JSON 백업/복원이 가능합니다.'}
            </span>
            <div className="flex items-center gap-1.5">
              <button
                type="button"
                onClick={() => {
                  setBackupCodeInput('');
                  setBackupCodeOpen('backup');
                }}
                className="px-2.5 py-1 rounded-lg bg-slate-800 hover:bg-slate-700 border border-slate-700 text-[11px] font-semibold text-slate-200 flex items-center gap-1 transition"
              >
                <Download className="w-3 h-3 text-emerald-400" />
                계정 백업 (.json)
              </button>
              <label className="px-2.5 py-1 rounded-lg bg-slate-800 hover:bg-slate-700 border border-slate-700 text-[11px] font-semibold text-slate-200 flex items-center gap-1 cursor-pointer transition">
                <Upload className="w-3 h-3 text-sky-400" />
                백업 복원
                <input
                  type="file"
                  accept="application/json,.json"
                  onChange={(e) => void handleRestoreFileChange(e)}
                  className="hidden"
                />
              </label>
            </div>
          </div>

          {backupCodeOpen && (
            <div className="flex items-center gap-2 pt-1">
              <input
                type="password"
                value={backupCodeInput}
                onChange={(e) => setBackupCodeInput(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter') {
                    e.preventDefault();
                    void handleBackupConfirm();
                  }
                }}
                placeholder={
                  backupCodeOpen === 'backup'
                    ? '백업 다운로드용 마스터 보안 코드 입력...'
                    : `복원(${pendingRestoreUsers?.length ?? 0}명)용 마스터 보안 코드 입력...`
                }
                className="flex-1 px-3 py-1.5 rounded-lg bg-slate-900 border border-pink-500/50 text-xs text-white focus:outline-none"
              />
              <button
                type="button"
                onClick={() => void handleBackupConfirm()}
                className="px-3 py-1.5 rounded-lg bg-pink-600 hover:bg-pink-500 text-white text-xs font-bold transition"
              >
                확인
              </button>
              <button
                type="button"
                onClick={() => {
                  setBackupCodeOpen(null);
                  setPendingRestoreUsers(null);
                }}
                className="px-2.5 py-1.5 rounded-lg bg-slate-800 hover:bg-slate-700 text-slate-300 text-xs font-semibold transition"
              >
                취소
              </button>
            </div>
          )}
        </div>
      </div>
    </div>
  );
};

interface ServerNoticeModalProps {
  token: string;
  history: { id: string; text: string; ts: number; deliveredTo: number }[];
  onSent: (item: { id: string; text: string; ts: number; deliveredTo: number }) => void;
  onClose: () => void;
}

export const ServerNoticeModal: React.FC<ServerNoticeModalProps> = ({
  token,
  history,
  onSent,
  onClose,
}) => {
  const [draft, setDraft] = useState('');
  const [sending, setSending] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const handleSend = async (e: React.FormEvent) => {
    e.preventDefault();
    const text = draft.trim();
    if (!text) return;
    setSending(true);
    setErrorMsg(null);
    try {
      const res = await sendServerNotice(token, text);
      onSent({
        id: `${Date.now()}`,
        text,
        ts: Date.now(),
        deliveredTo: res.deliveredTo,
      });
      setDraft('');
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : '공지 전송에 실패했습니다.');
    } finally {
      setSending(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 bg-slate-950/75 backdrop-blur-sm flex items-center justify-center p-4"
      onClick={onClose}
    >
      <div
        className="w-full max-w-lg bg-slate-900 border border-pink-500/60 rounded-2xl shadow-2xl overflow-hidden flex flex-col max-h-[75vh]"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="px-5 py-3.5 border-b border-slate-800 bg-slate-950/80 flex items-center justify-between">
          <div className="flex items-center gap-2">
            <div className="w-8 h-8 rounded-xl bg-pink-500/20 border border-pink-400/50 flex items-center justify-center">
              <Megaphone className="w-4 h-4 text-pink-300" />
            </div>
            <div>
              <h2 className="text-sm font-bold text-white flex items-center gap-2">
                마스터 전용 서버 공지 채팅
                <span className="text-[10px] font-mono px-2 py-0.5 rounded-full bg-pink-500/20 border border-pink-400/50 text-pink-300">
                  MASTER · SATO
                </span>
              </h2>
              <p className="text-[11px] text-slate-400">
                보낸 공지는 접속 중인 모든 유저 화면 상단에 배너로 표시되고 3초 뒤 사라집니다.
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="p-1.5 rounded-lg text-slate-400 hover:text-white hover:bg-slate-800 transition"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="flex-1 overflow-y-auto p-4 space-y-2 bg-slate-950/40 min-h-[180px]">
          {history.length === 0 ? (
            <div className="py-10 text-center text-xs text-slate-500">
              아직 보낸 서버 공지가 없습니다. 아래 입력창에 공지를 입력해 보세요.
            </div>
          ) : (
            history.map((item) => {
              const d = new Date(item.ts);
              const hhmm = `${d.getHours().toString().padStart(2, '0')}:${d
                .getMinutes()
                .toString()
                .padStart(2, '0')}:${d.getSeconds().toString().padStart(2, '0')}`;
              return (
                <div
                  key={item.id}
                  className="px-3 py-2 rounded-xl bg-slate-900 border border-pink-500/35 text-xs space-y-0.5"
                >
                  <div className="flex items-center justify-between text-[10px] text-slate-400 font-mono">
                    <span className="text-pink-400 font-bold">SATO 서버 공지</span>
                    <span>
                      {hhmm} · {item.deliveredTo}명에게 전송됨
                    </span>
                  </div>
                  <div className="text-slate-100 font-semibold break-words">{item.text}</div>
                </div>
              );
            })
          )}
        </div>

        {errorMsg && (
          <div className="px-4 pt-2">
            <div className="px-3 py-1.5 rounded-lg bg-rose-950/70 border border-rose-500/60 text-xs text-rose-200 font-semibold">
              {errorMsg}
            </div>
          </div>
        )}

        <form
          onSubmit={(e) => void handleSend(e)}
          className="p-3 border-t border-slate-800 bg-slate-900 flex items-center gap-2"
        >
          <input
            type="text"
            autoFocus
            value={draft}
            maxLength={200}
            onChange={(e) => setDraft(e.target.value)}
            placeholder="전체 유저 상단에 띄울 서버 공지 입력 후 Enter..."
            className="flex-1 px-3 py-2 rounded-xl bg-slate-950 border border-slate-700 text-xs text-white placeholder-slate-500 focus:outline-none focus:border-pink-500"
          />
          <button
            type="submit"
            disabled={sending || !draft.trim()}
            className="px-4 py-2 rounded-xl bg-pink-600 hover:bg-pink-500 disabled:bg-slate-800 disabled:text-slate-500 text-white text-xs font-bold flex items-center gap-1.5 transition shrink-0"
          >
            <Send className="w-3.5 h-3.5" />
            {sending ? '전송 중' : '공지 전송'}
          </button>
        </form>
      </div>
    </div>
  );
};
