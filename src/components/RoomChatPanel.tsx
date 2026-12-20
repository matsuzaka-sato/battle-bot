import React, { useEffect, useRef, useState } from 'react';
import { MessageSquare, Send } from 'lucide-react';
import { ChatMessage } from '../multiplayer/roomClient';
import { isMasterNickname, MASTER_NEON_CLASS } from '../auth/authClient';

interface RoomChatPanelProps {
  messages: ChatMessage[];
  onSend: (text: string) => void;
  compact?: boolean;
}

const QUICK_REPLIES = ['안녕하세요!', '준비됐어요', '한 판 더!', 'GG!'];

export const RoomChatPanel: React.FC<RoomChatPanelProps> = ({
  messages,
  onSend,
  compact = false,
}) => {
  const [draft, setDraft] = useState('');
  const listRef = useRef<HTMLDivElement>(null);

  const lastMsgId = messages.length > 0 ? messages[messages.length - 1].id : '';
  useEffect(() => {
    const el = listRef.current;
    if (!el) return;
    requestAnimationFrame(() => {
      el.scrollTop = el.scrollHeight;
    });
  }, [messages.length, lastMsgId]);

  const submit = () => {
    const text = draft.trim();
    if (!text) return;
    onSend(text);
    setDraft('');
  };

  return (
    <div
      className={`bg-slate-900/95 border border-slate-800 rounded-2xl flex flex-col overflow-hidden ${
        compact ? 'h-56' : 'h-72'
      }`}
    >
      <div className="px-3 py-2 border-b border-slate-800 flex items-center justify-between shrink-0">
        <span className="text-xs font-bold text-slate-200 flex items-center gap-1.5">
          <MessageSquare className="w-3.5 h-3.5 text-sky-400" />
          실시간 채팅
        </span>
        <div className="flex items-center gap-1">
          {QUICK_REPLIES.map((q) => (
            <button
              key={q}
              type="button"
              onClick={() => onSend(q)}
              className="px-1.5 py-0.5 rounded bg-slate-800 hover:bg-slate-700 text-[10px] text-slate-300 transition"
            >
              {q}
            </button>
          ))}
        </div>
      </div>

      <div
        ref={listRef}
        className="flex-1 overflow-y-auto px-3 py-2 space-y-1.5 text-xs"
      >
        {messages.length === 0 ? (
          <div className="h-full flex items-center justify-center text-[11px] text-slate-500">
            상대방에게 인사를 건네보세요.
          </div>
        ) : (
          messages.map((m) => {
            if (m.isSystem || m.senderRole === 'system') {
              return (
                <div
                  key={m.id}
                  className="text-[11px] text-slate-400 bg-slate-950/70 border border-slate-800/80 rounded-lg px-2.5 py-1 text-center"
                >
                  {m.text}
                </div>
              );
            }
            const d = new Date(m.ts);
            const hhmm = `${d.getHours().toString().padStart(2, '0')}:${d
              .getMinutes()
              .toString()
              .padStart(2, '0')}`;
            const isMaster = isMasterNickname(m.senderName);
            return (
              <div key={m.id} className="leading-snug">
                <span
                  className={`font-bold mr-1.5 ${
                    isMaster
                      ? MASTER_NEON_CLASS
                      : m.senderRole === 'host'
                      ? 'text-sky-400'
                      : 'text-rose-400'
                  }`}
                >
                  {m.senderName}
                </span>
                <span className={`break-words ${isMaster ? MASTER_NEON_CLASS : 'text-slate-200'}`}>{m.text}</span>
                <span className="text-[10px] text-slate-500 ml-1.5 font-mono">{hhmm}</span>
              </div>
            );
          })
        )}
      </div>

      <div className="p-2 border-t border-slate-800 flex items-center gap-1.5 shrink-0 bg-slate-950/60">
        <input
          type="text"
          value={draft}
          maxLength={160}
          onChange={(e) => setDraft(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === 'Enter') {
              e.preventDefault();
              submit();
            }
          }}
          placeholder="메시지 입력 후 Enter..."
          className="flex-1 px-2.5 py-1.5 rounded-lg bg-slate-900 border border-slate-700 text-xs text-slate-100 placeholder-slate-500 focus:outline-none focus:border-sky-500"
        />
        <button
          type="button"
          onClick={submit}
          className="px-2.5 py-1.5 rounded-lg bg-sky-600 hover:bg-sky-500 text-white text-xs font-bold flex items-center gap-1 transition"
        >
          <Send className="w-3.5 h-3.5" />
          전송
        </button>
      </div>
    </div>
  );
};
