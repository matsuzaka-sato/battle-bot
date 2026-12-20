import React, { useEffect, useState } from 'react';
import {
  Check,
  Clock,
  KeyRound,
  Mail,
  RefreshCw,
  ShieldCheck,
  UserPlus,
  X,
  XCircle,
} from 'lucide-react';
import {
  AuthUser,
  decideSignupRequest,
  fetchMasterMail,
  loginAccount,
  MasterMailItem,
  registerAccount,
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
  const [requests, setRequests] = useState<MasterMailItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [filter, setFilter] = useState<'all' | 'pending' | 'approved' | 'rejected'>('all');
  const [feedback, setFeedback] = useState<string | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const loadMail = async () => {
    setLoading(true);
    setErrorMsg(null);
    try {
      const res = await fetchMasterMail(token);
      setRequests(res.requests);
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

  const handleDecision = async (targetId: string, decision: 'approve' | 'reject') => {
    setBusyId(targetId);
    setFeedback(null);
    setErrorMsg(null);
    try {
      const res = await decideSignupRequest(token, targetId, decision);
      setFeedback(res.message);
      onPendingCountChange(res.pendingCount);
      setRequests((prev) =>
        prev.map((item) =>
          item.id === res.userId
            ? { ...item, status: res.status, decidedAt: Date.now() }
            : item
        )
      );
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : '처리 중 오류가 발생했습니다.');
    } finally {
      setBusyId(null);
    }
  };

  const pendingCount = requests.filter((r) => r.status === 'pending').length;
  const approvedCount = requests.filter((r) => r.status === 'approved').length;
  const rejectedCount = requests.filter((r) => r.status === 'rejected').length;

  const visibleRequests =
    filter === 'all' ? requests : requests.filter((r) => r.status === filter);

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
        className="w-full max-w-2xl max-h-[82vh] bg-slate-900 border border-amber-500/50 rounded-2xl shadow-2xl flex flex-col overflow-hidden"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Header */}
        <div className="px-5 py-3.5 border-b border-slate-800 bg-slate-950/80 flex items-center justify-between">
          <div className="flex items-center gap-2.5">
            <div className="w-8 h-8 rounded-xl bg-amber-500/20 border border-amber-400/50 flex items-center justify-center">
              <Mail className="w-4 h-4 text-amber-300" />
            </div>
            <div>
              <h2 className="text-sm font-bold text-white flex items-center gap-2">
                마스터 메일함 (가입 신청 승인 관리)
                <span className="text-[10px] font-mono px-2 py-0.5 rounded-full bg-amber-500/20 border border-amber-500/50 text-amber-300">
                  MASTER · SATO
                </span>
              </h2>
              <p className="text-[11px] text-slate-400">
                회원가입 신청을 확인하고 허가 또는 비허가할 수 있습니다.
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

        {/* Filter Tabs */}
        <div className="px-5 py-2.5 border-b border-slate-800 bg-slate-900/90 flex items-center gap-1.5 flex-wrap">
          {[
            { id: 'all' as const, label: `전체 (${requests.length})` },
            { id: 'pending' as const, label: `승인 대기 (${pendingCount})` },
            { id: 'approved' as const, label: `허가됨 (${approvedCount})` },
            { id: 'rejected' as const, label: `비허가됨 (${rejectedCount})` },
          ].map((tab) => (
            <button
              key={tab.id}
              type="button"
              onClick={() => setFilter(tab.id)}
              className={`px-3 py-1 rounded-lg text-xs font-semibold border transition ${
                filter === tab.id
                  ? 'bg-amber-600 border-amber-400 text-white'
                  : 'bg-slate-950 border-slate-800 text-slate-400 hover:text-slate-200'
              }`}
            >
              {tab.label}
            </button>
          ))}
        </div>

        {/* Feedback / Error */}
        {(feedback || errorMsg) && (
          <div className="px-5 pt-3">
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

        {/* Mail List */}
        <div className="flex-1 overflow-y-auto p-5 space-y-2.5">
          {loading && requests.length === 0 ? (
            <div className="py-12 text-center text-xs text-slate-400">메일함을 불러오는 중...</div>
          ) : visibleRequests.length === 0 ? (
            <div className="py-12 text-center text-xs text-slate-500 bg-slate-950/60 rounded-xl border border-dashed border-slate-800">
              표시할 가입 신청 메일이 없습니다.
            </div>
          ) : (
            visibleRequests.map((item) => {
              const isBusy = busyId === item.id;
              return (
                <div
                  key={item.id}
                  className={`p-3.5 rounded-xl border flex items-center justify-between gap-3 transition ${
                    item.status === 'pending'
                      ? 'bg-slate-950 border-amber-500/40'
                      : item.status === 'approved'
                      ? 'bg-slate-950/70 border-emerald-700/40'
                      : 'bg-slate-950/70 border-rose-700/40'
                  }`}
                >
                  <div className="min-w-0 space-y-1">
                    <div className="flex items-center gap-2 flex-wrap">
                      <span className="text-sm font-bold text-white font-mono">
                        {item.id}
                      </span>
                      {item.status === 'pending' && (
                        <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-amber-500/20 border border-amber-500/50 text-amber-300 text-[10px] font-bold">
                          <Clock className="w-3 h-3" />
                          승인 대기
                        </span>
                      )}
                      {item.status === 'approved' && (
                        <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-emerald-500/20 border border-emerald-500/50 text-emerald-300 text-[10px] font-bold">
                          <ShieldCheck className="w-3 h-3" />
                          허가됨 (로그인 가능)
                        </span>
                      )}
                      {item.status === 'rejected' && (
                        <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-rose-500/20 border border-rose-500/50 text-rose-300 text-[10px] font-bold">
                          <XCircle className="w-3 h-3" />
                          비허가 (로그인 불가)
                        </span>
                      )}
                    </div>
                    <div className="text-[11px] text-slate-400">
                      가입 신청 도착: {formatTime(item.createdAt)}
                      {item.decidedAt && (
                        <span className="ml-2 text-slate-500">
                          · 처리 시각: {formatTime(item.decidedAt)}
                        </span>
                      )}
                    </div>
                  </div>

                  <div className="flex items-center gap-1.5 shrink-0">
                    <button
                      type="button"
                      disabled={isBusy || item.status === 'approved'}
                      onClick={() => void handleDecision(item.id, 'approve')}
                      className={`px-3 py-1.5 rounded-lg text-xs font-bold flex items-center gap-1 transition ${
                        item.status === 'approved'
                          ? 'bg-emerald-950/60 text-emerald-500 border border-emerald-800/60 cursor-default'
                          : 'bg-emerald-600 hover:bg-emerald-500 text-white shadow'
                      }`}
                    >
                      <Check className="w-3.5 h-3.5" />
                      허가
                    </button>
                    <button
                      type="button"
                      disabled={isBusy || item.status === 'rejected'}
                      onClick={() => void handleDecision(item.id, 'reject')}
                      className={`px-3 py-1.5 rounded-lg text-xs font-bold flex items-center gap-1 transition ${
                        item.status === 'rejected'
                          ? 'bg-rose-950/60 text-rose-500 border border-rose-800/60 cursor-default'
                          : 'bg-rose-600 hover:bg-rose-500 text-white shadow'
                      }`}
                    >
                      <X className="w-3.5 h-3.5" />
                      비허가
                    </button>
                  </div>
                </div>
              );
            })
          )}
        </div>
      </div>
    </div>
  );
};
