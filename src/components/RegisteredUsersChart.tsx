import React, { useEffect, useState } from 'react';
import { RefreshCw, Trophy, Users } from 'lucide-react';
import {
  fetchUsersLeaderboard,
  isMasterNickname,
  LeaderboardUser,
  MASTER_NEON_CLASS,
} from '../auth/authClient';

interface RegisteredUsersChartProps {
  currentUserId?: string | null;
  refreshSignal?: number;
  compact?: boolean;
}

export const RegisteredUsersChart: React.FC<RegisteredUsersChartProps> = ({
  currentUserId = null,
  refreshSignal = 0,
  compact = false,
}) => {
  const [users, setUsers] = useState<LeaderboardUser[]>([]);
  const [loading, setLoading] = useState(true);

  const load = async () => {
    setLoading(true);
    const list = await fetchUsersLeaderboard();
    setUsers(list);
    setLoading(false);
  };

  useEffect(() => {
    void load();
    const id = window.setInterval(() => void load(), 8000);
    return () => window.clearInterval(id);
  }, [refreshSignal]);

  const maxWins = Math.max(1, ...users.map((u) => u.onlineWins));

  return (
    <div
      className={`bg-slate-900 border border-slate-800 rounded-2xl flex flex-col overflow-hidden shadow-xl ${
        compact ? 'max-h-72' : 'h-full min-h-[420px]'
      }`}
    >
      {/* Header */}
      <div className="px-3.5 py-2.5 bg-slate-950/80 border-b border-slate-800 flex items-center justify-between shrink-0">
        <div className="flex items-center gap-1.5 min-w-0">
          <Trophy className="w-4 h-4 text-amber-400 shrink-0" />
          <span className="text-xs font-bold text-slate-100 truncate">
            가입 유저 전적 차트
          </span>
          <span className="text-[10px] font-mono px-1.5 py-0.5 rounded-full bg-slate-800 border border-slate-700 text-slate-300 shrink-0">
            {users.length}명
          </span>
        </div>
        <button
          type="button"
          onClick={() => void load()}
          title="새로고침"
          className="p-1 rounded-lg text-slate-400 hover:text-white hover:bg-slate-800 transition"
        >
          <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
        </button>
      </div>

      {/* Column Legend */}
      <div className="px-3.5 py-1.5 border-b border-slate-800/80 bg-slate-950/40 flex items-center justify-between text-[10px] font-semibold text-slate-400 shrink-0">
        <span className="flex items-center gap-1">
          <Users className="w-3 h-3" />
          닉네임
        </span>
        <span>온라인 승리수</span>
      </div>

      {/* Vertical User List */}
      <div className="flex-1 overflow-y-auto p-2.5 space-y-1.5">
        {users.length === 0 ? (
          <div className="py-10 text-center text-[11px] text-slate-500">
            {loading ? '유저 목록을 불러오는 중...' : '등록된 유저가 없습니다.'}
          </div>
        ) : (
          users.map((u, idx) => {
            const isMaster = isMasterNickname(u.id, u.role);
            const isMe =
              Boolean(currentUserId) &&
              u.id.toLowerCase() === (currentUserId ?? '').toLowerCase();
            const barPct = u.onlineWins > 0 ? Math.max(10, Math.round((u.onlineWins / maxWins) * 100)) : 0;

            return (
              <div
                key={u.id}
                className={`px-2.5 py-2 rounded-xl border transition space-y-1 ${
                  isMe
                    ? 'bg-slate-950 border-cyan-500/50'
                    : isMaster
                    ? 'bg-slate-950/90 border-pink-500/35'
                    : 'bg-slate-950/70 border-slate-800/90'
                }`}
              >
                <div className="flex items-center justify-between gap-2">
                  <div className="flex items-center gap-1.5 min-w-0">
                    <span
                      className={`w-4 text-[10px] font-mono font-bold text-center shrink-0 ${
                        idx === 0 && u.onlineWins > 0
                          ? 'text-amber-300'
                          : idx === 1 && u.onlineWins > 0
                          ? 'text-slate-300'
                          : idx === 2 && u.onlineWins > 0
                          ? 'text-orange-400'
                          : 'text-slate-500'
                      }`}
                    >
                      {idx + 1}
                    </span>
                    <span
                      className={`text-xs font-bold truncate ${
                        isMaster ? MASTER_NEON_CLASS : isMe ? 'text-cyan-300' : 'text-slate-100'
                      }`}
                    >
                      {u.id}
                    </span>
                    {isMaster && (
                      <span className="px-1 py-0.2 rounded bg-pink-500/20 border border-pink-400/50 text-pink-300 text-[8px] font-black shrink-0">
                        MASTER
                      </span>
                    )}
                    {isMe && !isMaster && (
                      <span className="text-[9px] text-cyan-400 font-semibold shrink-0">(나)</span>
                    )}
                  </div>
                  <span className="text-xs font-mono font-black text-amber-300 shrink-0">
                    {u.onlineWins}승
                  </span>
                </div>

                {/* Mini Horizontal Win Bar */}
                <div className="w-full h-1 bg-slate-800/90 rounded-full overflow-hidden">
                  <div
                    className={`h-full rounded-full transition-all duration-300 ${
                      isMaster
                        ? 'bg-gradient-to-r from-pink-500 to-fuchsia-400'
                        : 'bg-gradient-to-r from-amber-500 to-yellow-300'
                    }`}
                    style={{ width: `${barPct}%` }}
                  />
                </div>
              </div>
            );
          })
        )}
      </div>
    </div>
  );
};
