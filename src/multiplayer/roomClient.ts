import { LOCAL_VISION_SERVER_URL } from '../cad/localVisionClient';
import { RobotDamageSummary } from '../cad/cadMeshBuilder';
import { ImmobilizationState, MatchOutcome } from '../cad/combatDamage';
import { RobotCADBlueprint } from '../cad/types';
import { DetachedLogEntry } from '../components/BattleArenaViewport';

export type RoomRole = 'host' | 'guest';

export interface RoomPlayerSlot {
  playerId?: string;
  role: RoomRole;
  name: string;
  ready: boolean;
  blueprint: RobotCADBlueprint | null;
}

export interface ChatMessage {
  id: string;
  senderName: string;
  senderRole: 'host' | 'guest' | 'system';
  text: string;
  ts: number;
  isSystem: boolean;
}

export interface RoomStatePayload {
  roomCode: string;
  phase: 'lobby' | 'playing';
  matchId: number;
  host: RoomPlayerSlot | null;
  guest: RoomPlayerSlot | null;
  chatHistory: ChatMessage[];
  rematchVotes: RoomRole[];
  lobbyVotes: RoomRole[];
}

export interface OpenRoomSummary {
  roomCode: string;
  phase: 'lobby' | 'playing';
  matchId: number;
  hostName: string;
  hostRobotName: string;
  guestName: string | null;
  guestRobotName: string | null;
  hasGuest: boolean;
  createdAt: number;
}

export interface GuestInputPacket {
  type: 'guest_input';
  inputSeq?: number;
  left: number;
  right: number;
  weaponTriggerSeq: number;
  pingMs?: number;
  activeKeys?: string[];
}

/**
 * Compact 23-number physics pose tuple (rounded to 3 decimals -> ~140 bytes per robot!):
 * [0..2] pos, [3..6] quat, [7..9] vel, [10..12] angVel,
 * [13..15] weaponPos, [16..19] weaponQuat, [20] wheelL, [21] wheelR, [22] weaponAngle
 */
export type CompactRobotPose = [
  number, number, number,
  number, number, number, number,
  number, number, number,
  number, number, number,
  number, number, number,
  number, number, number, number,
  number, number, number
];

export interface ArenaPosePacket {
  type: 'arena_pose';
  seq: number;
  matchId: number;
  ackInputSeq: number;
  /** Host robot compact pose */
  h: CompactRobotPose;
  /** Guest robot compact pose */
  g: CompactRobotPose;
}

export interface ArenaCombatPacket {
  type: 'arena_combat';
  matchId: number;
  hDet: string[];
  gDet: string[];
  hHp: number;
  hMaxHp: number;
  gHp: number;
  gMaxHp: number;
  hWpnDead: boolean;
  gWpnDead: boolean;
  winner: MatchOutcome;
  koReason: string;
}

export interface RobotHudSnapshot {
  detachedIds: string[];
  hp: number;
  maxHp: number;
  speed: number;
  weaponRpm: number;
  weaponEnergyJ: number;
  weaponTipRpm?: number;
  weaponTipEnergyJ?: number;
  damage: RobotDamageSummary | null;
  immob: ImmobilizationState | null;
}

export interface ArenaHudPacket {
  type: 'arena_hud';
  matchId: number;
  host: RobotHudSnapshot;
  guest: RobotHudSnapshot;
  winner: MatchOutcome;
  koReason: string;
  detachedLogs: DetachedLogEntry[];
  recentImpacts: { time: string; label: string; impulse: number }[];
}

export interface RobotFrameSnapshot {
  pos: [number, number, number];
  quat: [number, number, number, number];
  weaponPos: [number, number, number];
  weaponQuat: [number, number, number, number];
  wheelL: number;
  wheelR: number;
  weaponAngle: number;
  freeformAngles: Record<string, number>;
  detachedIds: string[];
  hp: number;
  maxHp: number;
  speed: number;
  weaponRpm: number;
  weaponEnergyJ: number;
  weaponTipRpm?: number;
  weaponTipEnergyJ?: number;
  damage: RobotDamageSummary | null;
  immob: ImmobilizationState | null;
}

