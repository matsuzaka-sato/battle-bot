import React, { useEffect, useRef, useState } from 'react';
import { Maximize2, MessageSquare, Minimize2, Send, ChevronDown } from 'lucide-react';
import { ChatMessage } from '../multiplayer/roomClient';
import { isMasterNickname, MASTER_NEON_CLASS } from '../auth/authClient';

interface OnlineBattleChatWindowProps {
  messages: ChatMessage[];
  onSend: (text: string) => void;
  roomCode: string;
}

const BATTLE_QUICK_CHATS = ['안녕하세요!', '좋은 승부!', 'GG!', '한 판 더!'];

export const OnlineBattleChatWindow: React.FC<OnlineBattleChatWindowProps> = ({
  messages,
  onSend,
  roomCode,
}) => {
  const [open, setOpen] = useState(true);
  const [expanded, setExpanded] = useState(false);
  const [draft, setDraft] = useState('');
  const [unreadCount, setUnreadCount] = useState(0);
  const listRef = useRef<HTMLDivElement>(null);
  const inputRef = useRef<HTMLInputElement>(null);
  const prevLenRef = useRef(messages.length);

  // Auto-scroll when open, or count unread messages when minimized
  const lastMsgId = messages.length > 0 ? messages[messages.length - 1].id : '';
  useEffect(() => {
    const added = messages.length - prevLenRef.current;
    prevLenRef.current = messages.length;
    if (open) {
      const el = listRef.current;
      if (el) {
        requestAnimationFrame(() => {
          el.scrollTop = el.scrollHeight;
        });
      }
    } else if (added > 0) {
      setUnreadCount((c) => c + added);
    }
  }, [messages.length, lastMsgId, open]);

  useEffect(() => {
    if (open) {
      setUnreadCount(0);
      const el = listRef.current;
      if (el) {
        requestAnimationFrame(() => {
          el.scrollTop = el.scrollHeight;
        });
      }
    }
  }, [open, expanded]);

  // Press Enter anywhere during online battle to open & focus chat; Escape to return to WASD driving
  useEffect(() => {
    const onGlobalKeyDown = (e: KeyboardEvent) => {
      const activeTag = document.activeElement?.tagName;
      if (e.key === 'Enter' && activeTag !== 'INPUT' && activeTag !== 'TEXTAREA' && activeTag !== 'BUTTON') {
        e.preventDefault();
        setOpen(true);
        window.setTimeout(() => inputRef.current?.focus(), 20);
      }
    };
    window.addEventListener('keydown', onGlobalKeyDown);
    return () => window.removeEventListener('keydown', onGlobalKeyDown);
  }, []);

  const submit = () => {
    const text = draft.trim();
    if (!text) {
      inputRef.current?.blur();
      return;
    }
    onSend(text);
    setDraft('');
    // Immediately return keyboard focus to WASD/Space robot controls after sending!
    inputRef.current?.blur();
  };

  const latestMsg = messages.length > 0 ? messages[messages.length - 1] : null;

  if (!open) {
    return (
      <div className="absolute bottom-3 right-3 z-20 flex flex-col items-end gap-1.5">
        {latestMsg && unreadCount > 0 && (
          <button
            type="button"
            onClick={() => setOpen(true)}
            className="max-w-72 px-3 py-1.5 rounded-xl bg-slate-950/90 border border-sky-500/60 text-left text-[11px] text-slate-200 shadow-xl backdrop-blur truncate hover:border-sky-400 transition"
          >
            <span
              className={`font-bold mr-1.5 ${
                isMasterNickname(latestMsg.senderName) ? MASTER_NEON_CLASS : 'text-sky-400'
              }`}
            >
              {latestMsg.senderName}:
            </span>
            <span className={isMasterNickname(latestMsg.senderName) ? MASTER_NEON_CLASS : ''}>{latestMsg.text}</span>
          </button>
        )}
        <button
          type="button"
          onClick={() => setOpen(true)}
          className="px-3.5 py-2 rounded-xl bg-slate-950/90 hover:bg-slate-900 border border-sky-500/60 text-slate-100 text-xs font-bold flex items-center gap-2 shadow-2xl backdrop-blur transition"
        >
          <MessageSquare className="w-4 h-4 text-sky-400" />
          <span>대전 채팅창 열기</span>
          <span className="text-[10px] font-mono text-slate-400 px-1.5 py-0.5 rounded bg-slate-900 border border-slate-700">
            Enter
          </span>
          {unreadCount > 0 && (
            <span className="px-1.5 py-0.5 rounded-full bg-rose-500 text-white text-[10px] font-black font-mono">
              {unreadCount > 9 ? '9+' : unreadCount}
            </span>
          )}
        </button>
      </div>
    );
  }

  return (
    <div
      className={`absolute bottom-3 right-3 z-20 bg-slate-950/88 border border-sky-500/45 rounded-2xl shadow-2xl backdrop-blur-md flex flex-col overflow-hidden transition-all ${
        expanded ? 'w-96 h-80' : 'w-80 h-60'
      }`}
    >
      {/* Header */}
      <div className="px-3 py-2 bg-slate-900/90 border-b border-slate-800 flex items-center justify-between shrink-0">
        <div className="flex items-center gap-1.5">
          <MessageSquare className="w-3.5 h-3.5 text-sky-400" />
          <span className="text-xs font-bold text-slate-100">대전 채팅</span>
          <span className="text-[10px] font-mono text-slate-400">#{roomCode}</span>
        </div>
        <div className="flex items-center gap-1">
          <button
            type="button"
            onClick={() => setExpanded((v) => !v)}
            title={expanded ? '기본 크기' : '채팅창 넓히기'}
            className="p-1 rounded-lg bg-slate-800/90 hover:bg-slate-700 text-slate-300 transition"
          >
            {expanded ? <Minimize2 className="w-3.5 h-3.5" /> : <Maximize2 className="w-3.5 h-3.5" />}
          </button>
          <button
            type="button"
            onClick={() => setOpen(false)}
            title="채팅창 접기"
            className="p-1 rounded-lg bg-slate-800/90 hover:bg-slate-700 text-slate-300 transition"
          >
            <ChevronDown className="w-3.5 h-3.5" />
          </button>
        </div>
      </div>

      {/* Quick Reply Chips */}
      <div className="px-2.5 py-1.5 border-b border-slate-800/80 bg-slate-950/60 flex items-center gap-1 overflow-x-auto shrink-0">
        {BATTLE_QUICK_CHATS.map((q) => (
          <button
            key={q}
            type="button"
            onClick={() => onSend(q)}
            className="px-2 py-0.5 rounded-md bg-slate-800/90 hover:bg-sky-600/80 text-[10px] text-slate-200 whitespace-nowrap transition"
          >
            {q}
          </button>
        ))}
      </div>

      {/* Message List */}
      <div
        ref={listRef}
        className="flex-1 overflow-y-auto px-3 py-2 space-y-1.5 text-xs"
      >
        {messages.length === 0 ? (
          <div className="h-full flex flex-col items-center justify-center text-[11px] text-slate-500 text-center gap-1">
            <span>대전 중 상대와 실시간으로 대화할 수 있어요.</span>
            <span className="text-[10px] text-slate-600">Enter: 채팅 입력 · ESC: 조종 복귀</span>
          </div>
        ) : (
          messages.map((m) => {
            if (m.isSystem || m.senderRole === 'system') {
              return (
                <div
                  key={m.id}
                  className="text-[10px] text-slate-400 bg-slate-900/70 border border-slate-800 rounded-lg px-2 py-1 text-center"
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
                <span className={`break-words ${isMaster ? MASTER_NEON_CLASS : 'text-slate-100'}`}>{m.text}</span>
                <span className="text-[10px] text-slate-500 ml-1.5 font-mono">{hhmm}</span>
              </div>
            );
          })
        )}
      </div>

      {/* Input Bar */}
      <div className="p-2 border-t border-slate-800 flex items-center gap-1.5 shrink-0 bg-slate-900/80">
        <input
          ref={inputRef}
          type="text"
          value={draft}
          maxLength={160}
          onChange={(e) => setDraft(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === 'Enter') {
              e.preventDefault();
              submit();
            } else if (e.key === 'Escape') {
              e.preventDefault();
              inputRef.current?.blur();
            }
          }}
          placeholder="Enter로 채팅 · ESC로 조종 복귀"
          className="flex-1 px-2.5 py-1.5 rounded-lg bg-slate-950/90 border border-slate-700 text-xs text-slate-100 placeholder-slate-500 focus:outline-none focus:border-sky-400"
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
