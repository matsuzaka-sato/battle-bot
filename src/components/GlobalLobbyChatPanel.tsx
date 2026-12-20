import React, { useEffect, useRef, useState } from 'react';
import { Globe, MessageSquare, Send, Users } from 'lucide-react';
import { LOCAL_VISION_SERVER_URL } from '../cad/localVisionClient';
import { isMasterNickname, MASTER_NEON_CLASS } from '../auth/authClient';

interface LobbyChatMessage {
  id: string;
  senderName: string;
  text: string;
  ts: number;
  isSystem?: boolean;
}

interface GlobalLobbyChatPanelProps {
  nickname: string;
}

const LOBBY_QUICK_CHATS = ['안녕하세요!', '1:1 대전 하실 분!', '방 만들었어요!', '바로 들어갈게요!'];

function toLobbyChatWsUrl(): string {
  const base = LOCAL_VISION_SERVER_URL.replace(/^http/, 'ws');
  return `${base}/ws/lobby-chat`;
}

export const GlobalLobbyChatPanel: React.FC<GlobalLobbyChatPanelProps> = ({ nickname }) => {
  const [messages, setMessages] = useState<LobbyChatMessage[]>([]);
  const [onlineCount, setOnlineCount] = useState<number>(1);
  const [connected, setConnected] = useState(false);
  const [draft, setDraft] = useState('');
  const wsRef = useRef<WebSocket | null>(null);
  const listRef = useRef<HTMLDivElement>(null);
  const nicknameRef = useRef(nickname);
  nicknameRef.current = nickname;

  useEffect(() => {
    let closed = false;
    let reconnectTimer: number | null = null;
    let pingTimer: number | null = null;

    const connect = () => {
      if (closed) return;
      try {
        const ws = new WebSocket(toLobbyChatWsUrl());
        wsRef.current = ws;

        ws.onopen = () => {
          if (closed) {
            ws.close();
            return;
          }
          setConnected(true);
          const cleanName = nicknameRef.current.trim() || '플레이어';
          ws.send(JSON.stringify({ type: 'set_name', name: cleanName }));
          if (pingTimer !== null) window.clearInterval(pingTimer);
          pingTimer = window.setInterval(() => {
            if (ws.readyState === WebSocket.OPEN) {
              ws.send(JSON.stringify({ type: 'ping', ts: Date.now() }));
            }
          }, 15000);
        };

        ws.onmessage = (ev) => {
          try {
            const msg = JSON.parse(String(ev.data)) as {
              type?: string;
              messages?: LobbyChatMessage[];
              message?: LobbyChatMessage;
              onlineCount?: number;
            };
            if (typeof msg.onlineCount === 'number') {
              setOnlineCount(msg.onlineCount);
            }
            if (msg.type === 'lobby_chat_init' && Array.isArray(msg.messages)) {
              setMessages(msg.messages);
            } else if (msg.type === 'lobby_chat_message' && msg.message) {
              setMessages((prev) => {
                if (prev.some((x) => x.id === msg.message!.id)) return prev;
                const next = [...prev, msg.message!];
                return next.length > 80 ? next.slice(-80) : next;
              });
            }
          } catch {
            // ignore malformed frame
          }
        };

        ws.onclose = () => {
          setConnected(false);
          if (pingTimer !== null) {
            window.clearInterval(pingTimer);
            pingTimer = null;
          }
          if (!closed) {
            reconnectTimer = window.setTimeout(connect, 2500);
          }
        };

        ws.onerror = () => {
          try {
            ws.close();
          } catch {
            // ignore
          }
        };
      } catch {
        setConnected(false);
        if (!closed) {
          reconnectTimer = window.setTimeout(connect, 3000);
        }
      }
    };

    connect();

    return () => {
      closed = true;
      if (reconnectTimer !== null) window.clearTimeout(reconnectTimer);
      if (pingTimer !== null) window.clearInterval(pingTimer);
      try {
        wsRef.current?.close();
      } catch {
        // ignore
      }
      wsRef.current = null;
    };
  }, []);

  const lastMsgId = messages.length > 0 ? messages[messages.length - 1].id : '';
  useEffect(() => {
    const el = listRef.current;
    if (!el) return;
    requestAnimationFrame(() => {
      el.scrollTop = el.scrollHeight;
    });
  }, [messages.length, lastMsgId]);

  const sendMessage = (text: string) => {
    const clean = text.trim();
    if (!clean) return;
    const ws = wsRef.current;
    if (!ws || ws.readyState !== WebSocket.OPEN) return;
    ws.send(
      JSON.stringify({
        type: 'chat',
        senderName: nickname.trim() || '플레이어',
        text: clean,
      })
    );
  };

  const handleSubmit = () => {
    if (!draft.trim()) return;
    sendMessage(draft);
    setDraft('');
  };

  return (
    <div className="bg-slate-900 border border-slate-800 rounded-2xl overflow-hidden flex flex-col h-80 shadow-xl">
      {/* Header */}
      <div className="px-4 py-2.5 bg-slate-950/80 border-b border-slate-800 flex items-center justify-between flex-wrap gap-2 shrink-0">
        <div className="flex items-center gap-2">
          <MessageSquare className="w-4 h-4 text-sky-400" />
          <span className="text-xs font-bold text-slate-100">
            온라인 전체 채팅창
          </span>
          <span className="text-[10px] text-slate-400 hidden sm:inline">
            (방을 만들지 않아도 바로 대화 가능)
          </span>
        </div>

        <div className="flex items-center gap-2">
          <span
            className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-semibold border ${
              connected
                ? 'bg-emerald-950/70 border-emerald-700/60 text-emerald-300'
                : 'bg-amber-950/70 border-amber-700/60 text-amber-300'
            }`}
          >
            <Globe className="w-3 h-3" />
            {connected ? '실시간 연결됨' : '연결 중...'}
          </span>
          <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-slate-900 border border-slate-700 text-[10px] font-mono text-sky-300">
            <Users className="w-3 h-3" />
            {onlineCount}명 접속
          </span>
        </div>
      </div>

      {/* Quick Reply Bar */}
      <div className="px-3 py-1.5 border-b border-slate-800/80 bg-slate-950/40 flex items-center gap-1.5 overflow-x-auto shrink-0">
        <span className="text-[10px] text-slate-500 font-semibold shrink-0">빠른 메시지:</span>
        {LOBBY_QUICK_CHATS.map((q) => (
          <button
            key={q}
            type="button"
            disabled={!connected}
            onClick={() => sendMessage(q)}
            className="px-2 py-0.5 rounded-md bg-slate-800 hover:bg-sky-600/80 disabled:opacity-40 text-[11px] text-slate-200 whitespace-nowrap transition"
          >
            {q}
          </button>
        ))}
      </div>

      {/* Chat Messages */}
      <div
        ref={listRef}
        className="flex-1 overflow-y-auto px-4 py-3 space-y-2 text-xs bg-slate-950/40"
      >
        {messages.length === 0 ? (
          <div className="h-full flex flex-col items-center justify-center text-slate-500 text-xs gap-1">
            <span>아직 올라온 메시지가 없습니다.</span>
            <span className="text-[11px] text-slate-600">
              방 코드를 공유하거나 &quot;1:1 대전 하실 분!&quot; 하고 먼저 말을 걸어보세요.
            </span>
          </div>
        ) : (
          messages.map((m) => {
            const d = new Date(m.ts);
            const hhmm = `${d.getHours().toString().padStart(2, '0')}:${d
              .getMinutes()
              .toString()
              .padStart(2, '0')}`;
            const isMine = m.senderName === (nickname.trim() || '플레이어');
            const isMaster = isMasterNickname(m.senderName);
            return (
              <div key={m.id} className="leading-relaxed flex items-baseline gap-2">
                <span
                  className={`font-bold shrink-0 ${
                    isMaster ? MASTER_NEON_CLASS : isMine ? 'text-cyan-300' : 'text-amber-300'
                  }`}
                >
                  {m.senderName}
                </span>
                <span className={`break-words flex-1 ${isMaster ? MASTER_NEON_CLASS : 'text-slate-100'}`}>{m.text}</span>
                <span className="text-[10px] text-slate-500 font-mono shrink-0">{hhmm}</span>
              </div>
            );
          })
        )}
      </div>

      {/* Input */}
      <div className="p-2.5 border-t border-slate-800 bg-slate-900 flex items-center gap-2 shrink-0">
        <span
          className={`text-[11px] font-semibold px-2 py-1 rounded-lg bg-slate-950 border shrink-0 max-w-28 truncate ${
            isMasterNickname(nickname)
              ? `${MASTER_NEON_CLASS} border-pink-500/60 shadow-[0_0_12px_rgba(236,72,153,0.45)]`
              : 'text-cyan-300 border-slate-800'
          }`}
        >
          {nickname.trim() || '플레이어'}
        </span>
        <input
          type="text"
          value={draft}
          maxLength={160}
          disabled={!connected}
          onChange={(e) => setDraft(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === 'Enter') {
              e.preventDefault();
              handleSubmit();
            }
          }}
          placeholder={
            connected
              ? '온라인 전체 채팅에 메시지 입력 후 Enter...'
              : '채팅 서버에 연결하는 중입니다...'
          }
          className="flex-1 px-3 py-2 rounded-xl bg-slate-950 border border-slate-700 text-xs text-slate-100 placeholder-slate-500 focus:outline-none focus:border-sky-500 disabled:opacity-50"
        />
        <button
          type="button"
          disabled={!connected || !draft.trim()}
          onClick={handleSubmit}
          className="px-4 py-2 rounded-xl bg-sky-600 hover:bg-sky-500 disabled:bg-slate-800 disabled:text-slate-500 text-white text-xs font-bold flex items-center gap-1.5 transition shrink-0"
        >
          <Send className="w-3.5 h-3.5" />
          전송
        </button>
      </div>
    </div>
  );
};