export interface ArenaSnapshotPacket {
  type: 'arena_snapshot';
  seq: number;
  matchId: number;
  host: RobotFrameSnapshot;
  guest: RobotFrameSnapshot;
  winner: MatchOutcome;
  koReason: string;
  detachedLogs: DetachedLogEntry[];
  recentImpacts: { time: string; label: string; impulse: number }[];
}

export interface RoomClientCallbacks {
  onAssigned?: (role: RoomRole, roomCode: string, playerId: string, notice?: string) => void;
  onRoomState?: (state: RoomStatePayload) => void;
  onChatMessage?: (message: ChatMessage) => void;
  onMatchStart?: (matchId: number) => void;
  onRematch?: (matchId: number) => void;
  onGuestInput?: (packet: GuestInputPacket) => void;
  onArenaPose?: (pose: ArenaPosePacket) => void;
  onArenaCombat?: (combat: ArenaCombatPacket) => void;
  onArenaHud?: (hud: ArenaHudPacket) => void;
  onArenaSnapshot?: (snapshot: ArenaSnapshotPacket) => void;
  onOpponentLeft?: (message: string) => void;
  onError?: (message: string) => void;
  onPingMs?: (ms: number) => void;
  onClose?: () => void;
}

/**
 * Strips huge base64 dataURL source images before sending a custom 3D CAD robot blueprint
 * over WebSocket so 100% of the 3D geometry/weapons/materials sync in <15ms!
 */
export function sanitizeBlueprintForNetwork(bp: RobotCADBlueprint): RobotCADBlueprint {
  const safeImageUrl =
    bp.sourceImageUrl && bp.sourceImageUrl.startsWith('data:') ? '' : bp.sourceImageUrl;
  return {
    ...bp,
    sourceImageUrl: safeImageUrl,
  };
}

function getWsBaseUrl(): string {
  const base = LOCAL_VISION_SERVER_URL.replace(/\/$/, '');
  if (base.startsWith('https://')) return `wss://${base.slice('https://'.length)}`;
  if (base.startsWith('http://')) return `ws://${base.slice('http://'.length)}`;
  return base;
}

export async function createBattleRoom(): Promise<string> {
  const res = await fetch(`${LOCAL_VISION_SERVER_URL}/api/rooms`, { method: 'POST' });
  if (!res.ok) {
    throw new Error(`멀티플레이 방 생성 실패 (${res.status})`);
  }
  const data = (await res.json()) as { roomCode?: string };
  if (!data.roomCode) throw new Error('서버에서 방 코드를 받지 못했습니다.');
  return data.roomCode;
}

export async function listBattleRooms(): Promise<OpenRoomSummary[]> {
  try {
    const res = await fetch(`${LOCAL_VISION_SERVER_URL}/api/rooms`);
    if (!res.ok) return [];
    const data = (await res.json()) as { rooms?: OpenRoomSummary[] };
    return Array.isArray(data.rooms) ? data.rooms : [];
  } catch {
    return [];
  }
}

export class MultiplayerRoomClient {
  private ws: WebSocket | null = null;
  private pingTimer: number | null = null;
  private callbacks: RoomClientCallbacks = {};
  public role: RoomRole | null = null;
  public playerId = '';
  public roomCode = '';
  public lastPingMs = 60;

  setCallbacks(callbacks: RoomClientCallbacks) {
    this.callbacks = { ...this.callbacks, ...callbacks };
  }

  getBufferedAmount(): number {
    return this.ws && this.ws.readyState === WebSocket.OPEN ? this.ws.bufferedAmount : 0;
  }

  connect(roomCode: string, playerName: string, blueprint: RobotCADBlueprint) {
    this.disconnect();
    const cleanCode = roomCode.trim().toUpperCase();
    this.roomCode = cleanCode;
    const url = `${getWsBaseUrl()}/ws/room/${encodeURIComponent(cleanCode)}`;
    const ws = new WebSocket(url);
    this.ws = ws;

    ws.onopen = () => {
      this.send({
        type: 'join',
        playerName: playerName.trim() || 'PLAYER',
        blueprint: sanitizeBlueprintForNetwork(blueprint),
      });
      // Measure initial RTT right away instead of waiting 2 seconds
      this.send({ type: 'ping', ts: performance.now() });
      this.pingTimer = window.setInterval(() => {
        this.send({ type: 'ping', ts: performance.now() });
      }, 2000);
    };

    ws.onmessage = (evt) => {
      try {
        const msg = JSON.parse(String(evt.data)) as Record<string, unknown>;
        const t = msg.type;
        if (t === 'arena_pose') {
          this.callbacks.onArenaPose?.(msg as unknown as ArenaPosePacket);
          return;
        }
        if (t === 'arena_combat') {
          this.callbacks.onArenaCombat?.(msg as unknown as ArenaCombatPacket);
          return;
        }
        if (t === 'guest_input') {
          this.callbacks.onGuestInput?.(msg as unknown as GuestInputPacket);
          return;
        }
        if (t === 'arena_hud') {
          this.callbacks.onArenaHud?.(msg as unknown as ArenaHudPacket);
          return;
        }
        if (t === 'pong' && typeof msg.ts === 'number') {
          const rtt = Math.max(1, Math.round(performance.now() - msg.ts));
          this.lastPingMs = rtt;
          this.callbacks.onPingMs?.(rtt);
          return;
        }
        if (t === 'assigned') {
          const assignedRole = msg.role as RoomRole;
          const assignedPlayerId = typeof msg.playerId === 'string' ? msg.playerId : this.playerId;
          this.role = assignedRole;
          this.playerId = assignedPlayerId;
          this.roomCode = String(msg.roomCode || cleanCode);
          this.callbacks.onAssigned?.(
            assignedRole,
            this.roomCode,
            assignedPlayerId,
            typeof msg.notice === 'string' ? msg.notice : undefined
          );
          return;
        }
        if (t === 'room_state') {
          const hostSlot = (msg.host as RoomPlayerSlot | null) ?? null;
          const guestSlot = (msg.guest as RoomPlayerSlot | null) ?? null;
          // Self-heal role from authoritative playerId in room_state so Host/Guest NEVER desync!
          if (this.playerId) {
            if (hostSlot?.playerId === this.playerId && this.role !== 'host') {
              this.role = 'host';
              this.callbacks.onAssigned?.('host', String(msg.roomCode || cleanCode), this.playerId);
            } else if (guestSlot?.playerId === this.playerId && this.role !== 'guest') {
              this.role = 'guest';
              this.callbacks.onAssigned?.('guest', String(msg.roomCode || cleanCode), this.playerId);
            }
          }
          this.callbacks.onRoomState?.({
            roomCode: String(msg.roomCode || cleanCode),
            phase: (msg.phase === 'playing' ? 'playing' : 'lobby') as 'lobby' | 'playing',
            matchId: Number(msg.matchId || 0),
            host: hostSlot,
            guest: guestSlot,
            chatHistory: Array.isArray(msg.chatHistory)
              ? (msg.chatHistory as ChatMessage[])
              : [],
            rematchVotes: Array.isArray(msg.rematchVotes)
              ? (msg.rematchVotes as RoomRole[])
              : [],
            lobbyVotes: Array.isArray(msg.lobbyVotes)
              ? (msg.lobbyVotes as RoomRole[])
              : [],
          });
          return;
        }
        if (t === 'chat_message' && msg.message && typeof msg.message === 'object') {
          this.callbacks.onChatMessage?.(msg.message as ChatMessage);
          return;
        }
        if (t === 'match_start') {
          this.callbacks.onMatchStart?.(Number(msg.matchId || 0));
          return;
        }
        if (t === 'rematch') {
          this.callbacks.onRematch?.(Number(msg.matchId || 0));
          return;
        }
        if (t === 'arena_snapshot') {
          this.callbacks.onArenaSnapshot?.(msg as unknown as ArenaSnapshotPacket);
          return;
        }
        if (t === 'opponent_left') {
          this.callbacks.onOpponentLeft?.(String(msg.message || '상대방이 나갔습니다.'));
          return;
        }
        if (t === 'error') {
          this.callbacks.onError?.(String(msg.message || '방 연결 오류가 발생했습니다.'));
          return;
        }
      } catch {
        // Ignore malformed frame
      }
    };

    ws.onerror = () => {
      this.callbacks.onError?.(
        '온라인 배틀 서버(127.0.0.1:8000)에 연결할 수 없습니다. 서버 실행 상태를 확인해 주세요.'
      );
    };

    ws.onclose = () => {
      if (this.pingTimer !== null) {
        window.clearInterval(this.pingTimer);
        this.pingTimer = null;
      }
      this.callbacks.onClose?.();
    };
  }

  private send(payload: unknown) {
    if (this.ws && this.ws.readyState === WebSocket.OPEN) {
      this.ws.send(JSON.stringify(payload));
    }
  }

  updateBlueprint(blueprint: RobotCADBlueprint) {
    this.send({
      type: 'update_blueprint',
      blueprint: sanitizeBlueprintForNetwork(blueprint),
    });
  }

  setReady(ready: boolean) {
    this.send({ type: 'set_ready', ready });
  }

  startMatch() {
    this.send({ type: 'start_match' });
  }

  requestRematch() {
    this.send({ type: 'rematch' });
  }

  backToLobby() {
    this.send({ type: 'back_to_lobby' });
  }

  cancelVote() {
    this.send({ type: 'cancel_vote' });
  }

  sendChat(text: string) {
    const cleaned = text.trim();
    if (!cleaned) return;
    this.send({ type: 'chat', text: cleaned.slice(0, 180) });
  }

  sendGuestInput(packet: Omit<GuestInputPacket, 'type'>, important = true) {
    if (!this.ws || this.ws.readyState !== WebSocket.OPEN) return;
    // Skip non-critical keepalive packets if socket buffer is backed up (prevents queue lag)
    if (!important && this.ws.bufferedAmount > 4096) return;
    this.ws.send(JSON.stringify({ type: 'guest_input', ...packet }));
  }

  sendArenaPose(pose: Omit<ArenaPosePacket, 'type'>): boolean {
    if (!this.ws || this.ws.readyState !== WebSocket.OPEN) return false;
    // Backpressure guard: drop redundant pose frame instead of building TCP bufferbloat!
    if (this.ws.bufferedAmount > 6144) return false;
    this.ws.send(JSON.stringify({ type: 'arena_pose', ...pose }));
    return true;
  }

  sendArenaCombat(combat: Omit<ArenaCombatPacket, 'type'>) {
    if (!this.ws || this.ws.readyState !== WebSocket.OPEN) return;
    // Priority-1 combat/detachment/damage packet — always sent immediately!
    this.ws.send(JSON.stringify({ type: 'arena_combat', ...combat }));
  }

  sendArenaHud(hud: Omit<ArenaHudPacket, 'type'>) {
    if (!this.ws || this.ws.readyState !== WebSocket.OPEN) return;
    // Low-priority log/telemetry channel: drop if socket buffer has ANY backlog (unless match ended)
    if (hud.winner === 'none' && this.ws.bufferedAmount > 2048) return;
    this.ws.send(JSON.stringify({ type: 'arena_hud', ...hud }));
  }

  sendMatchResult(matchId: number, winnerRole: RoomRole) {
    this.send({ type: 'match_result', matchId, winnerRole });
  }

  sendArenaSnapshot(snapshot: Omit<ArenaSnapshotPacket, 'type'>) {
    this.send({ type: 'arena_snapshot', ...snapshot });
  }

  disconnect() {
    if (this.pingTimer !== null) {
      window.clearInterval(this.pingTimer);
      this.pingTimer = null;
    }
    if (this.ws) {
      this.ws.onclose = null;
      this.ws.onerror = null;
      this.ws.onmessage = null;
      try {
        this.ws.close();
      } catch {
        // ignore
      }
      this.ws = null;
    }
    this.role = null;
  }
}
