import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  Activity,
  Box,
  Check,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  Copy,
  Cpu,
  Flame,
  Globe,
  ImagePlus,
  KeyRound,
  Layers,
  Loader2,
  LogOut,
  Mail,
  Megaphone,
  Palette,
  Pause,
  Play,
  RefreshCw,
  RotateCcw,
  Save,
  SkipForward,
  Sliders,
  Sparkles,
  Swords,
  Trash2,
  Trophy,
  UserPlus,
  Users,
  Wifi,
  Wrench,
  Zap,
} from 'lucide-react';
import {
  CADChassisStyle,
  CADWeaponType,
  CADWheelStyle,
  GroundAlignmentReport,
  MATERIAL_CATEGORY_SPECS,
  PHOTO_PRESETS,
  RobotCADBlueprint,
  SecondaryAttachmentType,
  StructuralCategory,
  SurfaceFinish,
} from './cad/types';
import {
  analyzePhotoToCADBlueprint,
  buildDetailedPartsList,
  finishLabelOf,
  getChassisProportions,
  PRIMITIVE_LABELS,
} from './cad/photoToBlueprint';
import {
  checkLocalVisionServerHealth,
  LOCAL_VISION_SERVER_URL,
  LocalVisionHealth,
} from './cad/localVisionClient';
import {
  ChatMessage,
  createBattleRoom,
  listBattleRooms,
  MultiplayerRoomClient,
  OpenRoomSummary,
  RoomRole,
  RoomStatePayload,
} from './multiplayer/roomClient';
import {
  GarageRobotEntry,
} from './cad/garageStorage';
import { RoomChatPanel } from './components/RoomChatPanel';
import { OnlineBattleChatWindow } from './components/OnlineBattleChatWindow';
import { GlobalLobbyChatPanel } from './components/GlobalLobbyChatPanel';
import { RobotStatusHud } from './components/RobotStatusHud';
import { AuthDialogModal, MasterMailModal, ServerNoticeModal } from './components/AuthModals';
import { RegisteredUsersChart } from './components/RegisteredUsersChart';
import {
  AuthUser,
  deleteUserGarageRobot,
  fetchCurrentUser,
  fetchMasterMail,
  fetchUserGarage,
  isMasterNickname,
  loadSavedAuthToken,
  logoutAccount,
  MASTER_NEON_CLASS,
  saveAuthToken,
  saveUserGarageRobot,
} from './auth/authClient';
import { evaluateWeaponEngineeringSafety } from './cad/weaponSafetyAudit';
import { BlueprintDiagram2D } from './components/BlueprintDiagram2D';
import { CADForgePreview3D, ForgeStep } from './components/CADForgePreview3D';
import {
  ArenaBattleTelemetry,
  BattleArenaViewport,
} from './components/BattleArenaViewport';
import { SCENARIOS, ScenarioId } from './physics/scenarios';
import {
  DebugViewSettings,
  EngineTelemetry,
  LabCommand,
  LabCommandKind,
  PhysicsViewport,
} from './components/PhysicsViewport';

type MainTab = 'forge' | 'arena' | 'pvp' | 'testbed';

const WEAPON_LABELS: Record<CADWeaponType, string> = {
  hammersaw: '해머쏘: 2축 오버헤드 암 + 선단 고속 원형톱 (Space 내려찍기)',
  'articulated-spinner': '관절형 리프팅 스피너: 2축 리프터 + 회전 디스크 (Space)',
  'pneumatic-flipper': '공압 플리퍼 + 연동 피스톤 (Space)',
  'horizontal-spinner': '수평 브러시드 스틸 블레이드 (고속 회전)',
  'vertical-drum': '12이빨 수직 어퍼컷 드럼 롤러 (자이로)',
  'overhead-hammer': '오버헤드 배틀 해머 포탑 (Space 내려찍기)',
  'vertical-saw': '16이빨 수직 원형 톱날 디스크 (고속 절단)',
  'fullbody-spinner': '360° 전방위 풀바디 링 스피너 (올라운드)',
  'hydraulic-crusher': '20톤 유압 크러셔 집게발 (Space 압착 관통)',
  'lifter-arm': '4절 리프터 포크 암 (Space 들어올리기)',
  'flamethrower-wedge': '트윈 화염방사기 + 내화 웨지 (Space 화염 방사)',
  'twin-vertical-disc': '트윈 수직 더블 플라이휠 디스크 (고속 회전)',
  'ramming-spike': '공압 돌격 스파이크 램 (Space 전방 관통 돌진)',
  'photo-custom-weapon': '사진 윤곽 직접 추출 커스텀 무기 (2축 복합)',
};

const WHEEL_STYLE_LABELS: Record<CADWheelStyle, string> = {
  'standard-4wd': '4륜 표준 전투 휠 (4WD)',
  'oversized-2wd': '대형 2륜 빅휠 + 전면 스키드 (HUGE/SawBlaze형)',
  'heavy-6wd': '6륜 중장갑 멀티 휠 (6WD)',
  'armored-tracks': '무한궤도 캐터필러 탱크 트랙',
  'omni-mecanum': '4륜 옴니·메카넘 롤러 휠',
};

const ATTACHMENT_LABELS: Record<SecondaryAttachmentType, string> = {
  none: '보조 부착물 없음',
  'dustpan-forks': '전면 3가닥 티타늄 더스트팬 포크 (해머쏘용)',
  'plow-wedge': '전면 AR500 중장갑 돌격 쟁기 웨지',
  'side-skirts': '좌우 힌지형 휠 방호 사이드 스커트',
  'twin-flamers': '전면 보조 트윈 화염방사기 노즐',
};

const CHASSIS_STYLE_LABELS: Record<CADChassisStyle, string> = {
  'wedge-angular': 'U자 트윈 폰툰 경사형 (APEX)',
  'low-stealth': '다면체 스텔스 로우프로파일 (REAPER)',
  'compact-brawler': '매립 드럼 볼트 장갑형 (MINOTAUR)',
  'heavy-fortress': '8각 중장갑 요새 포탑형 (TITAN)',
  'twin-crusher': '저중심 트윈포드 원형톱형 (VIPER)',
  'hex-shredder': '8각 자이로 360° 링형 (VORTEX)',
  'photo-scratch': '사진 실루엣 제로 직접 합성 (CUSTOM)',
};

const FORGE_STEPS: { step: ForgeStep; label: string; desc: string }[] = [
  { step: 1, label: '1. 설계도 보기', desc: '사진 분석 도면 · 2D 청사진' },
  { step: 2, label: '2. 3D 조립', desc: '도면 기반 3D 부품 조립' },
  { step: 3, label: '3. 수평·바퀴 조절', desc: '지면 수평 점검 & 바퀴 크기' },
  { step: 4, label: '4. 무기 시운전', desc: '무기 작동 및 구동 테스트' },
  { step: 5, label: '5. 자유 도색', desc: '팔레트로 색상·질감 커스텀' },
];

const CUSTOM_PAINT_PRESETS: {
  name: string;
  primary: string;
  secondary: string;
  accent: string;
  rim: string;
  rimInner: string;
  emissive: boolean;
}[] = [
  { name: '건메탈 시안', primary: '#475569', secondary: '#1e293b', accent: '#06e6f5', rim: '#06e6f5', rimInner: '#0f172a', emissive: true },
  { name: '스텔스 레드', primary: '#1e293b', secondary: '#0f172a', accent: '#ef4444', rim: '#f43f5e', rimInner: '#111827', emissive: true },
  { name: '코발트 골드', primary: '#1d4ed8', secondary: '#1e293b', accent: '#facc15', rim: '#facc15', rimInner: '#1e293b', emissive: false },
  { name: '바이퍼 그린', primary: '#14532d', secondary: '#1f2937', accent: '#22c55e', rim: '#4ade80', rimInner: '#0f172a', emissive: true },
  { name: '타이탄 오렌지', primary: '#3f4b3b', secondary: '#27272a', accent: '#f97316', rim: '#fb923c', rimInner: '#18181b', emissive: false },
  { name: '보텍스 퍼플', primary: '#4c1d95', secondary: '#1e1b4b', accent: '#e879f9', rim: '#d946ef', rimInner: '#1e1b4b', emissive: true },
  { name: '펄 화이트', primary: '#e2e8f0', secondary: '#475569', accent: '#0ea5e9', rim: '#38bdf8', rimInner: '#1e293b', emissive: true },
  { name: '크림슨 크롬', primary: '#991b1b', secondary: '#cbd5e1', accent: '#fbbf24', rim: '#f59e0b', rimInner: '#1f2937', emissive: false },
];

const INITIAL_ARENA_TELEMETRY: ArenaBattleTelemetry = {
  stats: {
    stepTimeMs: 0,
    bodyCount: 0,
    contactManifoldCount: 0,
    contactPointCount: 0,
    jointCount: 0,
    brokenJointCount: 0,
    totalKineticEnergy: 0,
    totalRotationalEnergy: 0,
    maxImpulseThisStep: 0,
  },
  playerHp: 520,
  playerMaxHp: 520,
  enemyHp: 520,
  enemyMaxHp: 520,
  enemyName: 'OBSIDIAN REAPER',
  playerDamage: null,
  enemyDamage: null,
  playerImmob: null,
  enemyImmob: null,
  koReason: '',
  detachedLogs: [],
  weaponRpm: 0,
  weaponEnergyJ: 0,
  playerSpeed: 0,
  activeKeys: [],
  winner: 'none',
  recentImpacts: [],
};

const INITIAL_TESTBED_TELEMETRY: EngineTelemetry = {
  stats: INITIAL_ARENA_TELEMETRY.stats,
  weaponRpm: 0,
  weaponEnergyJ: 0,
  enemyHp: 500,
  enemyMaxHp: 500,
  playerSpeedMs: 0,
  playerRollDeg: 0,
  bodyCount: 0,
  brokenJointCount: 0,
  peakImpulseNs: 0,
  maxSpeedMs: 0,
  maxAltitudeM: 0,
  keHistory: Array(60).fill(0),
  impulseHistory: Array(60).fill(0),
  activeKeys: [],
  recentImpacts: [],
};

const WEAPON_PROMPT_EN: Record<CADWeaponType, string> = {
  hammersaw:
    'a SawBlaze-style overhead articulated swinging hammersaw arm rising above the chassis with a large toothed spinning circular steel saw blade mounted at the front-left tip, plus front dustpan forks',
  'articulated-spinner':
    'a Whiplash-style front articulated hydraulic lifting arm carrying a high-speed vertical spinning toothed flywheel disc at the front-left tip',
  'pneumatic-flipper':
    'a sharp front-hinged sloped pneumatic steel flipper wedge ramp on the left nose',
  'horizontal-spinner':
    'a wide low-profile horizontal spinning steel blade bar extending clearly out the front-left',
  'vertical-drum':
    'a heavy compact front-mounted toothed vertical spinning drum roller on the front-left',
  'overhead-hammer':
    'a tall top-mounted articulated overhead battle hammer axe arm rising clearly above the chassis',
  'vertical-saw':
    'a prominent front-mounted vertical spinning circular steel saw blade disk protruding forward',
  'fullbody-spinner':
    'a low symmetrical circular saucer-shaped 360-degree full-body spinning armored ring shell with outer impact teeth',
  'hydraulic-crusher':
    'a massive curved overhead hydraulic crusher beak pincer jaw with a sharp downward piercing fang arching over the front-left',
  'lifter-arm':
    'an articulated twin-tine front hydraulic lifting fork arm protruding forward-left with clear gaps between the metal prongs',
  'flamethrower-wedge':
    'a heavy armored front ramming wedge equipped with twin steel flamethrower nozzles shooting a bright orange-yellow flame jet to the left',
  'twin-vertical-disc':
    'dual parallel high-energy vertical spinning toothed steel flywheel discs mounted side-by-side at the front-left',
  'ramming-spike':
    'a heavy front-mounted pneumatic battering ram with a long sharp titanium spear spike protruding horizontally to the left',
  'photo-custom-weapon':
    'a bespoke custom articulated overhead mechanical weapon arm with an exotic spinning cutting blade head extending to the front-left',
};

const WEAPON_PROMPT_KO: Record<CADWeaponType, string> = {
  hammersaw:
    '차체 위에서 앞쪽(왼쪽)으로 크게 뻗어 내려찍는 해머쏘(SawBlaze 스타일) 스윙 암과 끝단에 장착된 대형 이빨 달린 회전 원형 톱날 + 전면 포크 웨지',
  'articulated-spinner':
    '앞쪽(왼쪽)으로 뻗은 2축 관절 리프터 암 끝단에 고속 회전 수직 플라이휠 디스크가 달린 복합 무기(Whiplash 스타일)',
  'pneumatic-flipper': '앞쪽(왼쪽 방향)에 날카로운 경사형 공압 스틸 플리퍼 웨지 램프 장착',
  'horizontal-spinner': '앞쪽(왼쪽 방향)으로 길게 돌출된 저중심 수평 회전 강철 블레이드 바 장착',
  'vertical-drum': '앞쪽(왼쪽 방향)에 두꺼운 이빨이 달린 컴팩트 수직 회전 드럼 롤러 장착',
  'overhead-hammer': '차체 위쪽으로 확실히 솟아오른 관절형 오버헤드 배틀 해머 도끼 암 장착',
  'vertical-saw': '앞쪽(왼쪽 방향)으로 선명하게 돌출된 수직 회전 원형 강철 톱날 디스크 장착',
  'fullbody-spinner': '외곽에 타격 톱니가 달린 낮고 대칭적인 원반형 360도 풀바디 회전 링 차체',
  'hydraulic-crusher': '차체 위에서 앞쪽(왼쪽)으로 크게 아치형으로 굽어 내려오는 거대한 유압 크러셔 집게 턱과 송곳니 장착',
  'lifter-arm': '앞쪽(왼쪽 방향)으로 길게 뻗은 지게차형 2가닥 유압 리프터 포크 암 장착',
  'flamethrower-wedge': '앞쪽(왼쪽 방향) 강화 웨지와 함께 선명한 주황·노랑 불꽃을 뿜는 트윈 화염방사기 노즐 장착',
  'twin-vertical-disc': '앞쪽(왼쪽 방향)에 2개의 이빨 달린 수직 회전 강철 플라이휠 디스크가 나란히 장착된 구조',
  'ramming-spike': '앞쪽(왼쪽 방향)으로 길고 날카로운 티타늄 관통 창 스파이크 램이 수평으로 돌출된 구조',
  'photo-custom-weapon': '차체 상단/전면에서 뻗어 나온 독창적인 커스텀 관절 무기 암 및 끝단 회전 절단 헤드',
};

function buildOptimizedRobotPrompt(
  lang: 'en' | 'ko',
  weapon: CADWeaponType,
  concept: string
): string {
  const custom = concept.trim();
  const allowFlame = weapon === 'flamethrower-wedge';
  if (lang === 'en') {
    const theme = custom
      ? custom
      : 'matte gunmetal dark armor with vivid neon cyan accent stripes and brushed titanium plates';
    return [
      `Industrial heavyweight combat BattleBot robot, ${theme}, equipped with ${WEAPON_PROMPT_EN[weapon]}.`,
      `Clean pure side-profile view (or slight 15-degree front-left side view) facing left, horizontal silhouette, full robot completely visible and centered with 15% empty white margin on all sides.`,
      `Sharp faceted angular steel armor panels, heavy rugged combat wheels resting flat on the horizontal ground plane, distinct high-contrast 2-tone metallic body with vivid saturated accent color on weapon and trim.`,
      `Isolated on a pure solid flat #FFFFFF white studio background, soft even studio product lighting, crisp sharp silhouette edges, 3D CAD industrial design render.`,
      `Strictly NO arena walls, NO floor clutter, NO dark ground shadows, ${allowFlame ? 'clean crisp flame jet only,' : 'NO fire, NO sparks,'} NO smoke, NO motion blur, NO humans, NO text, NO watermark.`,
    ].join(' ');
  }
  const themeKo = custom
    ? custom
    : '매트 건메탈 다크 장갑 + 선명한 네온 시안 포인트 라인 + 브러시드 티타늄 패널';
  return [
    `헤비급 실전 배틀로봇 3D 산업 디자인 렌더, 컨셉/색상: ${themeKo}, 무기: ${WEAPON_PROMPT_KO[weapon]}.`,
    `구도: 왼쪽을 바라보는 깔끔한 측면 뷰(또는 살짝 앞쪽이 보이는 15도 측면 3/4 뷰), 로봇 전체가 잘리지 않고 화면 중앙에 사방 15% 여백을 두고 수평으로 완전히 보이게 배치.`,
    `디테일: 각지고 선명한 금속 장갑 패널, 바닥에 수평으로 정확히 닿아있는 튼튼한 전투용 바퀴, 차체 주색상과 무기에 적용된 채도 높은 포인트 색상이 뚜렷하게 구분되도록 표현.`,
    `배경 및 조명: 순수한 단색 흰색(#FFFFFF) 스튜디오 배경, 균일하고 선명한 제품 스튜디오 조명, 외곽 실루엣이 칼같이 깔끔하게 떨어지게 렌더링.`,
    `금지 요소: 아레나 벽면, 바닥 잡동사니, 짙은 검은 그림자, ${allowFlame ? '노즐 화염 외 불필요한' : '불꽃, 스파크,'} 연기, 모션 블러, 사람, 텍스트, 워터마크 절대 넣지 말 것.`,
  ].join(' ');
}

export function App() {
  const [activeTab, setActiveTab] = useState<MainTab>('forge');

  // === 5-Step CAD Blueprint & Procedural PBR Forge State ===
  const [forgeStep, setForgeStep] = useState<ForgeStep>(5);
  const [blueprint, setBlueprint] = useState<RobotCADBlueprint | null>(null);
  const [explodedFactor, setExplodedFactor] = useState(0);
  const [weaponTestActive, setWeaponTestActive] = useState(true);
  const [showColliderBox, setShowColliderBox] = useState(false);
  const [alignmentReport, setAlignmentReport] = useState<GroundAlignmentReport | null>(null);
  const [uploadHintText, setUploadHintText] = useState('');
  const [uploadAnalyzing, setUploadAnalyzing] = useState(false);
  const [uploadPreviewUrl, setUploadPreviewUrl] = useState<string | null>(null);
  const [uploadElapsedSec, setUploadElapsedSec] = useState(0);
  const [uploadError, setUploadError] = useState<string | null>(null);
  const [garageRobots, setGarageRobots] = useState<GarageRobotEntry[]>([]);
  const [garageSavedToast, setGarageSavedToast] = useState(false);
  const [garageErrorToast, setGarageErrorToast] = useState<string | null>(null);
  const [isDraggingPhoto, setIsDraggingPhoto] = useState(false);
  const [showPromptHelper, setShowPromptHelper] = useState(false);
  const [promptLang, setPromptLang] = useState<'en' | 'ko'>('en');
  const [promptWeapon, setPromptWeapon] = useState<CADWeaponType>('hammersaw');
  const [promptConcept, setPromptConcept] = useState('');
  const [promptCopied, setPromptCopied] = useState(false);
  const [localVisionHealth, setLocalVisionHealth] = useState<LocalVisionHealth>({
    reachable: false,
    configured: false,
    visionReady: false,
  });

  // Live elapsed timer while building a custom 3D robot from photo
  useEffect(() => {
    if (!uploadAnalyzing) {
      setUploadElapsedSec(0);
      return;
    }
    const started = Date.now();
    const id = window.setInterval(() => {
      setUploadElapsedSec(Math.floor((Date.now() - started) / 1000));
    }, 500);
    return () => window.clearInterval(id);
  }, [uploadAnalyzing]);

  useEffect(() => {
    let cancelled = false;
    let timerId: number | undefined;
    const poll = async () => {
      const h = await checkLocalVisionServerHealth();
      if (cancelled) return;
      setLocalVisionHealth(h);
      if (!h.configured) {
        timerId = window.setTimeout(() => void poll(), 4000);
      }
    };
    void poll();
    return () => {
      cancelled = true;
      if (timerId !== undefined) window.clearTimeout(timerId);
    };
  }, []);
  const [swatches, setSwatches] = useState<{
    armorPrimary: string;
    steelMachined: string;
    accent: string;
  } | null>(null);

  // === Battle Arena State ===
  const [arenaResetKey, setArenaResetKey] = useState(0);
  const [arenaShowContacts, setArenaShowContacts] = useState(false);
  const [weaponTriggerCounter, setWeaponTriggerCounter] = useState(0);
  const [enemyPresetId, setEnemyPresetId] = useState<string>('obsidian-reaper');
  const [enemyBlueprint, setEnemyBlueprint] = useState<RobotCADBlueprint | null>(null);
  const virtualKeysRef = useRef<Set<string>>(new Set());
  const [arenaTelemetry, setArenaTelemetry] =
    useState<ArenaBattleTelemetry>(INITIAL_ARENA_TELEMETRY);

  // === Account Auth & Master Approval Mailbox State ===
  const [authToken, setAuthToken] = useState<string | null>(() => loadSavedAuthToken());
  const authTokenRef = useRef<string | null>(authToken);
  authTokenRef.current = authToken;
  const [authUser, setAuthUser] = useState<AuthUser | null>(null);
  const [authModalMode, setAuthModalMode] = useState<'login' | 'register' | null>(null);
  const [masterMailOpen, setMasterMailOpen] = useState(false);
  const [masterPendingCount, setMasterPendingCount] = useState(0);
  const [leaderboardRefreshKey, setLeaderboardRefreshKey] = useState(0);
  const [serverNoticeOpen, setServerNoticeOpen] = useState(false);
  const [serverNoticeHistory, setServerNoticeHistory] = useState<
    { id: string; text: string; ts: number; deliveredTo: number }[]
  >([]);
  const [activeServerNotice, setActiveServerNotice] = useState<{
    id: string;
    senderName: string;
    text: string;
  } | null>(null);
  const noticeTimerRef = useRef<number | null>(null);

  // === Online 1v1 PvP Multiplayer State ===
  const roomClientRef = useRef<MultiplayerRoomClient | null>(null);
  const [pvpNickname, setPvpNickname] = useState(
    () => `PILOT-${Math.floor(100 + Math.random() * 900)}`
  );

  // Global Real-Time Server Notice Listener (shows top banner for 3 seconds on every tab!)
  useEffect(() => {
    let closed = false;
    let ws: WebSocket | null = null;
    let reconnectTimer: number | null = null;
    let pingTimer: number | null = null;

    const wsBase = LOCAL_VISION_SERVER_URL.replace(/\/$/, '').replace(/^http/, 'ws');
    const connect = () => {
      if (closed) return;
      try {
        ws = new WebSocket(`${wsBase}/ws/notice`);
        ws.onopen = () => {
          if (pingTimer !== null) window.clearInterval(pingTimer);
          pingTimer = window.setInterval(() => {
            if (ws && ws.readyState === WebSocket.OPEN) {
              ws.send('ping');
            }
          }, 20000);
        };
        ws.onmessage = (ev) => {
          try {
            const msg = JSON.parse(String(ev.data)) as {
              type?: string;
              id?: string;
              senderName?: string;
              text?: string;
            };
            if (msg.type === 'server_notice' && msg.text) {
              setActiveServerNotice({
                id: msg.id || `${Date.now()}`,
                senderName: msg.senderName || 'SATO',
                text: msg.text,
              });
              if (noticeTimerRef.current !== null) {
                window.clearTimeout(noticeTimerRef.current);
              }
              noticeTimerRef.current = window.setTimeout(() => {
                setActiveServerNotice(null);
                noticeTimerRef.current = null;
              }, 3000);
            }
          } catch {
            // ignore
          }
        };
        ws.onclose = () => {
          if (pingTimer !== null) {
            window.clearInterval(pingTimer);
            pingTimer = null;
          }
          if (!closed) {
            reconnectTimer = window.setTimeout(connect, 3000);
          }
        };
        ws.onerror = () => {
          try {
            ws?.close();
          } catch {
            // ignore
          }
        };
      } catch {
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
      if (noticeTimerRef.current !== null) window.clearTimeout(noticeTimerRef.current);
      try {
        ws?.close();
      } catch {
        // ignore
      }
    };
  }, []);

  // Restore saved login session on startup, lock nickname to ID, and load user's cloud garage (max 5)
  useEffect(() => {
    if (!authToken) {
      setAuthUser(null);
      setMasterPendingCount(0);
      setGarageRobots([]);
      return;
    }
    let cancelled = false;
    void fetchCurrentUser(authToken).then(async (res) => {
      if (cancelled) return;
      if (res) {
        setAuthUser(res.user);
        setMasterPendingCount(res.pendingCount);
        setPvpNickname(res.user.id);
        const savedRobots = await fetchUserGarage(authToken);
        if (!cancelled) {
          setGarageRobots(savedRobots);
          if (savedRobots.length > 0) {
            setBlueprint((prev) => {
              if (!prev || !prev.recognitionReport?.isCustomUpload) {
                return savedRobots[0].blueprint;
              }
              return prev;
            });
          }
        }
      } else {
        saveAuthToken(null);
        setAuthToken(null);
        setAuthUser(null);
        setMasterPendingCount(0);
        setGarageRobots([]);
      }
    });
    return () => {
      cancelled = true;
    };
  }, [authToken]);

  // Keep master pending signup badge updated every 12 seconds while logged in as SATO
  useEffect(() => {
    if (!authToken || authUser?.role !== 'master') return;
    let cancelled = false;
    const pollMail = async () => {
      try {
        const res = await fetchMasterMail(authToken);
        if (!cancelled) setMasterPendingCount(res.pendingCount);
      } catch {
        // ignore transient network glitches
      }
    };
    const id = window.setInterval(() => void pollMail(), 12000);
    return () => {
      cancelled = true;
      window.clearInterval(id);
    };
  }, [authToken, authUser?.role]);

  const handleLoginSuccess = (token: string, user: AuthUser, pendingCount: number) => {
    saveAuthToken(token);
    authTokenRef.current = token;
    setAuthToken(token);
    setAuthUser(user);
    setMasterPendingCount(pendingCount);
    setPvpNickname(user.id);
    if (user.role === 'master') {
      setMasterMailOpen(true);
    }
    void fetchUserGarage(token).then((savedRobots) => {
      setGarageRobots(savedRobots);
      if (savedRobots.length > 0) {
        setBlueprint((prev) => {
          if (!prev || !prev.recognitionReport?.isCustomUpload) {
            return savedRobots[0].blueprint;
          }
          return prev;
        });
      }
    });
  };

  const handleLogout = async () => {
    const tok = authToken;
    saveAuthToken(null);
    setAuthToken(null);
    setAuthUser(null);
    setMasterMailOpen(false);
    setServerNoticeOpen(false);
    setMasterPendingCount(0);
    setGarageRobots([]);
    setPvpNickname(`PILOT-${Math.floor(100 + Math.random() * 900)}`);
    await logoutAccount(tok);
  };
  const [pvpJoinCode, setPvpJoinCode] = useState('');
  const [pvpRole, setPvpRole] = useState<RoomRole | null>(null);
  const [pvpPlayerId, setPvpPlayerId] = useState('');
  const [pvpRoomState, setPvpRoomState] = useState<RoomStatePayload | null>(null);
  const [pvpChatMessages, setPvpChatMessages] = useState<ChatMessage[]>([]);
  const [pvpOpenRooms, setPvpOpenRooms] = useState<OpenRoomSummary[]>([]);
  const [pvpPingMs, setPvpPingMs] = useState<number | null>(null);
  const [pvpError, setPvpError] = useState<string | null>(null);
  const [pvpNotice, setPvpNotice] = useState<string | null>(null);
  const [pvpMatchKey, setPvpMatchKey] = useState(0);
  const [pvpCodeCopied, setPvpCodeCopied] = useState(false);
  const [pvpTelemetry, setPvpTelemetry] =
    useState<ArenaBattleTelemetry>(INITIAL_ARENA_TELEMETRY);

  // Refresh user leaderboard automatically right after an online match finishes
  useEffect(() => {
    if (pvpTelemetry.winner === 'player' || pvpTelemetry.winner === 'enemy') {
      const t = window.setTimeout(() => setLeaderboardRefreshKey((k) => k + 1), 600);
      return () => window.clearTimeout(t);
    }
  }, [pvpTelemetry.winner, pvpRoomState?.matchId]);

  // Clean up WebSocket on unmount
  useEffect(() => {
    return () => {
      roomClientRef.current?.disconnect();
    };
  }, []);

  // Auto-refresh open lobby rooms while browsing PvP lobby
  useEffect(() => {
    if (activeTab !== 'pvp' || pvpRoomState !== null) return;
    let cancelled = false;
    const refresh = async () => {
      const rooms = await listBattleRooms();
      if (!cancelled) setPvpOpenRooms(rooms);
    };
    void refresh();
    const id = window.setInterval(() => void refresh(), 3000);
    return () => {
      cancelled = true;
      window.clearInterval(id);
    };
  }, [activeTab, pvpRoomState]);

  // If player edits/uploads a new robot while waiting in an online lobby, sync it immediately!
  useEffect(() => {
    if (blueprint && pvpRoomState && pvpRoomState.phase === 'lobby' && roomClientRef.current) {
      roomClientRef.current.updateBlueprint(blueprint);
    }
  }, [blueprint, pvpRoomState?.phase, pvpRoomState?.roomCode]);

  const joinOnlineRoom = (code: string) => {
    if (!blueprint) return;
    const cleanCode = code.trim().toUpperCase();
    if (!cleanCode) {
      setPvpError('입장할 방 코드를 입력해 주세요.');
      return;
    }
    setPvpError(null);
    setPvpNotice(null);
    setPvpChatMessages([]);
    setPvpTelemetry(INITIAL_ARENA_TELEMETRY);

    roomClientRef.current?.disconnect();
    const client = new MultiplayerRoomClient();
    roomClientRef.current = client;

    client.setCallbacks({
      onAssigned: (role, assignedCode, assignedPlayerId, notice) => {
        setPvpRole(role);
        setPvpPlayerId(assignedPlayerId);
        setPvpJoinCode(assignedCode);
        if (notice) setPvpNotice(notice);
      },
      onRoomState: (state) => {
        setPvpRoomState(state);
        if (state.chatHistory && state.chatHistory.length > 0) {
          setPvpChatMessages((prev) => (prev.length === 0 ? state.chatHistory : prev));
        }
        // Always double-check authoritative role from playerId so Host transfer & room join NEVER lose Host!
        const myId = client.playerId;
        if (myId) {
          if (state.host?.playerId === myId) setPvpRole('host');
          else if (state.guest?.playerId === myId) setPvpRole('guest');
        }
      },
      onChatMessage: (message) => {
        setPvpChatMessages((prev) =>
          prev.some((m) => m.id === message.id) ? prev : [...prev.slice(-79), message]
        );
      },
      onMatchStart: () => {
        setPvpTelemetry(INITIAL_ARENA_TELEMETRY);
        setPvpMatchKey((k) => k + 1);
      },
      onRematch: () => {
        setPvpTelemetry(INITIAL_ARENA_TELEMETRY);
        setPvpMatchKey((k) => k + 1);
      },
      onOpponentLeft: (msg) => {
        setPvpNotice(msg);
      },
      onError: (msg) => {
        setPvpError(msg);
      },
      onPingMs: (ms) => {
        setPvpPingMs(ms);
      },
      onClose: () => {
        setPvpRoomState(null);
        setPvpRole(null);
        setPvpPlayerId('');
        setPvpChatMessages([]);
        setPvpPingMs(null);
      },
    });

    client.connect(cleanCode, pvpNickname, blueprint);
  };

  const handleCreateOnlineRoom = async () => {
    if (!blueprint) return;
    setPvpError(null);
    try {
      const code = await createBattleRoom();
      joinOnlineRoom(code);
    } catch (err) {
      setPvpError(
        err instanceof Error
          ? err.message
          : '온라인 배틀 서버(127.0.0.1:8000)에 연결할 수 없습니다.'
      );
    }
  };

  const handleLeaveOnlineRoom = () => {
    roomClientRef.current?.disconnect();
    roomClientRef.current = null;
    setPvpRoomState(null);
    setPvpRole(null);
    setPvpPlayerId('');
    setPvpChatMessages([]);
    setPvpPingMs(null);
    setPvpNotice(null);
    setPvpError(null);
  };

  const handleSaveCurrentToGarage = async () => {
    if (!blueprint || !authToken || !authUser) return;
    setGarageErrorToast(null);
    try {
      const updated = await saveUserGarageRobot(authToken, blueprint);
      setGarageRobots(updated);
      setGarageSavedToast(true);
      window.setTimeout(() => setGarageSavedToast(false), 1800);
    } catch (err) {
      const msg = err instanceof Error ? err.message : '차고지 저장에 실패했습니다.';
      setGarageErrorToast(msg);
      window.setTimeout(() => setGarageErrorToast(null), 3200);
    }
  };

  const handleDeleteGarageRobot = async (robotId: string) => {
    if (!authToken || !authUser) return;
    try {
      const updated = await deleteUserGarageRobot(authToken, robotId);
      setGarageRobots(updated);
    } catch {
      // ignore
    }
  };

  const handleEquipGarageRobot = (entry: GarageRobotEntry) => {
    setBlueprint(entry.blueprint);
    setExplodedFactor(0);
    if (pvpRoomState && pvpRoomState.phase === 'lobby' && roomClientRef.current) {
      roomClientRef.current.updateBlueprint(entry.blueprint);
    }
  };

  const handleChangeOnlineWeapon = (nextWeapon: CADWeaponType) => {
    if (!blueprint) return;
    const merged: Omit<RobotCADBlueprint, 'partsList'> = {
      ...blueprint,
      weaponType: nextWeapon,
    };
    const nextBp: RobotCADBlueprint = {
      ...merged,
      partsList: buildDetailedPartsList(merged),
    };
    setBlueprint(nextBp);
    if (pvpRoomState && pvpRoomState.phase === 'lobby' && roomClientRef.current) {
      roomClientRef.current.updateBlueprint(nextBp);
    }
  };

  const handleChangeOnlineColor = (slot: 'primary' | 'accent', hex: string) => {
    if (!blueprint) return;
    const nextBp: RobotCADBlueprint = {
      ...blueprint,
      palette: {
        ...blueprint.palette,
        [slot]: hex,
        ...(slot === 'accent' ? { rim: hex } : {}),
      },
    };
    setBlueprint(nextBp);
    if (pvpRoomState && pvpRoomState.phase === 'lobby' && roomClientRef.current) {
      roomClientRef.current.updateBlueprint(nextBp);
    }
  };

  // Freeze match blueprints per matchId so extra room_state broadcasts NEVER remount BattleArenaViewport mid-match!
  const pvpLockedMatch = useMemo(() => {
    if (!pvpRoomState || pvpRoomState.phase !== 'playing' || !pvpRole || !blueprint) {
      return null;
    }
    const mySlot = pvpRole === 'host' ? pvpRoomState.host : pvpRoomState.guest;
    const oppSlot = pvpRole === 'host' ? pvpRoomState.guest : pvpRoomState.host;
    return {
      myName: mySlot?.name ?? pvpNickname,
      oppName: oppSlot?.name ?? 'OPPONENT',
      myBp: mySlot?.blueprint ?? blueprint,
      oppBp: oppSlot?.blueprint ?? blueprint,
      matchId: pvpRoomState.matchId,
    };
    // Intentionally keyed ONLY on match identity so WebSocket callbacks stay bound cleanly!
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [pvpRoomState?.phase, pvpRoomState?.matchId, pvpRole, pvpMatchKey]);

  const handleCopyRoomCode = async (code: string) => {
    try {
      await navigator.clipboard.writeText(code);
    } catch {
      const ta = document.createElement('textarea');
      ta.value = code;
      document.body.appendChild(ta);
      ta.select();
      document.execCommand('copy');
      document.body.removeChild(ta);
    }
    setPvpCodeCopied(true);
    window.setTimeout(() => setPvpCodeCopied(false), 1800);
  };

  // === Physics Engine Testbed State ===
  const [scenarioId, setScenarioId] = useState<ScenarioId>('sandbox-lab');
  const [testResetCounter, setTestResetCounter] = useState(0);
  const [stepOnceCounter, setStepOnceCounter] = useState(0);
  const [labCommand, setLabCommand] = useState<LabCommand | null>(null);
  const sendLabCommand = (kind: LabCommandKind) => {
    setLabCommand((prev) => ({ seq: (prev?.seq ?? 0) + 1, kind }));
  };
  const [testTelemetry, setTestTelemetry] =
    useState<EngineTelemetry>(INITIAL_TESTBED_TELEMETRY);
  const [debug, setDebug] = useState<DebugViewSettings>({
    showContacts: true,
    showWireframe: false,
    showVelocity: true,
    showCom: true,
    showTrails: true,
    timeScale: 1.0,
    paused: false,
    velocityIterations: 12,
    substeps: 2,
    gravityY: -9.81,
    floorFriction: 0.75,
    globalRestitution: 0.3,
  });

  // Load initial APEX FLIPPER preset -> 66-shape CAD Blueprint + Analyzed PBR Materials
  useEffect(() => {
    const p = PHOTO_PRESETS[0];
    analyzePhotoToCADBlueprint(p.imageUrl, {
      id: p.id,
      name: p.name,
      isPreset: true,
      styleOverride: p.defaultStyle,
      weaponOverride: p.defaultWeapon,
      finishOverride: p.defaultFinish,
      hasWedgeOverride: p.defaultHasWedge,
      hasForksOverride: p.defaultHasForks,
      accentIsEmissive: p.accentIsEmissive,
      accentPlacement: p.accentPlacement,
    }).then((bp) => {
      setBlueprint(bp);
    });
  }, []);

  // Load Rival Enemy CAD Blueprint whenever enemyPresetId changes!
  useEffect(() => {
    const p = PHOTO_PRESETS.find((x) => x.id === enemyPresetId) ?? PHOTO_PRESETS[1];
    analyzePhotoToCADBlueprint(p.imageUrl, {
      id: `enemy-${p.id}`,
      name: p.name,
      isPreset: true,
      styleOverride: p.defaultStyle,
      weaponOverride: p.defaultWeapon,
      finishOverride: p.defaultFinish,
      hasWedgeOverride: p.defaultHasWedge,
      hasForksOverride: p.defaultHasForks,
      accentIsEmissive: p.accentIsEmissive,
      accentPlacement: p.accentPlacement,
    }).then((bp) => {
      setEnemyBlueprint(bp);
    });
  }, [enemyPresetId]);

  const updateBlueprint = (patch: Partial<RobotCADBlueprint>) => {
    setBlueprint((prev) => {
      if (!prev) return prev;
      const merged = { ...prev, ...patch };
      return {
        ...merged,
        partsList: buildDetailedPartsList(merged),
      };
    });
  };

  /** Applies custom paint palette to BOTH preset robots AND photo-uploaded freeform robots live! */
  const applyCustomPalette = (
    patch: Partial<RobotCADBlueprint['palette']>,
    emissiveOverride?: boolean
  ) => {
    setBlueprint((prev) => {
      if (!prev) return prev;
      const nextPalette = { ...prev.palette, ...patch };
      const nextEmissive =
        emissiveOverride !== undefined
          ? emissiveOverride
          : prev.materialProfile.accentIsEmissive;

      const recolorBlock = (blk: import('./cad/types').ScratchBlockSpec) => {
        if (blk.id.includes('skid')) return blk;
        if (blk.partGroup === 'accent' || blk.isEmissive) {
          return {
            ...blk,
            hexColor: patch.accent ?? nextPalette.accent,
            isEmissive: nextEmissive,
          };
        }
        if (blk.partGroup === 'weapon') {
          return {
            ...blk,
            hexColor: patch.accent ?? nextPalette.accent,
          };
        }
        if (blk.partGroup === 'armor') {
          return {
            ...blk,
            hexColor: patch.secondary ?? nextPalette.secondary,
          };
        }
        if (blk.partGroup === 'chassis') {
          return {
            ...blk,
            hexColor: patch.primary ?? nextPalette.primary,
          };
        }
        return blk;
      };

      const nextFreeform = prev.freeformAssembly
        ? {
            ...prev.freeformAssembly,
            chassisBlocks: prev.freeformAssembly.chassisBlocks.map(recolorBlock),
            wheels: prev.freeformAssembly.wheels.map((w) => ({
              ...w,
              rimHex: patch.rim ?? nextPalette.rim,
            })),
            weaponJoints: prev.freeformAssembly.weaponJoints.map((j) => ({
              ...j,
              parts: j.parts.map(recolorBlock),
            })),
          }
        : undefined;

      const nextScratch = prev.scratchBlocks
        ? prev.scratchBlocks.map(recolorBlock)
        : undefined;

      const merged: RobotCADBlueprint = {
        ...prev,
        palette: nextPalette,
        materialProfile: {
          ...prev.materialProfile,
          accentIsEmissive: nextEmissive,
        },
        freeformAssembly: nextFreeform,
        scratchBlocks: nextScratch,
      };
      return {
        ...merged,
        partsList: buildDetailedPartsList(merged),
      };
    });
  };

  /** Resizes wheels live on BOTH preset robots AND custom photo freeform robots (auto-grounded at y=0)! */
  const applyCustomWheelSize = (nextRadius: number, nextWidth?: number) => {
    setBlueprint((prev) => {
      if (!prev) return prev;
      const safeR = Math.round(Math.max(0.2, Math.min(0.7, nextRadius)) * 100) / 100;
      const safeW =
        nextWidth !== undefined
          ? Math.round(Math.max(0.16, Math.min(0.56, nextWidth)) * 100) / 100
          : Math.round(safeR * 0.78 * 100) / 100;
      const ratioR = safeR / Math.max(0.15, prev.wheelRadius);
      const ratioW = safeW / Math.max(0.12, prev.wheelWidth);

      const nextFreeform = prev.freeformAssembly
        ? {
            ...prev.freeformAssembly,
            wheels: prev.freeformAssembly.wheels.map((w) => ({
              ...w,
              radius: Math.round(Math.max(0.18, Math.min(0.72, w.radius * ratioR)) * 100) / 100,
              width: Math.round(Math.max(0.14, Math.min(0.58, w.width * ratioW)) * 100) / 100,
            })),
          }
        : undefined;

      const merged: RobotCADBlueprint = {
        ...prev,
        wheelRadius: safeR,
        wheelWidth: safeW,
        freeformAssembly: nextFreeform,
      };
      return {
        ...merged,
        partsList: buildDetailedPartsList(merged),
      };
    });
  };

  const handleSelectStep = (step: ForgeStep) => {
    setForgeStep(step);
    if (step === 1) {
      setExplodedFactor(0);
      setWeaponTestActive(false);
    } else if (step === 2) {
      setExplodedFactor(0);
      setWeaponTestActive(false);
    } else if (step === 3) {
      setExplodedFactor(0);
      setWeaponTestActive(false);
    } else if (step === 4) {
      setExplodedFactor(0);
      setWeaponTestActive(true);
    } else {
      setExplodedFactor(0);
      setWeaponTestActive(true);
    }
  };

  const handleSelectPreset = async (preset: (typeof PHOTO_PRESETS)[number]) => {
    setUploadError(null);
    const bp = await analyzePhotoToCADBlueprint(preset.imageUrl, {
      id: preset.id,
      name: preset.name,
      isPreset: true,
      styleOverride: preset.defaultStyle,
      weaponOverride: preset.defaultWeapon,
      finishOverride: preset.defaultFinish,
      hasWedgeOverride: preset.defaultHasWedge,
      hasForksOverride: preset.defaultHasForks,
      accentIsEmissive: preset.accentIsEmissive,
      accentPlacement: preset.accentPlacement,
    });
    setBlueprint(bp);
    setExplodedFactor(0);
  };

  const processUploadedFile = async (file: File) => {
    setUploadAnalyzing(true);
    setUploadError(null);
    setUploadElapsedSec(0);
    try {
      const dataUrl = await new Promise<string>((resolve, reject) => {
        const reader = new FileReader();
        reader.onload = () => resolve(String(reader.result));
        reader.onerror = reject;
        reader.readAsDataURL(file);
      });
      setUploadPreviewUrl(dataUrl);
      const cleanName = file.name.replace(/\.[^.]+$/, '').toUpperCase() || 'CUSTOM BOT';
      const bp = await analyzePhotoToCADBlueprint(dataUrl, {
        name: cleanName,
        hintText: uploadHintText,
        isPreset: false,
      });
      setBlueprint(bp);
      setExplodedFactor(0);
      setForgeStep(5);
      setWeaponTestActive(true);
      // Use latest authTokenRef so even if user logged in mid-analysis it still saves to server DB!
      const liveToken = authTokenRef.current;
      if (liveToken) {
        try {
          const updatedGarage = await saveUserGarageRobot(liveToken, bp);
          setGarageRobots(updatedGarage);
          setGarageSavedToast(true);
          window.setTimeout(() => setGarageSavedToast(false), 2000);
        } catch (saveErr) {
          const msg =
            saveErr instanceof Error
              ? saveErr.message
              : '차고지 자동 저장에 실패했습니다. 상단 [차고지에 저장] 버튼을 눌러 주세요.';
          setGarageErrorToast(msg);
          window.setTimeout(() => setGarageErrorToast(null), 4000);
        }
      }
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      setUploadError(msg);
      const h = await checkLocalVisionServerHealth();
      setLocalVisionHealth(h);
    } finally {
      setUploadAnalyzing(false);
      setUploadPreviewUrl(null);
    }
  };

  const handleUploadPhoto = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = ''; // Allow re-uploading the same file
    if (!file) return;
    await processUploadedFile(file);
  };

  const generatedPromptText = buildOptimizedRobotPrompt(promptLang, promptWeapon, promptConcept);

  const handleCopyPrompt = async () => {
    try {
      await navigator.clipboard.writeText(generatedPromptText);
    } catch {
      const ta = document.createElement('textarea');
      ta.value = generatedPromptText;
      document.body.appendChild(ta);
      ta.select();
      document.execCommand('copy');
      document.body.removeChild(ta);
    }
    setPromptCopied(true);
    window.setTimeout(() => setPromptCopied(false), 2000);
  };

  const currentScenario = SCENARIOS.find((s) => s.id === scenarioId) ?? SCENARIOS[0];

  return (
    <div className="w-screen h-screen flex flex-col bg-slate-950 text-slate-100">
      {/* Top Bar */}
      <header className="h-12 bg-slate-900/95 border-b border-slate-800 px-4 flex items-center justify-between shrink-0">
        <div className="flex items-center gap-2.5">
          <div className="w-7 h-7 rounded-lg bg-gradient-to-br from-sky-500 to-indigo-600 flex items-center justify-center font-black text-[11px] text-white shadow-sm">
            BB
          </div>
          <h1 className="text-sm font-bold tracking-tight text-slate-100">
            배틀로봇 공방
          </h1>
        </div>

        {/* 4 Main Mode Tabs */}
        <div className="flex bg-slate-950 p-1 rounded-lg border border-slate-800 gap-1">
          <button
            onClick={() => setActiveTab('forge')}
            className={`flex items-center gap-1.5 px-3 py-1 rounded-md text-xs font-semibold transition ${
              activeTab === 'forge'
                ? 'bg-sky-600 text-white shadow-sm'
                : 'text-slate-400 hover:text-slate-200'
            }`}
          >
            <Wrench className="w-3.5 h-3.5" />
            로봇 공방
          </button>
          <button
            onClick={() => {
              if (blueprint) {
                setArenaResetKey((k) => k + 1);
                setActiveTab('arena');
              }
            }}
            disabled={!blueprint}
            className={`flex items-center gap-1.5 px-3 py-1 rounded-md text-xs font-semibold transition ${
              activeTab === 'arena'
                ? 'bg-rose-600 text-white shadow-sm'
                : 'text-slate-400 hover:text-slate-200 disabled:opacity-40'
            }`}
          >
            <Swords className="w-3.5 h-3.5" />
            AI 연습전
          </button>
          <button
            onClick={() => setActiveTab('pvp')}
            disabled={!blueprint}
            className={`flex items-center gap-1.5 px-3 py-1 rounded-md text-xs font-semibold transition ${
              activeTab === 'pvp'
                ? 'bg-indigo-600 text-white shadow-sm'
                : 'text-slate-400 hover:text-slate-200 disabled:opacity-40'
            }`}
          >
            <Globe className="w-3.5 h-3.5" />
            온라인 대전
            {pvpRoomState && (
              <span className="ml-0.5 w-2 h-2 rounded-full bg-emerald-400 animate-pulse" />
            )}
          </button>
          <button
            onClick={() => setActiveTab('testbed')}
            className={`flex items-center gap-1.5 px-3 py-1 rounded-md text-xs font-semibold transition ${
              activeTab === 'testbed'
                ? 'bg-emerald-600 text-white shadow-sm'
                : 'text-slate-400 hover:text-slate-200'
            }`}
          >
            <Cpu className="w-3.5 h-3.5" />
            물리 연구실
          </button>
        </div>

        <div className="flex items-center gap-2">
          {activeTab === 'pvp' && pvpRoomState && (
            <>
              <span className="px-2.5 py-1 rounded-lg bg-slate-800 border border-slate-700 text-xs font-mono font-semibold text-slate-200">
                방 {pvpRoomState.roomCode} · {pvpRole === 'host' ? '방장' : '게스트'}
              </span>
              {pvpPingMs !== null && (
                <span className="px-2 py-1 rounded-lg bg-slate-800 border border-slate-700 text-[11px] font-mono text-emerald-300 flex items-center gap-1">
                  <Wifi className="w-3 h-3" />
                  {pvpPingMs}ms
                </span>
              )}
              {pvpRoomState.phase === 'playing' && (
                <>
                  <button
                    onClick={() => roomClientRef.current?.requestRematch()}
                    className={`flex items-center gap-1 px-2.5 py-1 rounded-lg text-xs font-semibold border transition ${
                      (pvpRoomState.rematchVotes ?? []).length > 0
                        ? 'bg-amber-950/80 border-amber-400 text-amber-200'
                        : 'bg-slate-800 hover:bg-slate-700 border-slate-700 text-slate-200'
                    }`}
                  >
                    <RotateCcw className="w-3.5 h-3.5 text-amber-400" />
                    재시작
                    {(pvpRoomState.rematchVotes ?? []).length > 0 &&
                      ` (${(pvpRoomState.rematchVotes ?? []).length}/2)`}
                  </button>
                  <button
                    onClick={() => roomClientRef.current?.backToLobby()}
                    className={`px-2.5 py-1 rounded-lg text-xs font-semibold border transition ${
                      (pvpRoomState.lobbyVotes ?? []).length > 0
                        ? 'bg-sky-950/80 border-sky-400 text-sky-200'
                        : 'bg-slate-800 hover:bg-slate-700 border-slate-700 text-slate-200'
                    }`}
                  >
                    대기실로
                    {(pvpRoomState.lobbyVotes ?? []).length > 0 &&
                      ` (${(pvpRoomState.lobbyVotes ?? []).length}/2)`}
                  </button>
                </>
              )}
              <button
                onClick={handleLeaveOnlineRoom}
                className="flex items-center gap-1 px-2.5 py-1 rounded-lg bg-slate-800 hover:bg-rose-900/70 text-xs font-semibold border border-slate-700 text-rose-300 transition"
              >
                <LogOut className="w-3.5 h-3.5" />
                방 나가기
              </button>
            </>
          )}
          {activeTab === 'arena' && (
            <>
              <select
                value={enemyPresetId}
                onChange={(e) => {
                  setEnemyPresetId(e.target.value);
                  setArenaResetKey((k) => k + 1);
                }}
                className="px-2 py-1 rounded-lg bg-slate-800 border border-slate-700 text-xs font-semibold text-slate-200"
              >
                {PHOTO_PRESETS.map((p) => (
                  <option key={p.id} value={p.id}>
                    상대 로봇: {p.name}
                  </option>
                ))}
              </select>
              <button
                onClick={() => setArenaShowContacts((v) => !v)}
                className={`px-2.5 py-1 rounded-lg text-xs font-semibold border transition ${
                  arenaShowContacts
                    ? 'bg-emerald-950 border-emerald-500 text-emerald-300'
                    : 'bg-slate-800 border-slate-700 text-slate-300'
                }`}
              >
                충돌점 보기
              </button>
              <button
                onClick={() => setArenaResetKey((k) => k + 1)}
                className="flex items-center gap-1 px-2.5 py-1 rounded-lg bg-slate-800 hover:bg-slate-700 text-xs font-semibold border border-slate-700"
              >
                <RotateCcw className="w-3.5 h-3.5 text-amber-400" />
                다시 시작
              </button>
            </>
          )}
          {activeTab === 'forge' && blueprint && (
            <div className="flex items-center gap-1.5">
              {authUser && (
                <button
                  onClick={() => void handleSaveCurrentToGarage()}
                  className={`flex items-center gap-1 px-2.5 py-1.5 rounded-lg text-xs font-semibold border transition ${
                    garageSavedToast
                      ? 'bg-emerald-600 border-emerald-400 text-white'
                      : 'bg-slate-800 hover:bg-slate-700 border-slate-700 text-slate-200'
                  }`}
                >
                  {garageSavedToast ? <Check className="w-3.5 h-3.5" /> : <Save className="w-3.5 h-3.5 text-sky-400" />}
                  {garageSavedToast ? '차고지 저장됨' : `차고지에 저장 (${garageRobots.length}/5)`}
                </button>
              )}
              <button
                onClick={() => setActiveTab('pvp')}
                className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-indigo-600 hover:bg-indigo-500 text-white text-xs font-bold shadow-sm transition"
              >
                <Globe className="w-3.5 h-3.5" />
                온라인 대전하기
              </button>
            </div>
          )}

          {/* Account Auth Controls (Sign Up / Log In / Master Mailbox & Notice / Logged-in ID) */}
          <div className="h-5 w-px bg-slate-700/80 mx-0.5" />
          {!authUser ? (
            <div className="flex items-center gap-1.5">
              <button
                type="button"
                onClick={() => setAuthModalMode('register')}
                className="flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-slate-800 hover:bg-slate-700 border border-slate-700 text-xs font-semibold text-sky-300 transition"
              >
                <UserPlus className="w-3.5 h-3.5" />
                회원가입
              </button>
              <button
                type="button"
                onClick={() => setAuthModalMode('login')}
                className="flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-emerald-600 hover:bg-emerald-500 text-xs font-bold text-white shadow-sm transition"
              >
                <KeyRound className="w-3.5 h-3.5" />
                로그인
              </button>
            </div>
          ) : (
            <div className="flex items-center gap-1.5">
              {authUser.role === 'master' && (
                <>
                  <button
                    type="button"
                    onClick={() => setServerNoticeOpen(true)}
                    className="flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-pink-600 hover:bg-pink-500 border border-pink-400/70 text-xs font-bold text-white shadow transition"
                  >
                    <Megaphone className="w-3.5 h-3.5" />
                    공지
                  </button>
                  <button
                    type="button"
                    onClick={() => setMasterMailOpen(true)}
                    className="relative flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-amber-600/90 hover:bg-amber-500 border border-amber-400/70 text-xs font-bold text-slate-950 shadow transition"
                  >
                    <Mail className="w-3.5 h-3.5" />
                    메일함
                    {masterPendingCount > 0 && (
                      <span className="ml-0.5 px-1.5 py-0.2 rounded-full bg-rose-600 text-white text-[10px] font-mono font-black animate-pulse">
                        {masterPendingCount}
                      </span>
                    )}
                  </button>
                </>
              )}
              <span
                className={`px-2.5 py-1 rounded-lg bg-slate-800 border text-xs font-mono font-bold flex items-center gap-1.5 ${
                  isMasterNickname(authUser.id, authUser.role)
                    ? `border-pink-500/70 shadow-[0_0_12px_rgba(244,114,182,0.4)] ${MASTER_NEON_CLASS}`
                    : 'border-slate-700 text-cyan-300'
                }`}
              >
                {authUser.role === 'master' && (
                  <span className="px-1 py-0.2 rounded bg-pink-500/20 border border-pink-400/60 text-pink-300 text-[9px] font-black">
                    MASTER
                  </span>
                )}
                {authUser.id}
              </span>
              <button
                type="button"
                onClick={() => void handleLogout()}
                className="flex items-center gap-1 px-2 py-1.5 rounded-lg bg-slate-800 hover:bg-rose-900/70 border border-slate-700 text-xs font-semibold text-slate-300 hover:text-rose-200 transition"
                title="로그아웃"
              >
                <LogOut className="w-3.5 h-3.5" />
                로그아웃
              </button>
            </div>
          )}
        </div>
      </header>

      {/* ==================== TAB 1: 5-STEP PRECISION CAD FORGE ==================== */}
      {activeTab === 'forge' && (
        <div className="flex-1 flex flex-col min-h-0">
          {/* Interactive 5-Step Pipeline Bar */}
          <div className="bg-slate-900/90 border-b border-slate-800 px-4 py-2 flex items-center gap-2 overflow-x-auto shrink-0">
            {FORGE_STEPS.map((st) => {
              const active = forgeStep === st.step;
              return (
                <button
                  key={st.step}
                  onClick={() => handleSelectStep(st.step)}
                  className={`flex-1 min-w-[170px] text-left px-3 py-1.5 rounded-lg border transition ${
                    active
                      ? 'bg-cyan-950/80 border-cyan-400 ring-1 ring-cyan-400/40'
                      : 'bg-slate-950/70 border-slate-800 hover:border-slate-700'
                  }`}
                >
                  <div className="flex items-center justify-between">
                    <span
                      className={`text-xs font-black ${
                        active ? 'text-cyan-300' : 'text-slate-300'
                      }`}
                    >
                      {st.label}
                    </span>
                    <CheckCircle2
                      className={`w-3.5 h-3.5 ${
                        active ? 'text-emerald-400' : 'text-slate-600'
                      }`}
                    />
                  </div>
                  <div className="text-[10px] text-slate-400 mt-0.5 truncate">{st.desc}</div>
                </button>
              );
            })}
          </div>

          <div className="flex-1 flex min-h-0">
            {/* Left Panel: Photo Upload + My Garage + Built-in Robots */}
            <aside className="w-80 bg-slate-900 border-r border-slate-800 flex flex-col h-full shrink-0 overflow-y-auto p-3 space-y-3">
              <div className="space-y-2">
                <div className="flex items-center justify-between">
                  <h2 className="text-xs font-bold text-slate-100 flex items-center gap-1.5">
                    <ImagePlus className="w-4 h-4 text-sky-400" />
                    사진으로 내 로봇 만들기
                  </h2>
                  <span
                    className={`inline-flex items-center gap-1.5 text-[10px] font-medium px-2 py-0.5 rounded-full border ${
                      localVisionHealth.configured
                        ? 'bg-emerald-950/60 border-emerald-700/60 text-emerald-300'
                        : localVisionHealth.reachable
                        ? 'bg-amber-950/60 border-amber-700/60 text-amber-300'
                        : 'bg-slate-950 border-slate-700 text-slate-400'
                    }`}
                  >
                    <span
                      className={`w-1.5 h-1.5 rounded-full ${
                        localVisionHealth.configured
                          ? 'bg-emerald-400'
                          : localVisionHealth.reachable
                          ? 'bg-amber-400'
                          : 'bg-rose-400'
                      }`}
                    />
                    {localVisionHealth.configured
                      ? '설계 서버 연결됨'
                      : localVisionHealth.reachable
                      ? '키 설정 필요'
                      : '연결 확인 중'}
                  </span>
                </div>

                <p className="text-[11px] text-slate-400 leading-relaxed">
                  로봇 사진을 올리면 형태와 무기를 분석해 3D 로봇으로 조립해 드립니다. 완성된 로봇은 차고지에 자동 저장돼요.
                </p>

                <input
                  type="text"
                  value={uploadHintText}
                  onChange={(e) => setUploadHintText(e.target.value)}
                  disabled={uploadAnalyzing}
                  placeholder="(선택) 특징 메모 · 예: 위에서 내려찍는 원형톱"
                  className="w-full px-2.5 py-1.5 rounded-lg bg-slate-950 border border-slate-700 text-[11px] text-slate-200 placeholder-slate-500 focus:outline-none focus:border-sky-500 disabled:opacity-50"
                />

                <label
                  onDragOver={(e) => {
                    e.preventDefault();
                    if (!uploadAnalyzing) setIsDraggingPhoto(true);
                  }}
                  onDragLeave={() => setIsDraggingPhoto(false)}
                  onDrop={(e) => {
                    e.preventDefault();
                    setIsDraggingPhoto(false);
                    if (uploadAnalyzing) return;
                    const file = e.dataTransfer.files?.[0];
                    if (file && file.type.startsWith('image/')) {
                      void processUploadedFile(file);
                    }
                  }}
                  className={`w-full py-2.5 px-3 rounded-xl text-white text-xs font-bold flex items-center justify-center gap-2 shadow-sm transition border ${
                    uploadAnalyzing
                      ? 'bg-slate-800 border-sky-500/60 cursor-wait text-sky-300'
                      : isDraggingPhoto
                      ? 'bg-emerald-600 border-emerald-300 cursor-pointer'
                      : 'bg-sky-600 hover:bg-sky-500 border-sky-400/50 cursor-pointer'
                  }`}
                >
                  {uploadAnalyzing ? (
                    <>
                      <Loader2 className="w-4 h-4 animate-spin" />
                      로봇을 설계하고 조립하는 중... ({uploadElapsedSec}초)
                    </>
                  ) : (
                    <>
                      <ImagePlus className="w-4 h-4" />
                      사진 선택하거나 여기로 끌어다 놓기
                    </>
                  )}
                  <input
                    type="file"
                    accept="image/*"
                    disabled={uploadAnalyzing}
                    onChange={handleUploadPhoto}
                    className="hidden"
                  />
                </label>

                {uploadError && (
                  <div className="bg-rose-950/70 border border-rose-600/70 rounded-xl p-2.5 text-[11px] text-rose-200 whitespace-pre-line leading-relaxed space-y-1">
                    <div className="font-bold text-rose-300">로봇 설계를 완료하지 못했어요</div>
                    <div>{uploadError}</div>
                  </div>
                )}

                {/* My Saved Custom Robots Garage (Visible ONLY when logged in, max 5 robots!) */}
                {authUser && garageRobots.length > 0 && (
                  <div className="border-t border-slate-800 pt-2.5 space-y-1.5">
                    <div className="text-[11px] font-bold text-sky-300 flex items-center justify-between">
                      <span>내 차고지 ({garageRobots.length}/5)</span>
                      <span className="text-[10px] text-slate-400 font-normal">클릭해서 불러오기</span>
                    </div>
                    <div className="space-y-1 max-h-36 overflow-y-auto pr-0.5">
                      {garageRobots.map((entry) => (
                        <div
                          key={entry.id}
                          className={`flex items-center justify-between gap-2 p-1.5 rounded-lg border transition ${
                            blueprint?.id === entry.id
                              ? 'bg-sky-950/60 border-sky-500'
                              : 'bg-slate-950/80 border-slate-800 hover:border-slate-700'
                          }`}
                        >
                          <button
                            type="button"
                            onClick={() => handleEquipGarageRobot(entry)}
                            className="flex items-center gap-2 min-w-0 flex-1 text-left"
                          >
                            {entry.blueprint.sourceImageUrl ? (
                              <img
                                src={entry.blueprint.sourceImageUrl}
                                alt={entry.blueprint.name}
                                className="w-9 h-9 rounded object-cover bg-white border border-slate-700 shrink-0"
                              />
                            ) : (
                              <div className="w-9 h-9 rounded bg-slate-800 border border-slate-700 flex items-center justify-center text-[9px] font-bold text-sky-300 shrink-0">
                                3D
                              </div>
                            )}
                            <div className="min-w-0">
                              <div className="text-[11px] font-bold text-slate-100 truncate">
                                {entry.blueprint.name}
                              </div>
                              <div className="text-[9px] text-slate-400 truncate">
                                {entry.blueprint.partsList.length}파츠
                              </div>
                            </div>
                          </button>
                          <button
                            type="button"
                            title="차고지에서 삭제"
                            onClick={() => void handleDeleteGarageRobot(entry.id)}
                            className="p-1 rounded text-slate-500 hover:text-rose-400 hover:bg-slate-800 transition shrink-0"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        </div>
                      ))}
                    </div>
                  </div>
                )}

                {/* Friendly Image Prompt Helper */}
                <div className="bg-slate-950/90 border border-slate-800 rounded-xl overflow-hidden">
                  <button
                    type="button"
                    onClick={() => setShowPromptHelper((v) => !v)}
                    className="w-full px-2.5 py-2 flex items-center justify-between text-[11px] font-semibold text-slate-300 hover:bg-slate-900 transition"
                  >
                    <span className="flex items-center gap-1.5">
                      <Copy className="w-3.5 h-3.5 text-sky-400" />
                      로봇 그림 추천 프롬프트 도우미
                    </span>
                    {showPromptHelper ? (
                      <ChevronUp className="w-3.5 h-3.5 text-slate-400" />
                    ) : (
                      <ChevronDown className="w-3.5 h-3.5 text-slate-400" />
                    )}
                  </button>

                  {showPromptHelper && (
                    <div className="px-2.5 pb-2.5 pt-1 space-y-2 border-t border-slate-800 text-[10px]">
                      <div className="flex items-center justify-between gap-1">
                        <span className="text-slate-400">ChatGPT · Gemini · 미드저니용</span>
                        <div className="flex bg-slate-900 rounded p-0.5 border border-slate-700">
                          <button
                            type="button"
                            onClick={() => setPromptLang('en')}
                            className={`px-1.5 py-0.5 rounded text-[9px] font-bold ${
                              promptLang === 'en'
                                ? 'bg-cyan-600 text-white'
                                : 'text-slate-400 hover:text-slate-200'
                            }`}
                          >
                            영어(추천)
                          </button>
                          <button
                            type="button"
                            onClick={() => setPromptLang('ko')}
                            className={`px-1.5 py-0.5 rounded text-[9px] font-bold ${
                              promptLang === 'ko'
                                ? 'bg-cyan-600 text-white'
                                : 'text-slate-400 hover:text-slate-200'
                            }`}
                          >
                            한국어
                          </button>
                        </div>
                      </div>

                      <select
                        value={promptWeapon}
                        onChange={(e) => setPromptWeapon(e.target.value as CADWeaponType)}
                        className="w-full bg-slate-900 border border-slate-700 rounded px-2 py-1 text-[10px] text-amber-300"
                      >
                        {Object.entries(WEAPON_LABELS).map(([k, label]) => (
                          <option key={k} value={k}>
                            무기 구도: {label}
                          </option>
                        ))}
                      </select>

                      <input
                        type="text"
                        value={promptConcept}
                        onChange={(e) => setPromptConcept(e.target.value)}
                        placeholder={
                          promptLang === 'en'
                            ? '색상/컨셉 (예: crimson red & gold armor, heavy tank)'
                            : '색상/컨셉 (예: 진한 빨강 & 골드 장갑, 중장갑 탱크)'
                        }
                        className="w-full px-2 py-1 rounded bg-slate-900 border border-slate-700 text-[10px] text-slate-200 placeholder-slate-500 focus:outline-none focus:border-cyan-500"
                      />

                      <textarea
                        readOnly
                        rows={4}
                        value={generatedPromptText}
                        onFocus={(e) => e.currentTarget.select()}
                        className="w-full p-2 rounded bg-slate-900 border border-slate-800 text-[10px] text-slate-300 font-mono leading-relaxed resize-none focus:outline-none focus:border-cyan-500"
                      />

                      <button
                        type="button"
                        onClick={() => void handleCopyPrompt()}
                        className={`w-full py-1.5 rounded-lg text-[11px] font-black flex items-center justify-center gap-1.5 transition ${
                          promptCopied
                            ? 'bg-emerald-600 text-white'
                            : 'bg-slate-800 hover:bg-cyan-700 text-cyan-200 border border-cyan-600/50'
                        }`}
                      >
                        {promptCopied ? (
                          <>
                            <Check className="w-3.5 h-3.5" />
                            복사 완료! AI에 붙여넣어 이미지를 생성하세요
                          </>
                        ) : (
                          <>
                            <Copy className="w-3.5 h-3.5" />
                            최적화 프롬프트 원클릭 복사
                          </>
                        )}
                      </button>
                    </div>
                  )}
                </div>

                {blueprint?.recognitionReport?.isCustomUpload && (
                  <div className="bg-emerald-950/60 border border-emerald-600/60 rounded-xl p-2 text-[10px] space-y-1.5">
                    <div className="font-black text-emerald-300 flex items-center justify-between">
                      <span>✅ 1단계 사진 분석 → 설계도·조립 완료</span>
                      <span className="font-mono text-[9px] text-cyan-300">
                        {blueprint.partsList.length}파츠
                      </span>
                    </div>
                    {blueprint.recognitionReport.analysisChecklist ? (
                      <ul className="space-y-0.5 text-[9px] text-slate-200 leading-snug bg-slate-950/70 p-1.5 rounded border border-emerald-800/50">
                        {blueprint.recognitionReport.analysisChecklist.map((line, i) => (
                          <li key={i}>{line}</li>
                        ))}
                      </ul>
                    ) : (
                      <div className="text-slate-200">
                        차체: <strong>{blueprint.recognitionReport.detectedStyleLabel}</strong> · 무기:{' '}
                        <strong className="text-amber-300">
                          {blueprint.recognitionReport.detectedWeaponLabel}
                        </strong>
                      </div>
                    )}
                    <div className="flex items-center gap-1.5 pt-0.5">
                      <span className="text-[9px] text-slate-400">추출 색상:</span>
                      {blueprint.recognitionReport.dominantColorsHex.map((hex, i) => (
                        <span
                          key={i}
                          className="w-4 h-4 rounded border border-slate-500 inline-block"
                          style={{ backgroundColor: hex }}
                          title={hex}
                        />
                      ))}
                    </div>
                  </div>
                )}
              </div>

              <div className="border-t border-slate-800 pt-2.5 space-y-1.5">
                <div className="text-[11px] font-bold text-amber-400">
                  AI 배틀로봇 6종 (58~66파츠 · 12~14종 도형)
                </div>
                {PHOTO_PRESETS.map((item) => (
                  <button
                    key={item.id}
                    onClick={() => handleSelectPreset(item)}
                    className={`w-full text-left p-2 rounded-xl border transition flex items-center gap-2.5 ${
                      blueprint?.sourceImageUrl === item.imageUrl
                        ? 'bg-cyan-950/50 border-cyan-500 ring-1 ring-cyan-500/40'
                        : 'bg-slate-800/70 border-slate-700/70 hover:bg-slate-800'
                    }`}
                  >
                    <img
                      src={item.imageUrl}
                      alt={item.name}
                      className="w-12 h-12 rounded-lg object-cover bg-white shrink-0 border border-slate-600"
                    />
                    <div className="min-w-0">
                      <div className="text-xs font-black text-slate-100 truncate">
                        {item.name}
                      </div>
                      <span className="inline-block text-[9px] px-1.5 py-0.5 rounded bg-slate-900 text-amber-300 border border-slate-700 mt-0.5">
                        {item.badge}
                      </span>
                    </div>
                  </button>
                ))}
              </div>

              {/* Full 50+ Multi-Shape & 5-Material Durability BOM */}
              {blueprint && (
                <div className="border-t border-slate-800 pt-2.5 flex-1 flex flex-col min-h-0">
                  <div className="text-[11px] font-bold text-emerald-400 flex items-center justify-between mb-1">
                    <span className="flex items-center gap-1">
                      <Layers className="w-3.5 h-3.5" />
                      5대 물질·내구도 BOM
                    </span>
                    <span className="font-mono bg-emerald-950 border border-emerald-700/60 px-1.5 py-0.5 rounded text-[10px]">
                      {new Set(blueprint.partsList.map((p) => p.primitive)).size}종 ·{' '}
                      {blueprint.partsList.length}블럭
                    </span>
                  </div>
                  {/* 5 Material Categories Breakdown */}
                  <div className="grid grid-cols-2 gap-1 mb-1.5">
                    {(Object.keys(MATERIAL_CATEGORY_SPECS) as StructuralCategory[]).map((cat) => {
                      const spec = MATERIAL_CATEGORY_SPECS[cat];
                      const count = blueprint.partsList.filter(
                        (p) => p.structuralCategory === cat
                      ).length;
                      return (
                        <div
                          key={cat}
                          className={`text-[9px] px-1.5 py-0.5 rounded border flex justify-between font-mono ${spec.colorClass}`}
                        >
                          <span className="truncate">{spec.shortLabel}</span>
                          <span className="font-bold">{count}</span>
                        </div>
                      );
                    })}
                  </div>
                  <div className="space-y-1 overflow-y-auto pr-1 flex-1">
                    {blueprint.partsList.map((part, idx) => {
                      const catSpec = MATERIAL_CATEGORY_SPECS[part.structuralCategory];
                      return (
                        <div
                          key={part.id}
                          className="flex items-center justify-between bg-slate-950/90 px-2 py-1 rounded border border-slate-800 text-[10px] gap-1"
                        >
                          <span className="text-slate-200 truncate">
                            <span className="text-slate-500 font-mono mr-1">
                              {(idx + 1).toString().padStart(2, '0')}
                            </span>
                            {part.name}
                          </span>
                          <div className="flex items-center gap-1 shrink-0">
                            <span className="text-[9px] font-mono text-slate-400">
                              {part.durabilityHp}HP
                            </span>
                            <span
                              className={`text-[8px] px-1 py-0.5 rounded border font-mono ${catSpec.colorClass}`}
                              title={`${catSpec.label} · ${PRIMITIVE_LABELS[part.primitive]}`}
                            >
                              {catSpec.shortLabel}
                            </span>
                          </div>
                        </div>
                      );
                    })}
                  </div>
                </div>
              )}
            </aside>

            {/* Center: Step 1 Full Blueprint Drafting Sheet OR Steps 2~5 Live 3D Workshop Viewport */}
            <main className="flex-1 relative min-w-0 bg-slate-950">
              {blueprint && forgeStep === 1 ? (
                /* === STEP 1: FULL-STAGE PHOTO ANALYSIS & 2D ENGINEERING BLUEPRINT SHEET === */
                <div className="w-full h-full overflow-y-auto p-5 bg-[#050d1a]">
                  <div className="max-w-5xl mx-auto space-y-4">
                    <div className="flex items-center justify-between flex-wrap gap-3 border-b border-slate-800 pb-3">
                      <div>
                        <div className="text-[11px] font-semibold text-sky-400">
                          1단계 · 사진 분석 설계도
                        </div>
                        <h2 className="text-xl font-bold text-white mt-0.5">
                          {blueprint.name} — 정밀 부품 설계 청사진
                        </h2>
                      </div>
                      <button
                        onClick={() => handleSelectStep(2)}
                        className="px-4 py-2 rounded-xl bg-sky-600 hover:bg-sky-500 text-white text-xs font-bold shadow transition"
                      >
                        2단계: 이 설계도로 3D 조립 보기 →
                      </button>
                    </div>

                    <div className="grid grid-cols-1 lg:grid-cols-12 gap-4 items-start">
                      {/* Left 7 cols: Enlarged Crisp 2D Engineering Blueprint (Top Plan + Side Elevation) */}
                      <div className="lg:col-span-7">
                        <BlueprintDiagram2D blueprint={blueprint} large />
                      </div>

                      {/* Right 5 cols: Source Photo + Real Photo Engineering Analysis Report + Specs */}
                      <div className="lg:col-span-5 space-y-4">
                        <div className="bg-slate-900 border border-slate-800 rounded-xl p-3 space-y-2">
                          <div className="flex items-center justify-between text-xs font-bold text-slate-200">
                            <span>분석 대상 원본 사진</span>
                            <span className="font-mono text-[11px] text-sky-300">
                              {blueprint.chassisWidth.toFixed(2)} × {blueprint.chassisLength.toFixed(2)} × {blueprint.chassisHeight.toFixed(2)}m
                            </span>
                          </div>
                          {blueprint.sourceImageUrl ? (
                            <img
                              src={blueprint.sourceImageUrl}
                              alt={blueprint.name}
                              className="w-full h-44 object-contain bg-white rounded-lg border border-slate-700"
                            />
                          ) : (
                            <div className="w-full h-36 rounded-lg bg-slate-950 border border-slate-800 flex items-center justify-center text-xs text-slate-500">
                              저장된 커스텀 3D 도면
                            </div>
                          )}
                        </div>

                        <div className="bg-slate-900 border border-slate-800 rounded-xl p-3.5 space-y-2.5">
                          <div className="text-xs font-bold text-emerald-400">
                            사진 분석 설계 노트
                          </div>
                          {blueprint.recognitionReport?.analysisChecklist &&
                          blueprint.recognitionReport.analysisChecklist.length > 0 ? (
                            <ul className="space-y-1.5 text-xs text-slate-200 leading-relaxed">
                              {blueprint.recognitionReport.analysisChecklist.map((line, i) => (
                                <li
                                  key={i}
                                  className="bg-slate-950/80 border border-slate-800 rounded-lg px-2.5 py-1.5"
                                >
                                  {line}
                                </li>
                              ))}
                            </ul>
                          ) : (
                            <div className="text-xs text-slate-300 space-y-1.5 bg-slate-950/80 border border-slate-800 rounded-lg p-2.5 leading-relaxed">
                              <div>• 차체 구조: {CHASSIS_STYLE_LABELS[blueprint.chassisStyle]}</div>
                              <div>• 주 무장: {WEAPON_LABELS[blueprint.weaponType]}</div>
                              <div>• 바퀴 직경: Ø{(blueprint.wheelRadius * 2).toFixed(2)}m (지면 y=0 자동 접지)</div>
                              <div>• 구성 부품: 총 {blueprint.partsList.length}개 파츠 · {new Set(blueprint.partsList.map((p) => p.primitive)).size}종 도형</div>
                            </div>
                          )}

                          {blueprint.recognitionReport?.pass1Report && (
                            <details className="text-[11px] text-slate-400 bg-slate-950/70 border border-slate-800 rounded-lg p-2.5">
                              <summary className="cursor-pointer font-semibold text-sky-300">
                                상세 공학 분석 원문 펼치기
                              </summary>
                              <pre className="mt-2 whitespace-pre-wrap font-sans text-[11px] text-slate-300 leading-relaxed max-h-56 overflow-y-auto">
                                {blueprint.recognitionReport.pass1Report}
                              </pre>
                            </details>
                          )}
                        </div>
                      </div>
                    </div>
                  </div>
                </div>
              ) : (
                blueprint && (
                  <CADForgePreview3D
                    blueprint={blueprint}
                    forgeStep={forgeStep}
                    explodedFactor={explodedFactor}
                    weaponTestActive={weaponTestActive}
                    showColliderBox={showColliderBox}
                    onAlignmentReport={setAlignmentReport}
                    onSwatchesReady={setSwatches}
                  />
                )
              )}

              {/* Unmistakable Full-Viewport Crafting Progress Overlay while building from uploaded photo */}
              {uploadAnalyzing && (
                <div className="absolute inset-0 z-30 bg-slate-950/85 backdrop-blur-md flex items-center justify-center p-6">
                  <div className="w-full max-w-md bg-slate-900 border border-slate-700 rounded-2xl p-6 shadow-2xl space-y-5">
                    <div className="flex items-center gap-4">
                      {uploadPreviewUrl ? (
                        <div className="relative shrink-0">
                          <img
                            src={uploadPreviewUrl}
                            alt="업로드한 로봇 사진"
                            className="w-20 h-20 rounded-xl object-cover bg-white border-2 border-sky-400"
                          />
                          <div className="absolute -bottom-1.5 -right-1.5 w-7 h-7 rounded-full bg-sky-600 border-2 border-slate-900 flex items-center justify-center">
                            <Loader2 className="w-4 h-4 text-white animate-spin" />
                          </div>
                        </div>
                      ) : (
                        <div className="w-16 h-16 rounded-xl bg-sky-950 border border-sky-500/60 flex items-center justify-center shrink-0">
                          <Loader2 className="w-8 h-8 text-sky-400 animate-spin" />
                        </div>
                      )}
                      <div>
                        <h3 className="text-base font-bold text-white">
                          사진으로 3D 로봇을 만들고 있어요
                        </h3>
                        <p className="text-xs text-slate-400 mt-1">
                          보통 30~50초 정도 걸립니다. 잠시만 기다려 주세요.
                        </p>
                      </div>
                    </div>

                    {/* Smooth animated progress bar + elapsed clock */}
                    <div className="space-y-1.5">
                      <div className="flex justify-between text-xs font-mono">
                        <span className="text-sky-300 font-semibold">
                          진행률 {Math.min(95, Math.round((uploadElapsedSec / 48) * 92 + 6))}%
                        </span>
                        <span className="text-slate-400">
                          경과 {Math.floor(uploadElapsedSec / 60).toString().padStart(2, '0')}:
                          {(uploadElapsedSec % 60).toString().padStart(2, '0')}
                        </span>
                      </div>
                      <div className="w-full h-2.5 bg-slate-950 rounded-full overflow-hidden border border-slate-800">
                        <div
                          className="h-full bg-gradient-to-r from-sky-500 via-indigo-500 to-cyan-400 transition-all duration-700"
                          style={{
                            width: `${Math.min(95, Math.round((uploadElapsedSec / 48) * 92 + 6))}%`,
                          }}
                        />
                      </div>
                    </div>

                    {/* 4 Friendly Stage Indicators */}
                    <div className="space-y-2 text-xs">
                      {[
                        { label: '1. 사진 불러오기 및 윤곽 확인', at: 0, doneAt: 4 },
                        { label: '2. 차체 · 장갑 · 바퀴 · 무기 구조 분석', at: 4, doneAt: 18 },
                        { label: '3. 3D 도면 파츠와 관절 메커니즘 설계', at: 18, doneAt: 42 },
                        { label: '4. 3D 조립 및 바닥 수평 · 물리 연결', at: 42, doneAt: 999 },
                      ].map((stage) => {
                        const isDone = uploadElapsedSec >= stage.doneAt;
                        const isActive = uploadElapsedSec >= stage.at && !isDone;
                        return (
                          <div
                            key={stage.label}
                            className={`flex items-center gap-2.5 px-3 py-2 rounded-xl border transition ${
                              isDone
                                ? 'bg-emerald-950/30 border-emerald-800/60 text-emerald-300'
                                : isActive
                                ? 'bg-sky-950/50 border-sky-500/70 text-white font-semibold'
                                : 'bg-slate-950/50 border-slate-800/60 text-slate-500'
                            }`}
                          >
                            {isDone ? (
                              <CheckCircle2 className="w-4 h-4 text-emerald-400 shrink-0" />
                            ) : isActive ? (
                              <Loader2 className="w-4 h-4 text-sky-400 animate-spin shrink-0" />
                            ) : (
                              <div className="w-4 h-4 rounded-full border border-slate-700 shrink-0" />
                            )}
                            <span>{stage.label}</span>
                          </div>
                        );
                      })}
                    </div>
                  </div>
                </div>
              )}

              {/* Left Overlay (Steps 2~5 only): Compact Source Photo + Mini Blueprint */}
              {blueprint && forgeStep !== 1 && (
                <div className="absolute top-3 left-3 flex flex-col gap-2 pointer-events-none">
                  <div className="bg-slate-900/90 border border-slate-700 rounded-xl p-2 shadow-2xl backdrop-blur w-56">
                    <div className="text-[10px] font-bold text-slate-300 mb-1 flex justify-between">
                      <span>원본 사진</span>
                      <span className="text-sky-300">
                        {blueprint.partsList.length}파츠
                      </span>
                    </div>
                    {blueprint.sourceImageUrl ? (
                      <img
                        src={blueprint.sourceImageUrl}
                        alt="Source Photo"
                        className="w-full h-24 object-contain bg-white rounded border border-slate-700"
                      />
                    ) : (
                      <div className="w-full h-20 rounded bg-slate-950 flex items-center justify-center text-[10px] text-slate-500">
                        커스텀 도면
                      </div>
                    )}
                  </div>
                  {forgeStep === 2 && <BlueprintDiagram2D blueprint={blueprint} />}
                </div>
              )}

              {/* Top-Right Automated Ground, Alignment & Step 4 Weapon Safety Verification Cards */}
              {alignmentReport && forgeStep !== 1 && (
                <div className="absolute top-3 right-3 flex flex-col gap-2 w-64">
                  <div className="bg-slate-950/90 border border-emerald-700/60 rounded-xl p-2.5 shadow-2xl backdrop-blur text-[11px] font-mono space-y-1">
                    <div className="font-sans font-bold text-xs text-emerald-400 flex items-center justify-between border-b border-slate-800 pb-1">
                      <span>수평 · 접지 상태</span>
                      <span className="px-1.5 py-0.5 rounded bg-emerald-950 text-emerald-300 text-[10px]">
                        {alignmentReport.wheelsGroundedPass ? '정상' : '점검'}
                      </span>
                    </div>
                    <div className="flex justify-between">
                      <span className="text-slate-400">바퀴 접지 오차:</span>
                      <span className="text-emerald-300">
                        {alignmentReport.maxWheelGroundErrorM.toFixed(4)} m
                      </span>
                    </div>
                    <div className="flex justify-between">
                      <span className="text-slate-400">차체 지상고:</span>
                      <span className="text-sky-300">
                        {(alignmentReport.chassisClearanceM * 100).toFixed(1)} cm
                      </span>
                    </div>
                    <div className="flex justify-between">
                      <span className="text-slate-400">수평 기울기:</span>
                      <span className="text-emerald-300">{alignmentReport.tiltDeg.toFixed(1)}°</span>
                    </div>
                    <div className="flex justify-between">
                      <span className="text-slate-400">총 부품 수:</span>
                      <span className="text-amber-300 font-bold">
                        {alignmentReport.totalShapeCount} 개
                      </span>
                    </div>
                  </div>

                  {/* Step 4 Live Weapon Overlap, Center-of-Mass Stability & Reach Verification */}
                  {forgeStep === 4 && blueprint && (() => {
                    const safety = evaluateWeaponEngineeringSafety(blueprint);
                    return (
                      <div
                        className={`bg-slate-950/92 rounded-xl p-2.5 shadow-2xl backdrop-blur text-[11px] space-y-2 border ${
                          safety.allPassed ? 'border-sky-500/60' : 'border-amber-500/70'
                        }`}
                      >
                        <div className="font-bold text-xs text-sky-300 flex items-center justify-between border-b border-slate-800 pb-1">
                          <span>4단계 무기 안전 점검</span>
                          <span
                            className={`px-1.5 py-0.5 rounded text-[10px] font-mono ${
                              safety.allPassed
                                ? 'bg-emerald-950 text-emerald-300'
                                : 'bg-amber-950 text-amber-300'
                            }`}
                          >
                            {safety.allPassed ? '전체 통과' : '주의 항목'}
                          </span>
                        </div>

                        <div className="space-y-1">
                          <div className="flex items-center justify-between">
                            <span className="text-slate-400 font-semibold">차체 겹침(간섭)</span>
                            <span
                              className={`text-[10px] font-bold font-mono ${
                                safety.chassisClearanceOk ? 'text-emerald-300' : 'text-rose-400'
                              }`}
                            >
                              {safety.isRingException
                                ? '링 구조 허용'
                                : safety.chassisClearanceOk
                                ? `여유 +${safety.clearanceM.toFixed(2)}m`
                                : `겹침 ${Math.abs(safety.clearanceM).toFixed(2)}m`}
                            </span>
                          </div>
                          <div className="text-[10px] text-slate-300 leading-snug">
                            {safety.overlapLabel}
                          </div>
                        </div>

                        <div className="space-y-1 border-t border-slate-800/80 pt-1.5">
                          <div className="flex items-center justify-between">
                            <span className="text-slate-400 font-semibold">작동 시 무게중심(CoM)</span>
                            <span
                              className={`text-[10px] font-bold font-mono ${
                                safety.comStabilityOk ? 'text-emerald-300' : 'text-amber-300'
                              }`}
                            >
                              이동 {safety.comShiftM.toFixed(2)}m · {safety.comSupportPct}%
                            </span>
                          </div>
                          <div className="w-full h-1.5 bg-slate-900 rounded-full overflow-hidden">
                            <div
                              className={`h-full transition-all ${
                                safety.comStabilityOk ? 'bg-emerald-400' : 'bg-amber-400'
                              }`}
                              style={{ width: `${Math.min(100, safety.comSupportPct)}%` }}
                            />
                          </div>
                          <div className="text-[10px] text-slate-300 leading-snug">
                            {safety.comLabel}
                          </div>
                        </div>

                        <div className="space-y-0.5 border-t border-slate-800/80 pt-1.5">
                          <div className="flex items-center justify-between">
                            <span className="text-slate-400 font-semibold">상대 타격 리치</span>
                            <span
                              className={`text-[10px] font-bold font-mono ${
                                safety.reachOk ? 'text-emerald-300' : 'text-amber-300'
                              }`}
                            >
                              {safety.forwardReachM >= 0 ? '+' : ''}
                              {safety.forwardReachM.toFixed(2)}m
                            </span>
                          </div>
                          <div className="text-[10px] text-slate-300 leading-snug">
                            {safety.reachLabel}
                          </div>
                        </div>
                      </div>
                    );
                  })()}
                </div>
              )}

              {/* Step-Contextual Bottom Interactive Toolbar (Steps 2, 3, 4, 5!) */}
              {blueprint && forgeStep !== 1 && (
                <div className="absolute bottom-4 left-1/2 -translate-x-1/2 bg-slate-900/95 border border-slate-700 px-4 py-2.5 rounded-2xl shadow-2xl flex items-center gap-3 backdrop-blur max-w-[95%] flex-wrap justify-center">
                  {forgeStep === 2 && (
                    <>
                      <span className="text-xs font-bold text-sky-300">
                        2단계 · 3D 부품 조립 상태
                      </span>
                      <div className="flex items-center gap-2 border-l border-slate-700 pl-3">
                        <span className="text-[11px] font-semibold text-slate-300 whitespace-nowrap">
                          조립 ↔ 분해도
                        </span>
                        <input
                          type="range"
                          min={0}
                          max={1}
                          step={0.05}
                          value={explodedFactor}
                          onChange={(e) => setExplodedFactor(Number(e.target.value))}
                          className="w-28 accent-sky-500"
                        />
                      </div>
                      <button
                        onClick={() => handleSelectStep(3)}
                        className="px-3 py-1 rounded-lg bg-sky-600 hover:bg-sky-500 text-white text-xs font-bold transition"
                      >
                        3단계: 바퀴·수평 조절 →
                      </button>
                    </>
                  )}

                  {forgeStep === 3 && (
                    <>
                      <span className="text-xs font-bold text-emerald-300">
                        3단계 · 바퀴 크기 &amp; 수평 조절
                      </span>
                      <div className="flex items-center gap-2 border-l border-slate-700 pl-3">
                        <span className="text-[11px] text-slate-300 whitespace-nowrap">
                          바퀴 지름 <strong className="text-amber-300 font-mono">Ø{(blueprint.wheelRadius * 2).toFixed(2)}m</strong>
                        </span>
                        <input
                          type="range"
                          min={0.22}
                          max={0.68}
                          step={0.02}
                          value={blueprint.wheelRadius}
                          onChange={(e) => applyCustomWheelSize(Number(e.target.value))}
                          className="w-28 accent-amber-500"
                        />
                      </div>
                      <div className="flex items-center gap-2 border-l border-slate-700 pl-3">
                        <span className="text-[11px] text-slate-300 whitespace-nowrap">
                          바퀴 폭 <strong className="text-sky-300 font-mono">{blueprint.wheelWidth.toFixed(2)}m</strong>
                        </span>
                        <input
                          type="range"
                          min={0.18}
                          max={0.54}
                          step={0.02}
                          value={blueprint.wheelWidth}
                          onChange={(e) =>
                            applyCustomWheelSize(blueprint.wheelRadius, Number(e.target.value))
                          }
                          className="w-24 accent-sky-500"
                        />
                      </div>
                      <button
                        onClick={() => handleSelectStep(4)}
                        className="px-3 py-1 rounded-lg bg-emerald-600 hover:bg-emerald-500 text-white text-xs font-bold transition"
                      >
                        4단계: 무기 시운전 →
                      </button>
                    </>
                  )}

                  {forgeStep === 4 && (
                    <>
                      <button
                        onClick={() => setWeaponTestActive((v) => !v)}
                        className={`px-3.5 py-1.5 rounded-lg text-xs font-bold flex items-center gap-1.5 transition ${
                          weaponTestActive
                            ? 'bg-rose-600 hover:bg-rose-500 text-white'
                            : 'bg-slate-800 hover:bg-slate-700 text-slate-200'
                        }`}
                      >
                        <Zap className="w-3.5 h-3.5" />
                        {weaponTestActive ? '무기 · 휠 시운전 중 (클릭 시 정지)' : '무기 시운전 시작'}
                      </button>
                      <button
                        onClick={() => setShowColliderBox((v) => !v)}
                        className={`px-2.5 py-1.5 rounded-lg text-[11px] font-semibold border transition ${
                          showColliderBox
                            ? 'bg-emerald-950 border-emerald-500 text-emerald-300'
                            : 'bg-slate-800 border-slate-700 text-slate-300'
                        }`}
                      >
                        물리 판정 박스
                      </button>
                      <button
                        onClick={() => handleSelectStep(5)}
                        className="px-3 py-1.5 rounded-lg bg-amber-600 hover:bg-amber-500 text-white text-xs font-bold transition"
                      >
                        5단계: 자유 도색 →
                      </button>
                    </>
                  )}

                  {forgeStep === 5 && (
                    <>
                      <span className="text-xs font-bold text-amber-300 flex items-center gap-1">
                        <Palette className="w-3.5 h-3.5" />
                        빠른 도색 팔레트
                      </span>
                      <div className="flex items-center gap-1.5 border-l border-slate-700 pl-3">
                        {CUSTOM_PAINT_PRESETS.slice(0, 6).map((preset) => (
                          <button
                            key={preset.name}
                            type="button"
                            title={preset.name}
                            onClick={() =>
                              applyCustomPalette(
                                {
                                  primary: preset.primary,
                                  secondary: preset.secondary,
                                  accent: preset.accent,
                                  rim: preset.rim,
                                  rimInner: preset.rimInner,
                                },
                                preset.emissive
                              )
                            }
                            className="w-6 h-6 rounded-full border-2 border-slate-600 hover:scale-110 hover:border-white transition overflow-hidden flex"
                          >
                            <span className="w-1/2 h-full" style={{ backgroundColor: preset.primary }} />
                            <span className="w-1/2 h-full" style={{ backgroundColor: preset.accent }} />
                          </button>
                        ))}
                      </div>
                      <button
                        onClick={() => setWeaponTestActive((v) => !v)}
                        className={`px-2.5 py-1 rounded-lg text-[11px] font-semibold border transition ${
                          weaponTestActive
                            ? 'bg-rose-950 border-rose-500 text-rose-300'
                            : 'bg-slate-800 border-slate-700 text-slate-300'
                        }`}
                      >
                        {weaponTestActive ? '무기 가동 중' : '무기 정지'}
                      </button>
                    </>
                  )}
                </div>
              )}
            </main>

            {/* Right Panel: Step 5 Custom Paint Palette Studio + Parametric Controls */}
            <aside className="w-80 bg-slate-900 border-l border-slate-800 p-3 flex flex-col gap-3 shrink-0 overflow-y-auto">
              <div className="border-b border-slate-800 pb-2">
                <h2 className="text-xs font-bold text-amber-400 flex items-center gap-1.5">
                  <Palette className="w-4 h-4" />
                  5단계 · 자유 도색 팔레트 &amp; 질감
                </h2>
                <p className="text-[11px] text-slate-400 mt-0.5">
                  추천 팔레트를 고르거나 부위별 색상을 직접 지정해 나만의 로봇으로 도색해 보세요.
                </p>
              </div>

              {blueprint && (
                <>
                  {/* Custom Color Palette Studio */}
                  <div className="bg-slate-950 p-2.5 rounded-xl border border-slate-800 space-y-2.5 text-[11px]">
                    {/* 8 One-Click Theme Palettes */}
                    <div className="space-y-1">
                      <div className="text-[10px] font-semibold text-slate-400">
                        추천 컬러 팔레트 (원클릭 적용)
                      </div>
                      <div className="grid grid-cols-4 gap-1.5">
                        {CUSTOM_PAINT_PRESETS.map((preset) => (
                          <button
                            key={preset.name}
                            type="button"
                            onClick={() =>
                              applyCustomPalette(
                                {
                                  primary: preset.primary,
                                  secondary: preset.secondary,
                                  accent: preset.accent,
                                  rim: preset.rim,
                                  rimInner: preset.rimInner,
                                },
                                preset.emissive
                              )
                            }
                            className="p-1 rounded-lg bg-slate-900 hover:bg-slate-800 border border-slate-800 hover:border-slate-600 transition text-left space-y-1"
                          >
                            <div className="flex h-3 rounded overflow-hidden border border-slate-700">
                              <span className="flex-1" style={{ backgroundColor: preset.primary }} />
                              <span className="flex-1" style={{ backgroundColor: preset.secondary }} />
                              <span className="flex-1" style={{ backgroundColor: preset.accent }} />
                            </div>
                            <div className="text-[9px] text-slate-300 truncate text-center">
                              {preset.name}
                            </div>
                          </button>
                        ))}
                      </div>
                    </div>

                    {/* 5 Individual Custom Color Pickers */}
                    <div className="space-y-1 pt-1 border-t border-slate-800">
                      <div className="text-[10px] font-semibold text-slate-400">
                        부위별 자유 색상 지정
                      </div>
                      <div className="grid grid-cols-5 gap-1">
                        {[
                          { key: 'primary' as const, label: '주장갑' },
                          { key: 'secondary' as const, label: '보조' },
                          { key: 'accent' as const, label: '포인트' },
                          { key: 'rim' as const, label: '휠림' },
                          { key: 'rimInner' as const, label: '허브' },
                        ].map((slot) => (
                          <label
                            key={slot.key}
                            className="flex flex-col items-center gap-0.5 bg-slate-900 hover:bg-slate-800 p-1 rounded border border-slate-800 cursor-pointer"
                          >
                            <input
                              type="color"
                              value={blueprint.palette[slot.key]}
                              onChange={(e) =>
                                applyCustomPalette({ [slot.key]: e.target.value })
                              }
                              className="w-7 h-5 bg-transparent cursor-pointer"
                            />
                            <span className="text-[9px] text-slate-400">{slot.label}</span>
                          </label>
                        ))}
                      </div>
                    </div>

                    {/* Surface Finish + Neon Glow Toggle */}
                    <div className="flex items-center gap-1.5 pt-1 border-t border-slate-800">
                      <select
                        value={blueprint.materialProfile.finish}
                        onChange={(e) => {
                          const f = e.target.value as SurfaceFinish;
                          updateBlueprint({
                            materialProfile: {
                              ...blueprint.materialProfile,
                              finish: f,
                              finishLabel: finishLabelOf(f),
                              metalness: f === 'brushed-gunmetal' ? 0.78 : f === 'matte-titanium' ? 0.48 : 0.64,
                              roughness: f === 'brushed-gunmetal' ? 0.34 : f === 'matte-titanium' ? 0.56 : 0.32,
                            },
                          });
                        }}
                        className="flex-1 bg-slate-900 border border-slate-700 rounded px-2 py-1 text-[11px] text-slate-200"
                      >
                        <option value="brushed-gunmetal">브러시드 메탈</option>
                        <option value="matte-titanium">무광 티타늄</option>
                        <option value="metallic-paint">유광 컴뱃 도장</option>
                      </select>
                      <button
                        type="button"
                        onClick={() =>
                          applyCustomPalette({}, !blueprint.materialProfile.accentIsEmissive)
                        }
                        className={`px-2 py-1 rounded text-[10px] font-bold border shrink-0 transition ${
                          blueprint.materialProfile.accentIsEmissive
                            ? 'bg-sky-950 border-sky-500 text-sky-300'
                            : 'bg-slate-900 border-slate-700 text-slate-400'
                        }`}
                      >
                        발광 {blueprint.materialProfile.accentIsEmissive ? 'ON' : 'OFF'}
                      </button>
                    </div>

                    {swatches && (
                      <div className="grid grid-cols-3 gap-1.5">
                        <div className="text-center">
                          <img
                            src={swatches.armorPrimary}
                            alt="주장갑"
                            className="w-full h-9 object-cover rounded border border-slate-700"
                          />
                          <span className="text-[9px] text-slate-400">주장갑</span>
                        </div>
                        <div className="text-center">
                          <img
                            src={swatches.steelMachined}
                            alt="가공 스틸"
                            className="w-full h-9 object-cover rounded border border-slate-700"
                          />
                          <span className="text-[9px] text-slate-400">가공 스틸</span>
                        </div>
                        <div className="text-center">
                          <img
                            src={swatches.accent}
                            alt="포인트"
                            className="w-full h-9 object-cover rounded border border-slate-700"
                          />
                          <span className="text-[9px] text-slate-400">포인트</span>
                        </div>
                      </div>
                    )}

                    {/* Fine-tune Metalness & Wear sliders */}
                    <div className="space-y-1">
                      <div className="flex justify-between">
                        <span className="text-slate-400">금속 광택</span>
                        <span className="font-mono text-sky-300">
                          {Math.round(blueprint.materialProfile.metalness * 100)}%
                        </span>
                      </div>
                      <input
                        type="range"
                        min={0.1}
                        max={0.95}
                        step={0.05}
                        value={blueprint.materialProfile.metalness}
                        onChange={(e) =>
                          updateBlueprint({
                            materialProfile: {
                              ...blueprint.materialProfile,
                              metalness: Number(e.target.value),
                            },
                          })
                        }
                        className="w-full accent-sky-500"
                      />
                      <div className="flex justify-between">
                        <span className="text-slate-400">사용감 · 스크래치</span>
                        <span className="font-mono text-amber-300">
                          {Math.round(blueprint.materialProfile.wearIntensity * 100)}%
                        </span>
                      </div>
                      <input
                        type="range"
                        min={0}
                        max={1}
                        step={0.05}
                        value={blueprint.materialProfile.wearIntensity}
                        onChange={(e) =>
                          updateBlueprint({
                            materialProfile: {
                              ...blueprint.materialProfile,
                              wearIntensity: Number(e.target.value),
                            },
                          })
                        }
                        className="w-full accent-amber-500"
                      />
                    </div>
                  </div>

                  {/* Geometry & Weapon Module Controls */}
                  <div className="bg-slate-950 p-2.5 rounded-xl border border-slate-800 space-y-2 text-[11px]">
                    <div className="font-bold text-emerald-400 flex items-center gap-1">
                      <Box className="w-3.5 h-3.5" /> 도형 설계도 &amp; 분리 무기 변경
                    </div>
                    <select
                      value={blueprint.chassisStyle}
                      onChange={(e) => {
                        const nextStyle = e.target.value as CADChassisStyle;
                        if (nextStyle === 'photo-scratch' && blueprint.scratchBlocks?.length) {
                          updateBlueprint({ chassisStyle: nextStyle });
                          return;
                        }
                        const props = getChassisProportions(nextStyle);
                        updateBlueprint({
                          chassisStyle: nextStyle,
                          chassisWidth: props.chassisWidth,
                          chassisHeight: props.chassisHeight,
                          chassisLength: props.chassisLength,
                          wheelRadius: props.wheelRadius,
                          wheelWidth: props.wheelWidth,
                          wheelTrackOffset: props.wheelTrackOffset,
                          wheelBaseRatio: props.wheelBaseRatio,
                        });
                      }}
                      className="w-full bg-slate-900 border border-slate-700 rounded px-2 py-1 text-xs text-cyan-300"
                    >
                      {Object.entries(CHASSIS_STYLE_LABELS)
                        .filter(
                          ([k]) =>
                            k !== 'photo-scratch' ||
                            Boolean(blueprint.scratchBlocks && blueprint.scratchBlocks.length > 0)
                        )
                        .map(([k, label]) => (
                          <option key={k} value={k}>
                            차체: {label}
                          </option>
                        ))}
                    </select>
                    <select
                      value={blueprint.weaponType}
                      onChange={(e) =>
                        updateBlueprint({ weaponType: e.target.value as CADWeaponType })
                      }
                      className="w-full bg-slate-900 border border-slate-700 rounded px-2 py-1 text-xs text-amber-300"
                    >
                      {Object.entries(WEAPON_LABELS).map(([k, label]) => (
                        <option key={k} value={k}>
                          무기: {label}
                        </option>
                      ))}
                    </select>
                    <select
                      value={blueprint.secondaryAttachment ?? 'none'}
                      onChange={(e) =>
                        updateBlueprint({
                          secondaryAttachment: e.target.value as SecondaryAttachmentType,
                        })
                      }
                      className="w-full bg-slate-900 border border-slate-700 rounded px-2 py-1 text-xs text-sky-300"
                    >
                      {Object.entries(ATTACHMENT_LABELS).map(([k, label]) => (
                        <option key={k} value={k}>
                          보조장비: {label}
                        </option>
                      ))}
                    </select>
                    <select
                      value={blueprint.wheelStyle ?? 'standard-4wd'}
                      onChange={(e) => {
                        const ws = e.target.value as CADWheelStyle;
                        const nextR =
                          ws === 'oversized-2wd'
                            ? Math.max(0.5, blueprint.wheelRadius)
                            : ws === 'heavy-6wd'
                            ? Math.min(0.36, blueprint.wheelRadius)
                            : blueprint.wheelRadius;
                        updateBlueprint({
                          wheelStyle: ws,
                          wheelRadius: nextR,
                          wheelWidth: Math.round(nextR * (ws === 'oversized-2wd' ? 0.56 : 0.8) * 100) / 100,
                        });
                      }}
                      className="w-full bg-slate-900 border border-slate-700 rounded px-2 py-1 text-xs text-emerald-300"
                    >
                      {Object.entries(WHEEL_STYLE_LABELS).map(([k, label]) => (
                        <option key={k} value={k}>
                          구동부: {label}
                        </option>
                      ))}
                    </select>
                    <div className="flex justify-between">
                      <span className="text-slate-400">차체 폭 × 길이</span>
                      <span className="font-mono text-slate-200">
                        {blueprint.chassisWidth.toFixed(2)}m × {blueprint.chassisLength.toFixed(2)}m
                      </span>
                    </div>
                    <input
                      type="range"
                      min={1.25}
                      max={2.2}
                      step={0.05}
                      value={blueprint.chassisWidth}
                      onChange={(e) => updateBlueprint({ chassisWidth: Number(e.target.value) })}
                      className="w-full accent-cyan-500"
                    />
                    <div className="flex justify-between">
                      <span className="text-slate-400">바퀴/궤도 크기 (y=0 자동접지)</span>
                      <span className="font-mono text-amber-300">
                        Ø{(blueprint.wheelRadius * 2).toFixed(2)}m
                      </span>
                    </div>
                    <input
                      type="range"
                      min={0.2}
                      max={0.68}
                      step={0.01}
                      value={blueprint.wheelRadius}
                      onChange={(e) => applyCustomWheelSize(Number(e.target.value))}
                      className="w-full accent-amber-500"
                    />
                    <div className="flex justify-between">
                      <span className="text-slate-400">무기 크기 스케일</span>
                      <span className="font-mono text-rose-300">
                        {blueprint.weaponScale.toFixed(2)}×
                      </span>
                    </div>
                    <input
                      type="range"
                      min={0.65}
                      max={1.55}
                      step={0.05}
                      value={blueprint.weaponScale}
                      onChange={(e) => updateBlueprint({ weaponScale: Number(e.target.value) })}
                      className="w-full accent-rose-500"
                    />
                    <div className="flex justify-between">
                      <span className="text-slate-400">무기 모터 힘 (토크)</span>
                      <span className="font-mono text-orange-300">
                        {(blueprint.weaponMotorScale ?? 1.0).toFixed(2)}×
                      </span>
                    </div>
                    <input
                      type="range"
                      min={0.5}
                      max={2.5}
                      step={0.05}
                      value={blueprint.weaponMotorScale ?? 1.0}
                      onChange={(e) => updateBlueprint({ weaponMotorScale: Number(e.target.value) })}
                      className="w-full accent-orange-500"
                    />
                    <div className="flex justify-between">
                      <span className="text-slate-400">구동 모터 힘 (주행·선회)</span>
                      <span className="font-mono text-emerald-300">
                        {(blueprint.driveMotorScale ?? 1.0).toFixed(2)}×
                      </span>
                    </div>
                    <input
                      type="range"
                      min={0.5}
                      max={2.0}
                      step={0.05}
                      value={blueprint.driveMotorScale ?? 1.0}
                      onChange={(e) => updateBlueprint({ driveMotorScale: Number(e.target.value) })}
                      className="w-full accent-emerald-500"
                    />
                  </div>

                  <button
                    onClick={() => {
                      setArenaResetKey((k) => k + 1);
                      setActiveTab('arena');
                    }}
                    className="mt-auto w-full py-2.5 rounded-xl bg-gradient-to-r from-red-600 to-orange-500 hover:from-red-500 hover:to-orange-400 text-white text-sm font-black flex items-center justify-center gap-2 shadow-xl transition"
                  >
                    <Swords className="w-4 h-4" />
                    완성된 로봇으로 전투 시작!
                  </button>
                </>
              )}
            </aside>
          </div>
        </div>
      )}

      {/* ==================== TAB 2: 3D PHYSICS BATTLE ARENA ==================== */}
      {activeTab === 'arena' && blueprint && (
        <div className="flex-1 flex min-h-0">
          <main className="flex-1 relative min-w-0">
            <BattleArenaViewport
              blueprint={blueprint}
              enemyBlueprint={enemyBlueprint}
              resetCounter={arenaResetKey}
              showContacts={arenaShowContacts}
              virtualKeysRef={virtualKeysRef}
              weaponTriggerCounter={weaponTriggerCounter}
              onTelemetry={setArenaTelemetry}
            />

            {/* Top Immobilization K.O. Battle HUD */}
            <div className="absolute top-3 left-4 right-4 pointer-events-none flex flex-col gap-2">
              <div className="flex items-center justify-between gap-4 bg-slate-950/90 border border-slate-800 px-4 py-2.5 rounded-xl backdrop-blur shadow-2xl">
                {/* Player Mobility & Integrity */}
                <div className="flex-1">
                  <div className="flex justify-between items-center text-xs font-black mb-1">
                    <span className="text-cyan-400 flex items-center gap-1.5">
                      {blueprint.name}
                      <span className="text-[10px] font-mono px-1.5 py-0.5 rounded bg-slate-900 border border-slate-700 text-emerald-300">
                        휠 {(arenaTelemetry.playerDamage?.wheelsIntact.filter(Boolean).length ?? 4)}/4
                      </span>
                    </span>
                    <span className="font-mono text-slate-300 text-[11px]">
                      잔존 {Math.max(0, 100 - (arenaTelemetry.playerDamage?.destructionPct ?? 0)).toFixed(0)}%
                      <span className="text-slate-500 ml-1.5">
                        ({arenaTelemetry.playerDamage?.detachedParts ?? 0} 이탈)
                      </span>
                    </span>
                  </div>
                  <div className="w-full h-3 bg-slate-900 rounded-full overflow-hidden border border-slate-700">
                    <div
                      className={`h-full transition-all duration-150 ${
                        arenaTelemetry.playerImmob?.immobilized
                          ? 'bg-gradient-to-r from-red-600 to-amber-500 animate-pulse'
                          : 'bg-gradient-to-r from-cyan-500 to-emerald-400'
                      }`}
                      style={{
                        width: `${Math.max(
                          0,
                          100 - (arenaTelemetry.playerDamage?.destructionPct ?? 0)
                        )}%`,
                      }}
                    />
                  </div>
                </div>

                <div className="text-center px-2">
                  <div className="text-xs font-black text-amber-400">VS</div>
                  <div className="text-[9px] font-mono text-cyan-300 font-bold">이동 불가 K.O.</div>
                </div>

                {/* Enemy Mobility & Integrity */}
                <div className="flex-1">
                  <div className="flex justify-between items-center text-xs font-black mb-1">
                    <span className="font-mono text-slate-300 text-[11px]">
                      ({arenaTelemetry.enemyDamage?.detachedParts ?? 0} 이탈){' '}
                      <span className="text-amber-300 ml-1">
                        잔존 {Math.max(0, 100 - (arenaTelemetry.enemyDamage?.destructionPct ?? 0)).toFixed(0)}%
                      </span>
                    </span>
                    <span className="text-red-400 flex items-center gap-1.5">
                      <span className="text-[10px] font-mono px-1.5 py-0.5 rounded bg-slate-900 border border-slate-700 text-amber-300">
                        휠 {(arenaTelemetry.enemyDamage?.wheelsIntact.filter(Boolean).length ?? 4)}/4
                      </span>
                      {arenaTelemetry.enemyName} (AI)
                    </span>
                  </div>
                  <div className="w-full h-3 bg-slate-900 rounded-full overflow-hidden border border-slate-700">
                    <div
                      className={`h-full transition-all duration-150 ml-auto ${
                        arenaTelemetry.enemyImmob?.immobilized
                          ? 'bg-gradient-to-r from-amber-500 to-yellow-300 animate-pulse'
                          : 'bg-gradient-to-r from-red-600 to-orange-500'
                      }`}
                      style={{
                        width: `${Math.max(
                          0,
                          100 - (arenaTelemetry.enemyDamage?.destructionPct ?? 0)
                        )}%`,
                      }}
                    />
                  </div>
                </div>
              </div>

              {/* Live BattleBots 5-Second Immobilization Count-Out Banner! */}
              {arenaTelemetry.winner === 'none' && arenaTelemetry.enemyImmob?.immobilized && (
                <div className="mx-auto px-5 py-1.5 rounded-full bg-emerald-950/90 border border-emerald-400 text-emerald-200 text-xs font-black font-mono shadow-xl backdrop-blur">
                  ⏱️ 상대 이동 불가 ({arenaTelemetry.enemyImmob.reasonLabel}) · K.O. 카운트다운{' '}
                  {arenaTelemetry.enemyImmob.countdownRemainingSec.toFixed(1)}초!
                </div>
              )}
              {arenaTelemetry.winner === 'none' && arenaTelemetry.playerImmob?.immobilized && (
                <div className="mx-auto px-5 py-1.5 rounded-full bg-red-950/90 border border-red-400 text-red-200 text-xs font-black font-mono shadow-xl backdrop-blur animate-pulse">
                  ⚠️ 아군 이동 불가 ({arenaTelemetry.playerImmob.reasonLabel}) · K.O.까지{' '}
                  {arenaTelemetry.playerImmob.countdownRemainingSec.toFixed(1)}초! (플리퍼는 SPACE로 복귀!)
                </div>
              )}

              {arenaTelemetry.winner !== 'none' && (
                <div
                  className={`mx-auto pointer-events-auto px-5 py-2 rounded-full text-sm font-black flex items-center gap-3 shadow-xl backdrop-blur ${
                    arenaTelemetry.winner === 'draw'
                      ? 'bg-indigo-500/25 border border-indigo-400 text-indigo-100'
                      : 'bg-amber-500/25 border border-amber-400 text-amber-200'
                  }`}
                >
                  <Trophy className="w-4 h-4" />
                  <span>
                    {arenaTelemetry.winner === 'draw'
                      ? `DRAW! 무승부! (${arenaTelemetry.koReason})`
                      : arenaTelemetry.winner === 'player'
                      ? `VICTORY! ${blueprint.name} 승리! (${arenaTelemetry.koReason})`
                      : `DEFEAT! 패배! (${arenaTelemetry.koReason})`}
                  </span>
                  <button
                    onClick={() => setArenaResetKey((k) => k + 1)}
                    className="px-3 py-1 rounded-full bg-amber-500 hover:bg-amber-400 text-slate-950 text-xs font-black transition"
                  >
                    🔄 다시 대결
                  </button>
                </div>
              )}
            </div>

            {/* My Robot Live Durability HUD: Weapon + 4 Wheels + Core/Armor */}
            <div className="absolute bottom-16 left-3">
              <RobotStatusHud
                robotName={blueprint.name}
                damage={arenaTelemetry.playerDamage}
                immob={arenaTelemetry.playerImmob}
              />
            </div>

            <div className="absolute bottom-3 left-3 flex items-center gap-1.5 bg-slate-950/90 border border-slate-700 px-3 py-2 rounded-xl backdrop-blur shadow-xl">
              {[
                { k: 'w', label: 'W 전진' },
                { k: 's', label: 'S 후진' },
                { k: 'a', label: 'A 좌회전' },
                { k: 'd', label: 'D 우회전' },
              ].map((btn) => (
                <button
                  key={btn.k}
                  onMouseDown={() => virtualKeysRef.current.add(btn.k)}
                  onMouseUp={() => virtualKeysRef.current.delete(btn.k)}
                  onMouseLeave={() => virtualKeysRef.current.delete(btn.k)}
                  className={`px-2.5 py-1.5 rounded-lg text-xs font-mono font-bold border transition select-none ${
                    arenaTelemetry.activeKeys.includes(btn.k)
                      ? 'bg-cyan-500 border-cyan-300 text-slate-950 scale-105'
                      : 'bg-slate-900 hover:bg-slate-800 border-slate-700 text-slate-200'
                  }`}
                >
                  {btn.label}
                </button>
              ))}
              <button
                onMouseDown={() => {
                  virtualKeysRef.current.add(' ');
                  setWeaponTriggerCounter((c) => c + 1);
                }}
                onMouseUp={() => virtualKeysRef.current.delete(' ')}
                onMouseLeave={() => virtualKeysRef.current.delete(' ')}
                className="px-3 py-1.5 rounded-lg text-xs font-mono font-black bg-red-600 hover:bg-red-500 active:scale-95 text-white border border-red-400 shadow"
              >
                SPACE 무기작동!
              </button>
            </div>
          </main>

          <aside className="w-80 bg-slate-900 border-l border-slate-800 p-3 flex flex-col gap-3 shrink-0 overflow-y-auto">
            <div className="flex items-center gap-2.5 bg-slate-950 p-2 rounded-xl border border-slate-800">
              <img
                src={blueprint.sourceImageUrl}
                alt={blueprint.name}
                className="w-14 h-14 rounded-lg object-cover bg-white border border-slate-700"
              />
              <div>
                <div className="text-xs font-black text-white">{blueprint.name}</div>
                <div className="text-[10px] text-cyan-400">
                  {WEAPON_LABELS[blueprint.weaponType]}
                </div>
                <div className="text-[10px] text-slate-400 font-mono mt-0.5">
                  {arenaTelemetry.stats.stepTimeMs.toFixed(2)} ms/step ·{' '}
                  {arenaTelemetry.stats.contactPointCount} contacts
                </div>
              </div>
            </div>

            <div className="grid grid-cols-2 gap-2 text-xs font-mono">
              <div className="bg-slate-950 p-2 rounded-lg border border-slate-800">
                <div className="text-[10px] text-slate-500">주행 속도</div>
                <div className="text-base font-bold text-sky-300">
                  {arenaTelemetry.playerSpeed.toFixed(1)} m/s
                </div>
              </div>
              <div className="bg-slate-950 p-2 rounded-lg border border-slate-800">
                <div className="text-[10px] text-slate-500">무기 회전수</div>
                <div className="text-base font-bold text-red-400">
                  {arenaTelemetry.weaponTipRpm !== undefined
                    ? `${arenaTelemetry.weaponRpm.toFixed(0)} / ${arenaTelemetry.weaponTipRpm.toFixed(0)} RPM`
                    : `${arenaTelemetry.weaponRpm.toFixed(0)} RPM`}
                </div>
              </div>
              <div className="bg-slate-950 p-2 rounded-lg border border-slate-800">
                <div className="text-[10px] text-slate-500">무기 회전 에너지</div>
                <div className="text-base font-bold text-orange-300">
                  {arenaTelemetry.weaponTipEnergyJ !== undefined
                    ? `${arenaTelemetry.weaponEnergyJ.toFixed(0)} / ${arenaTelemetry.weaponTipEnergyJ.toFixed(0)} J`
                    : `${arenaTelemetry.weaponEnergyJ.toFixed(0)} J`}
                </div>
              </div>
              <div className="bg-slate-950 p-2 rounded-lg border border-slate-800">
                <div className="text-[10px] text-slate-500">적 기동 상태</div>
                <div className="text-xs font-bold text-amber-300 mt-0.5 truncate">
                  {arenaTelemetry.enemyImmob?.reasonLabel ?? '정상 기동 중'}
                </div>
              </div>
            </div>

            {/* 5-Material Category Live Durability Bars (Enemy Target) */}
            {arenaTelemetry.enemyDamage && (
              <div className="bg-slate-950 p-2.5 rounded-xl border border-slate-800 space-y-1.5">
                <div className="text-[11px] font-bold text-red-400 flex justify-between">
                  <span>적 부위별 재질 내구도 ({arenaTelemetry.enemyName})</span>
                  <span className="font-mono text-amber-300">
                    {arenaTelemetry.enemyDamage.detachedParts}/{arenaTelemetry.enemyDamage.totalParts} 이탈
                  </span>
                </div>
                {(Object.keys(MATERIAL_CATEGORY_SPECS) as StructuralCategory[]).map((cat) => {
                  const spec = MATERIAL_CATEGORY_SPECS[cat];
                  const st = arenaTelemetry.enemyDamage!.byCategory[cat];
                  return (
                    <div key={cat} className="space-y-0.5">
                      <div className="flex justify-between text-[10px] font-mono">
                        <span className="text-slate-300">{spec.label}</span>
                        <span className="text-slate-400">
                          {st.intact}/{st.total} ({st.hpPct}%)
                        </span>
                      </div>
                      <div className="w-full h-1.5 bg-slate-900 rounded-full overflow-hidden">
                        <div
                          className={`h-full ${spec.barColor} transition-all duration-150`}
                          style={{ width: `${st.hpPct}%` }}
                        />
                      </div>
                    </div>
                  );
                })}
              </div>
            )}

            {/* Detached Parts Combat Feed */}
            <div className="flex-1 bg-slate-950 p-2.5 rounded-xl border border-slate-800 flex flex-col min-h-[140px]">
              <div className="text-[11px] font-bold text-amber-400 flex items-center gap-1.5 mb-2">
                <Flame className="w-3.5 h-3.5" />
                실시간 파츠 파손·이탈 로그
              </div>
              {arenaTelemetry.detachedLogs.length === 0 ? (
                <div className="text-[11px] text-slate-500 text-center my-auto">
                  무기 타격 또는 고속 충돌로 상대 바퀴·동력 코어를 파괴하거나 전복시켜 5초간 못 움직이게 만들면 K.O. 승리합니다!
                </div>
              ) : (
                <div className="space-y-1 font-mono text-[10px] overflow-y-auto">
                  {arenaTelemetry.detachedLogs.map((log, idx) => {
                    const spec = MATERIAL_CATEGORY_SPECS[log.category];
                    return (
                      <div
                        key={idx}
                        className="flex items-center justify-between bg-slate-900 px-2 py-1 rounded border border-slate-800 gap-1"
                      >
                        <span
                          className={`truncate ${
                            log.side === 'enemy' ? 'text-emerald-300' : 'text-red-300'
                          }`}
                        >
                          [{log.side === 'enemy' ? '적' : '아군'}] {log.partName}
                        </span>
                        <span className={`text-[8px] px-1 py-0.5 rounded border shrink-0 ${spec.colorClass}`}>
                          {spec.shortLabel}
                        </span>
                      </div>
                    );
                  })}
                </div>
              )}
            </div>
          </aside>
        </div>
      )}

      {/* ==================== TAB 3: ONLINE 1v1 REAL-TIME PvP ==================== */}
      {activeTab === 'pvp' && blueprint && (
        <div className="flex-1 flex min-h-0">
          {/* Case A: PvP Lobby (Not inside a room yet) */}
          {!pvpRoomState && (
            <div className="flex-1 overflow-y-auto p-6 bg-slate-950">
              <div className="max-w-7xl mx-auto grid grid-cols-1 xl:grid-cols-12 gap-5 items-start">
                <div className="xl:col-span-9 space-y-6 min-w-0">
                  <div className="space-y-1">
                    <div className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full bg-indigo-950/70 border border-indigo-700/60 text-indigo-300 text-[11px] font-semibold">
                      <Globe className="w-3.5 h-3.5" />
                      실시간 1:1 온라인 대전
                    </div>
                    <h2 className="text-2xl font-bold text-white">
                      친구와 내 배틀로봇으로 맞붙어 보세요
                    </h2>
                    <p className="text-xs text-slate-400">
                      방을 만들어 6자리 코드를 공유하거나, 아래 열린 대기방에 바로 입장할 수 있습니다. 방 안에서도 차고지에서 로봇과 무장을 자유롭게 바꿀 수 있어요.
                    </p>
                  </div>

                {pvpError && (
                  <div className="bg-rose-950/70 border border-rose-600/70 rounded-xl p-3 text-xs text-rose-200 font-semibold">
                    {pvpError}
                  </div>
                )}
                {pvpNotice && (
                  <div className="bg-amber-950/60 border border-amber-600/60 rounded-xl p-3 text-xs text-amber-200 font-semibold">
                    {pvpNotice}
                  </div>
                )}

                <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
                  {/* Left: My Selected BattleBot Card */}
                  <div className="lg:col-span-5 bg-slate-900 border border-slate-800 rounded-2xl p-5 space-y-4">
                    <div className="flex items-center justify-between">
                      <span className="text-xs font-bold text-slate-200">출전 준비 중인 내 로봇</span>
                      <button
                        onClick={() => setActiveTab('forge')}
                        className="text-[11px] font-semibold text-sky-400 hover:text-sky-300"
                      >
                        공방에서 새 로봇 만들기 →
                      </button>
                    </div>
                    <div className="flex items-center gap-3 bg-slate-950 p-3 rounded-xl border border-slate-800">
                      {blueprint.sourceImageUrl ? (
                        <img
                          src={blueprint.sourceImageUrl}
                          alt={blueprint.name}
                          className="w-20 h-20 rounded-xl object-cover bg-white border border-slate-700 shrink-0"
                        />
                      ) : (
                        <div className="w-20 h-20 rounded-xl bg-slate-800 border border-slate-700 flex items-center justify-center text-sky-300 font-bold text-xs shrink-0">
                          3D 로봇
                        </div>
                      )}
                      <div className="min-w-0 space-y-1">
                        <div className="text-base font-bold text-white truncate">
                          {blueprint.name}
                        </div>
                        <div className="text-[11px] text-amber-300 font-medium truncate">
                          {WEAPON_LABELS[blueprint.weaponType]}
                        </div>
                        <div className="text-[11px] font-mono text-slate-400">
                          {blueprint.partsList.length}파츠 · {blueprint.chassisWidth.toFixed(2)}×
                          {blueprint.chassisLength.toFixed(2)}m · {blueprint.massKg}kg
                        </div>
                      </div>
                    </div>

                    <div className="space-y-1.5">
                      <label className="text-xs font-semibold text-slate-300 flex items-center justify-between">
                        <span>내 닉네임</span>
                        {authUser && (
                          <span className="text-[10px] font-mono text-emerald-400">
                            로그인 ID 자동 적용
                          </span>
                        )}
                      </label>
                      <input
                        type="text"
                        value={authUser ? authUser.id : pvpNickname}
                        maxLength={20}
                        readOnly={Boolean(authUser)}
                        onChange={(e) => {
                          if (!authUser) setPvpNickname(e.target.value);
                        }}
                        placeholder="게임에서 사용할 닉네임"
                        className={`w-full px-3 py-2 rounded-xl border text-xs font-semibold focus:outline-none ${
                          authUser
                            ? 'bg-slate-900 border-emerald-700/60 text-emerald-300 cursor-not-allowed'
                            : 'bg-slate-950 border-slate-700 text-white focus:border-indigo-500'
                        }`}
                      />
                    </div>

                    <button
                      onClick={() => void handleCreateOnlineRoom()}
                      className="w-full py-3 rounded-xl bg-indigo-600 hover:bg-indigo-500 text-white text-sm font-bold flex items-center justify-center gap-2 shadow-lg transition"
                    >
                      <Swords className="w-4 h-4" />
                      새 대전 방 만들기
                    </button>
                  </div>

                  {/* Right: Join by Room Code + Live Open Rooms List */}
                  <div className="lg:col-span-7 space-y-4">
                    <div className="bg-slate-900 border border-slate-800 rounded-2xl p-5 space-y-3">
                      <div className="text-xs font-bold text-slate-200">
                        초대받은 방 코드로 입장하기
                      </div>
                      <div className="flex gap-2">
                        <input
                          type="text"
                          value={pvpJoinCode}
                          maxLength={10}
                          onChange={(e) => setPvpJoinCode(e.target.value.toUpperCase())}
                          onKeyDown={(e) => {
                            if (e.key === 'Enter') joinOnlineRoom(pvpJoinCode);
                          }}
                          placeholder="방 코드 6자리 입력 (예: K7M4P2)"
                          className="flex-1 px-3 py-2.5 rounded-xl bg-slate-950 border border-slate-700 text-sm font-mono font-bold tracking-widest uppercase text-sky-300 placeholder-slate-600 focus:outline-none focus:border-sky-500"
                        />
                        <button
                          onClick={() => joinOnlineRoom(pvpJoinCode)}
                          className="px-5 py-2.5 rounded-xl bg-sky-600 hover:bg-sky-500 text-white text-xs font-bold shadow transition"
                        >
                          입장
                        </button>
                      </div>
                    </div>

                    <div className="bg-slate-900 border border-slate-800 rounded-2xl p-5 space-y-3">
                      <div className="flex items-center justify-between">
                        <span className="text-xs font-bold text-slate-200 flex items-center gap-1.5">
                          <Users className="w-4 h-4 text-emerald-400" />
                          열려 있는 대기방 ({pvpOpenRooms.length})
                        </span>
                        <button
                          onClick={() => void listBattleRooms().then(setPvpOpenRooms)}
                          className="flex items-center gap-1 text-[11px] font-semibold text-slate-400 hover:text-white"
                        >
                          <RefreshCw className="w-3 h-3" />
                          새로고침
                        </button>
                      </div>

                      {pvpOpenRooms.length === 0 ? (
                        <div className="py-8 text-center text-xs text-slate-500 bg-slate-950/60 rounded-xl border border-dashed border-slate-800">
                          아직 열려 있는 방이 없습니다. 왼쪽에서 새 대전 방을 만들어 보세요.
                        </div>
                      ) : (
                        <div className="space-y-2 max-h-64 overflow-y-auto">
                          {pvpOpenRooms.map((rm) => (
                            <div
                              key={rm.roomCode}
                              className="flex items-center justify-between bg-slate-950 px-3.5 py-2.5 rounded-xl border border-slate-800 hover:border-slate-600 transition"
                            >
                              <div className="min-w-0">
                                <div className="flex items-center gap-2">
                                  <span className="font-mono font-bold text-sm text-indigo-300">
                                    {rm.roomCode}
                                  </span>
                                  <span className="text-xs font-semibold truncate">
                                    <span
                                      className={
                                        isMasterNickname(rm.hostName)
                                          ? `${MASTER_NEON_CLASS} font-bold`
                                          : 'text-white'
                                      }
                                    >
                                      {rm.hostName}
                                    </span>
                                    <span className="text-slate-400"> · {rm.hostRobotName}</span>
                                  </span>
                                </div>
                                <div className="text-[11px] text-slate-400 mt-0.5">
                                  {rm.hasGuest
                                    ? rm.phase === 'playing'
                                      ? '경기 진행 중 (2/2)'
                                      : '매칭 완료 (2/2)'
                                    : '참가 가능 (1/2 대기 중)'}
                                </div>
                              </div>
                              <button
                                disabled={rm.hasGuest}
                                onClick={() => joinOnlineRoom(rm.roomCode)}
                                className="px-3.5 py-1.5 rounded-lg text-xs font-bold bg-emerald-600 hover:bg-emerald-500 disabled:bg-slate-800 disabled:text-slate-500 text-white transition shrink-0"
                              >
                                {rm.hasGuest ? '정원 초과' : '입장하기'}
                              </button>
                            </div>
                          ))}
                        </div>
                      )}
                    </div>
                  </div>
                </div>

                {/* Dedicated Global Online Lobby Chat (works immediately WITHOUT creating/joining a room!) */}
                <GlobalLobbyChatPanel nickname={pvpNickname} />
                </div>

                {/* Right Column: Vertical Registered Users & Online Wins Chart */}
                <div className="xl:col-span-3 xl:sticky xl:top-0">
                  <RegisteredUsersChart
                    currentUserId={authUser?.id ?? null}
                    refreshSignal={leaderboardRefreshKey}
                  />
                </div>
              </div>
            </div>
          )}

          {/* Case B: Inside Room Waiting Lobby (Host vs Guest + In-Room Garage + Real-Time Chat!) */}
          {pvpRoomState && pvpRoomState.phase === 'lobby' && (
            <div className="flex-1 overflow-y-auto p-5 bg-slate-950">
              <div className="max-w-6xl mx-auto space-y-4">
                {/* Room Header Banner */}
                <div className="bg-slate-900 border border-slate-800 rounded-2xl p-4 flex items-center justify-between flex-wrap gap-3">
                  <div>
                    <div className="text-[11px] font-medium text-slate-400">
                      이 6자리 코드를 상대방에게 알려주면 바로 같은 방으로 들어올 수 있어요.
                    </div>
                    <div className="flex items-center gap-3 mt-1">
                      <span className="text-2xl font-mono font-bold tracking-widest text-white">
                        {pvpRoomState.roomCode}
                      </span>
                      <button
                        onClick={() => void handleCopyRoomCode(pvpRoomState.roomCode)}
                        className={`px-3 py-1.5 rounded-lg text-xs font-semibold flex items-center gap-1.5 transition ${
                          pvpCodeCopied
                            ? 'bg-emerald-600 text-white'
                            : 'bg-slate-800 hover:bg-slate-700 text-slate-200 border border-slate-700'
                        }`}
                      >
                        {pvpCodeCopied ? <Check className="w-3.5 h-3.5" /> : <Copy className="w-3.5 h-3.5" />}
                        {pvpCodeCopied ? '복사됨' : '코드 복사'}
                      </button>
                    </div>
                  </div>
                  <div className="flex items-center gap-3">
                    <div className="text-right">
                      <div className="text-xs font-bold text-slate-100">
                        내 권한: {pvpRole === 'host' ? '방장 (경기 시작 가능)' : '도전자 (게스트)'}
                      </div>
                      <div className="text-[11px] text-slate-400 font-mono">
                        응답 속도 {pvpPingMs !== null ? `${pvpPingMs} ms` : '확인 중...'}
                      </div>
                    </div>
                    {pvpRole === 'host' ? (
                      <div className="flex items-center gap-2">
                        <button
                          onClick={() =>
                            roomClientRef.current?.setReady(!(pvpRoomState.host?.ready ?? false))
                          }
                          className={`px-4 py-2.5 rounded-xl text-sm font-bold flex items-center gap-2 shadow-lg transition ${
                            pvpRoomState.host?.ready
                              ? 'bg-slate-800 border border-emerald-500/70 text-emerald-300 hover:bg-slate-700'
                              : 'bg-emerald-600 hover:bg-emerald-500 text-white'
                          }`}
                        >
                          <CheckCircle2 className="w-4 h-4" />
                          {pvpRoomState.host?.ready ? '준비 완료 (취소)' : '준비 완료'}
                        </button>
                        <button
                          disabled={
                            !pvpRoomState.guest ||
                            !pvpRoomState.host?.ready ||
                            !pvpRoomState.guest?.ready
                          }
                          onClick={() => roomClientRef.current?.startMatch()}
                          className="px-6 py-2.5 rounded-xl bg-rose-600 hover:bg-rose-500 disabled:opacity-40 disabled:cursor-not-allowed text-white text-sm font-bold flex items-center gap-2 shadow-lg transition"
                        >
                          <Swords className="w-4 h-4" />
                          {!pvpRoomState.guest
                            ? '상대 입장 대기 중'
                            : !pvpRoomState.host?.ready && !pvpRoomState.guest?.ready
                            ? '모두 준비 완료 시 시작'
                            : !pvpRoomState.host?.ready
                            ? '방장 준비 완료 필요'
                            : !pvpRoomState.guest?.ready
                            ? '상대 준비 대기 중'
                            : '1:1 대전 시작'}
                        </button>
                      </div>
                    ) : (
                      <button
                        onClick={() =>
                          roomClientRef.current?.setReady(!(pvpRoomState.guest?.ready ?? false))
                        }
                        className={`px-6 py-2.5 rounded-xl text-sm font-bold flex items-center gap-2 shadow-lg transition ${
                          pvpRoomState.guest?.ready
                            ? 'bg-slate-800 border border-emerald-500/70 text-emerald-300 hover:bg-slate-700'
                            : 'bg-emerald-600 hover:bg-emerald-500 text-white'
                        }`}
                      >
                        <CheckCircle2 className="w-4 h-4" />
                        {pvpRoomState.guest?.ready ? '준비 완료 (취소)' : '준비 완료'}
                      </button>
                    )}
                  </div>
                </div>

                {pvpError && (
                  <div className="bg-rose-950/70 border border-rose-600/70 rounded-xl p-3 text-xs text-rose-200 font-semibold">
                    {pvpError}
                  </div>
                )}
                {pvpNotice && (
                  <div className="bg-amber-950/60 border border-amber-600/60 rounded-xl p-3 text-xs text-amber-200 font-semibold">
                    {pvpNotice}
                  </div>
                )}

                <div className="grid grid-cols-1 lg:grid-cols-12 gap-4">
                  {/* Left 7 Cols: Matchup Cards + In-Room Garage & Weapon Loadout */}
                  <div className="lg:col-span-7 space-y-4">
                    {/* P1 (Host) vs P2 (Guest) Matchup Cards */}
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                      <div className="bg-slate-900 border border-sky-700/60 rounded-2xl p-4 space-y-2.5">
                        <div className="flex items-center justify-between">
                          <span className="text-xs font-bold text-sky-400">
                            방장 {pvpRoomState.host?.playerId === pvpPlayerId ? '(나)' : ''}
                          </span>
                          <span
                            className={`text-[10px] font-semibold px-2 py-0.5 rounded-full border ${
                              pvpRoomState.host?.ready
                                ? 'bg-emerald-950 border-emerald-700/60 text-emerald-300'
                                : 'bg-amber-950 border-amber-700/60 text-amber-300'
                            }`}
                          >
                            {pvpRoomState.host?.ready ? '준비 완료' : '준비 대기'}
                          </span>
                        </div>
                        <div
                          className={`text-base font-bold truncate ${
                            isMasterNickname(pvpRoomState.host?.name)
                              ? MASTER_NEON_CLASS
                              : 'text-white'
                          }`}
                        >
                          {pvpRoomState.host?.name ?? '연결 중...'}
                        </div>
                        {pvpRoomState.host?.blueprint && (
                          <div className="bg-slate-950 p-2.5 rounded-xl border border-slate-800 space-y-1">
                            <div className="text-xs font-bold text-sky-300 truncate">
                              {pvpRoomState.host.blueprint.name}
                            </div>
                            <div className="text-[11px] text-slate-300 truncate">
                              {WEAPON_LABELS[pvpRoomState.host.blueprint.weaponType]}
                            </div>
                            <div className="text-[10px] font-mono text-slate-500">
                              {pvpRoomState.host.blueprint.partsList.length}파츠 ·{' '}
                              {pvpRoomState.host.blueprint.chassisWidth.toFixed(2)}×
                              {pvpRoomState.host.blueprint.chassisLength.toFixed(2)}m
                            </div>
                          </div>
                        )}
                      </div>

                      <div
                        className={`bg-slate-900 border rounded-2xl p-4 space-y-2.5 ${
                          pvpRoomState.guest
                            ? 'border-rose-700/60'
                            : 'border-dashed border-slate-700'
                        }`}
                      >
                        <div className="flex items-center justify-between">
                          <span className="text-xs font-bold text-rose-400">
                            도전자 {pvpRoomState.guest?.playerId === pvpPlayerId ? '(나)' : ''}
                          </span>
                          {pvpRoomState.guest ? (
                            <span
                              className={`text-[10px] font-semibold px-2 py-0.5 rounded-full border ${
                                pvpRoomState.guest.ready
                                  ? 'bg-emerald-950 border-emerald-700/60 text-emerald-300'
                                  : 'bg-amber-950 border-amber-700/60 text-amber-300'
                              }`}
                            >
                              {pvpRoomState.guest.ready ? '준비 완료' : '준비 대기'}
                            </span>
                          ) : (
                            <span className="text-[10px] text-slate-500">빈 자리</span>
                          )}
                        </div>

                        {pvpRoomState.guest ? (
                          <>
                            <div
                              className={`text-base font-bold truncate ${
                                isMasterNickname(pvpRoomState.guest.name)
                                  ? MASTER_NEON_CLASS
                                  : 'text-white'
                              }`}
                            >
                              {pvpRoomState.guest.name}
                            </div>
                            {pvpRoomState.guest.blueprint && (
                              <div className="bg-slate-950 p-2.5 rounded-xl border border-slate-800 space-y-1">
                                <div className="text-xs font-bold text-rose-300 truncate">
                                  {pvpRoomState.guest.blueprint.name}
                                </div>
                                <div className="text-[11px] text-slate-300 truncate">
                                  {WEAPON_LABELS[pvpRoomState.guest.blueprint.weaponType]}
                                </div>
                                <div className="text-[10px] font-mono text-slate-500">
                                  {pvpRoomState.guest.blueprint.partsList.length}파츠 ·{' '}
                                  {pvpRoomState.guest.blueprint.chassisWidth.toFixed(2)}×
                                  {pvpRoomState.guest.blueprint.chassisLength.toFixed(2)}m
                                </div>
                              </div>
                            )}
                          </>
                        ) : (
                          <div className="py-5 text-center text-xs text-slate-500 space-y-1">
                            <div className="font-semibold text-slate-300">
                              상대방의 입장을 기다리고 있어요
                            </div>
                            <div className="text-[11px]">
                              방 코드 <strong className="text-slate-200">{pvpRoomState.roomCode}</strong> 를 공유해 보세요.
                            </div>
                          </div>
                        )}
                      </div>
                    </div>

                    {/* In-Room Garage: Switch Custom/Preset Robot & Customize Weapon/Colors LIVE! */}
                    <div className="bg-slate-900 border border-slate-800 rounded-2xl p-4 space-y-3.5">
                      <div className="flex items-center justify-between">
                        <span className="text-xs font-bold text-slate-100 flex items-center gap-1.5">
                          <Wrench className="w-3.5 h-3.5 text-sky-400" />
                          방 안 차고지 · 로봇 및 무장 변경
                        </span>
                        <span className="text-[11px] text-slate-400">
                          변경 시 상대 화면에 실시간 반영
                        </span>
                      </div>

                      {/* Saved Custom Photo Robots (Visible ONLY when logged in, max 5) */}
                      {authUser && garageRobots.length > 0 && (
                        <div className="space-y-1.5">
                          <div className="text-[11px] font-semibold text-sky-300">
                            내가 만든 커스텀 로봇 ({garageRobots.length}/5)
                          </div>
                          <div className="grid grid-cols-2 sm:grid-cols-3 gap-2">
                            {garageRobots.map((entry) => (
                              <button
                                key={entry.id}
                                type="button"
                                onClick={() => handleEquipGarageRobot(entry)}
                                className={`flex items-center gap-2 p-2 rounded-xl border text-left transition ${
                                  blueprint.id === entry.id
                                    ? 'bg-sky-950/60 border-sky-500'
                                    : 'bg-slate-950 border-slate-800 hover:border-slate-600'
                                }`}
                              >
                                {entry.blueprint.sourceImageUrl ? (
                                  <img
                                    src={entry.blueprint.sourceImageUrl}
                                    alt={entry.blueprint.name}
                                    className="w-9 h-9 rounded-lg object-cover bg-white border border-slate-700 shrink-0"
                                  />
                                ) : (
                                  <div className="w-9 h-9 rounded-lg bg-slate-800 flex items-center justify-center text-[10px] font-bold text-sky-300 shrink-0">
                                    3D
                                  </div>
                                )}
                                <div className="min-w-0">
                                  <div className="text-[11px] font-bold text-white truncate">
                                    {entry.blueprint.name}
                                  </div>
                                  <div className="text-[9px] text-slate-400 truncate">
                                    {entry.blueprint.partsList.length}파츠
                                  </div>
                                </div>
                              </button>
                            ))}
                          </div>
                        </div>
                      )}

                      {/* 6 Built-in Studio Robots */}
                      <div className="space-y-1.5">
                        <div className="text-[11px] font-semibold text-slate-300">
                          기본 배틀로봇 6종
                        </div>
                        <div className="grid grid-cols-2 sm:grid-cols-3 gap-2">
                          {PHOTO_PRESETS.map((item) => (
                            <button
                              key={item.id}
                              type="button"
                              onClick={() => void handleSelectPreset(item)}
                              className={`flex items-center gap-2 p-2 rounded-xl border text-left transition ${
                                blueprint.id === item.id
                                  ? 'bg-sky-950/60 border-sky-500'
                                  : 'bg-slate-950 border-slate-800 hover:border-slate-600'
                              }`}
                            >
                              <img
                                src={item.imageUrl}
                                alt={item.name}
                                className="w-9 h-9 rounded-lg object-cover bg-white border border-slate-700 shrink-0"
                              />
                              <div className="min-w-0">
                                <div className="text-[11px] font-bold text-white truncate">
                                  {item.name}
                                </div>
                                <div className="text-[9px] text-slate-400 truncate">
                                  {item.badge}
                                </div>
                              </div>
                            </button>
                          ))}
                        </div>
                      </div>

                      {/* Weapon & Color Quick Loadout */}
                      <div className="grid grid-cols-1 sm:grid-cols-12 gap-2.5 pt-1 border-t border-slate-800">
                        <div className="sm:col-span-8 space-y-1">
                          <label className="text-[11px] font-semibold text-slate-300 block">
                            장착 무장 변경
                          </label>
                          <select
                            value={blueprint.weaponType}
                            onChange={(e) =>
                              handleChangeOnlineWeapon(e.target.value as CADWeaponType)
                            }
                            className="w-full px-2.5 py-1.5 rounded-lg bg-slate-950 border border-slate-700 text-xs text-slate-100 focus:outline-none focus:border-sky-500"
                          >
                            {Object.entries(WEAPON_LABELS).map(([k, label]) => (
                              <option key={k} value={k}>
                                {label}
                              </option>
                            ))}
                          </select>
                        </div>
                        <div className="sm:col-span-4 space-y-1">
                          <label className="text-[11px] font-semibold text-slate-300 block">
                            차체 · 포인트 색상
                          </label>
                          <div className="flex items-center gap-2">
                            <input
                              type="color"
                              value={blueprint.palette.primary}
                              onChange={(e) =>
                                handleChangeOnlineColor('primary', e.target.value)
                              }
                              title="차체 주색상"
                              className="h-8 w-full rounded bg-slate-950 border border-slate-700 cursor-pointer"
                            />
                            <input
                              type="color"
                              value={blueprint.palette.accent}
                              onChange={(e) =>
                                handleChangeOnlineColor('accent', e.target.value)
                              }
                              title="무기·포인트 색상"
                              className="h-8 w-full rounded bg-slate-950 border border-slate-700 cursor-pointer"
                            />
                          </div>
                        </div>
                      </div>
                    </div>
                  </div>

                  {/* Right 5 Cols: Real-Time Room Chat + Registered Users Chart */}
                  <div className="lg:col-span-5 flex flex-col gap-3">
                    <RoomChatPanel
                      messages={pvpChatMessages}
                      onSend={(text) => roomClientRef.current?.sendChat(text)}
                    />
                    <RegisteredUsersChart
                      currentUserId={authUser?.id ?? null}
                      refreshSignal={leaderboardRefreshKey}
                      compact
                    />
                    <div className="bg-slate-900/70 border border-slate-800 rounded-2xl p-3.5 text-[11px] text-slate-400 space-y-1.5">
                      <div className="font-bold text-slate-200">온라인 대전 조작 안내</div>
                      <div>• <strong className="text-slate-200">W / A / S / D</strong> 또는 방향키: 전진 · 후진 · 회전</div>
                      <div>• <strong className="text-slate-200">Space</strong>: 무기 작동 (플리퍼, 해머, 해머쏘, 회전 토글 등)</div>
                      <div>• <strong className="text-slate-200">승리 / 판정 규칙</strong>: 상대를 5초 이동 불가(K.O.)시키거나 경기장 밖으로 밀어내면 승리 · 경기장 밖 이탈 시 패배 · 양측 무기가 모두 파괴되면 체력이 더 높은 쪽이 승리</div>
                    </div>
                  </div>
                </div>
              </div>
            </div>
          )}

          {/* Case C: LIVE 1v1 ONLINE 3D PHYSICS ARENA! */}
          {pvpRoomState && pvpRoomState.phase === 'playing' && pvpRole && pvpLockedMatch && (
            (() => {
              const myBp = pvpLockedMatch.myBp;
              const oppBp = pvpLockedMatch.oppBp;
              const oppLabel = pvpLockedMatch.oppName;
              const myName = pvpLockedMatch.myName;

              return (
                <>
                  <main className="flex-1 relative min-w-0">
                    <BattleArenaViewport
                      blueprint={myBp}
                      enemyBlueprint={oppBp}
                      resetCounter={pvpMatchKey}
                      showContacts={arenaShowContacts}
                      virtualKeysRef={virtualKeysRef}
                      weaponTriggerCounter={weaponTriggerCounter}
                      onTelemetry={setPvpTelemetry}
                      multiplayerMode={pvpRole}
                      roomClient={roomClientRef.current}
                      matchId={pvpLockedMatch.matchId}
                      remotePlayerName={oppLabel}
                    />

                    {/* Top Online PvP Battle HUD */}
                    <div className="absolute top-3 left-4 right-4 pointer-events-none flex flex-col gap-2">
                      <div className="flex items-center justify-between gap-4 bg-slate-950/90 border border-violet-700/60 px-4 py-2.5 rounded-xl backdrop-blur shadow-2xl">
                        {/* My Robot */}
                        <div className="flex-1">
                          <div className="flex justify-between items-center text-xs font-black mb-1">
                            <span
                              className={`flex items-center gap-1.5 ${
                                isMasterNickname(myName) ? MASTER_NEON_CLASS : 'text-cyan-400'
                              }`}
                            >
                              {myName} · {myBp.name}
                              <span className="text-[10px] font-mono px-1.5 py-0.5 rounded bg-slate-900 border border-slate-700 text-emerald-300">
                                휠 {(pvpTelemetry.playerDamage?.wheelsIntact.filter(Boolean).length ?? 4)}/4
                              </span>
                            </span>
                            <span className="font-mono text-slate-300 text-[11px]">
                              잔존 {Math.max(0, 100 - (pvpTelemetry.playerDamage?.destructionPct ?? 0)).toFixed(0)}%
                            </span>
                          </div>
                          <div className="w-full h-3 bg-slate-900 rounded-full overflow-hidden border border-slate-700">
                            <div
                              className={`h-full transition-all duration-150 ${
                                pvpTelemetry.playerImmob?.immobilized
                                  ? 'bg-gradient-to-r from-red-600 to-amber-500 animate-pulse'
                                  : 'bg-gradient-to-r from-cyan-500 to-emerald-400'
                              }`}
                              style={{
                                width: `${Math.max(
                                  0,
                                  100 - (pvpTelemetry.playerDamage?.destructionPct ?? 0)
                                )}%`,
                              }}
                            />
                          </div>
                        </div>

                        <div className="text-center px-2">
                          <div className="text-xs font-black text-violet-300">LIVE 1v1</div>
                          <div className="text-[9px] font-mono text-emerald-300 font-bold">
                            {pvpPingMs !== null ? `${pvpPingMs}ms` : 'SYNC'}
                          </div>
                        </div>

                        {/* Opponent Robot */}
                        <div className="flex-1">
                          <div className="flex justify-between items-center text-xs font-black mb-1">
                            <span className="font-mono text-slate-300 text-[11px]">
                              잔존 {Math.max(0, 100 - (pvpTelemetry.enemyDamage?.destructionPct ?? 0)).toFixed(0)}%
                            </span>
                            <span
                              className={`flex items-center gap-1.5 ${
                                isMasterNickname(oppLabel) ? MASTER_NEON_CLASS : 'text-rose-400'
                              }`}
                            >
                              <span className="text-[10px] font-mono px-1.5 py-0.5 rounded bg-slate-900 border border-slate-700 text-amber-300">
                                휠 {(pvpTelemetry.enemyDamage?.wheelsIntact.filter(Boolean).length ?? 4)}/4
                              </span>
                              {oppLabel} · {oppBp.name}
                            </span>
                          </div>
                          <div className="w-full h-3 bg-slate-900 rounded-full overflow-hidden border border-slate-700">
                            <div
                              className={`h-full transition-all duration-150 ml-auto ${
                                pvpTelemetry.enemyImmob?.immobilized
                                  ? 'bg-gradient-to-r from-amber-500 to-yellow-300 animate-pulse'
                                  : 'bg-gradient-to-r from-red-600 to-orange-500'
                              }`}
                              style={{
                                width: `${Math.max(
                                  0,
                                  100 - (pvpTelemetry.enemyDamage?.destructionPct ?? 0)
                                )}%`,
                              }}
                            />
                          </div>
                        </div>
                      </div>

                      {pvpTelemetry.winner === 'none' && pvpTelemetry.enemyImmob?.immobilized && (
                        <div className="mx-auto px-5 py-1.5 rounded-full bg-emerald-950/90 border border-emerald-400 text-emerald-200 text-xs font-black font-mono shadow-xl backdrop-blur">
                          ⏱️ 상대 이동 불가 ({pvpTelemetry.enemyImmob.reasonLabel}) · K.O. 카운트다운{' '}
                          {pvpTelemetry.enemyImmob.countdownRemainingSec.toFixed(1)}초!
                        </div>
                      )}
                      {pvpTelemetry.winner === 'none' && pvpTelemetry.playerImmob?.immobilized && (
                        <div className="mx-auto px-5 py-1.5 rounded-full bg-red-950/90 border border-red-400 text-red-200 text-xs font-black font-mono shadow-xl backdrop-blur animate-pulse">
                          ⚠️ 내 로봇 이동 불가 ({pvpTelemetry.playerImmob.reasonLabel}) · K.O.까지{' '}
                          {pvpTelemetry.playerImmob.countdownRemainingSec.toFixed(1)}초!
                        </div>
                      )}

                      {pvpTelemetry.winner !== 'none' && (
                        <div
                          className={`mx-auto pointer-events-auto flex items-center gap-3 px-5 py-2 rounded-full text-sm font-black shadow-xl backdrop-blur ${
                            pvpTelemetry.winner === 'draw'
                              ? 'bg-indigo-500/25 border border-indigo-400 text-indigo-100'
                              : 'bg-amber-500/25 border border-amber-400 text-amber-200'
                          }`}
                        >
                          <Trophy className="w-4 h-4" />
                          <span>
                            {pvpTelemetry.winner === 'draw'
                              ? `ONLINE PvP DRAW! 무승부! (${pvpTelemetry.koReason})`
                              : pvpTelemetry.winner === 'player'
                              ? `ONLINE PvP VICTORY! ${myBp.name} 승리! (${pvpTelemetry.koReason})`
                              : `ONLINE PvP DEFEAT! ${oppLabel} 승리! (${pvpTelemetry.koReason})`}
                          </span>
                          <button
                            onClick={() => roomClientRef.current?.requestRematch()}
                            className="px-3 py-1 rounded-full bg-amber-500 hover:bg-amber-400 text-slate-950 text-xs font-black transition"
                          >
                            🔄 재시작
                          </button>
                          <button
                            onClick={() => roomClientRef.current?.backToLobby()}
                            className="px-3 py-1 rounded-full bg-slate-800 hover:bg-slate-700 text-slate-100 border border-slate-600 text-xs font-black transition"
                          >
                            🚪 대기실
                          </button>
                        </div>
                      )}
                    </div>

                    {/* Mutual Consent Small Popup for Rematch (재시작 / 나가기) & Back-to-Lobby (대기실 / 나가기) */}
                    {(() => {
                      const rVotes = pvpRoomState.rematchVotes ?? [];
                      const lVotes = pvpRoomState.lobbyVotes ?? [];
                      const oppRole: RoomRole = pvpRole === 'host' ? 'guest' : 'host';
                      const oppWantsRematch = rVotes.includes(oppRole) && !rVotes.includes(pvpRole);
                      const oppWantsLobby = lVotes.includes(oppRole) && !lVotes.includes(pvpRole);
                      const iWantRematch = rVotes.includes(pvpRole) && !rVotes.includes(oppRole);
                      const iWantLobby = lVotes.includes(pvpRole) && !lVotes.includes(oppRole);

                      if (!oppWantsRematch && !oppWantsLobby && !iWantRematch && !iWantLobby) {
                        return null;
                      }

                      return (
                        <div className="absolute top-28 left-1/2 -translate-x-1/2 z-30 w-80 bg-slate-950/95 border border-slate-600 rounded-2xl p-4 shadow-2xl backdrop-blur-md space-y-3 text-center">
                          {oppWantsRematch && (
                            <>
                              <div className="space-y-1">
                                <div className="text-sm font-black text-amber-300">
                                  🔄 상대방이 재시작을 요청했습니다
                                </div>
                                <div className="text-[11px] text-slate-300">
                                  양쪽 모두 눌러야 경기가 재시작됩니다.
                                </div>
                              </div>
                              <div className="flex items-center gap-2">
                                <button
                                  type="button"
                                  onClick={() => roomClientRef.current?.requestRematch()}
                                  className="flex-1 py-2 rounded-xl bg-amber-500 hover:bg-amber-400 text-slate-950 text-xs font-black shadow transition"
                                >
                                  재시작
                                </button>
                                <button
                                  type="button"
                                  onClick={handleLeaveOnlineRoom}
                                  className="flex-1 py-2 rounded-xl bg-rose-600/90 hover:bg-rose-500 text-white text-xs font-bold shadow transition"
                                >
                                  나가기
                                </button>
                              </div>
                            </>
                          )}

                          {!oppWantsRematch && oppWantsLobby && (
                            <>
                              <div className="space-y-1">
                                <div className="text-sm font-black text-sky-300">
                                  🚪 상대방이 대기실 이동을 요청했습니다
                                </div>
                                <div className="text-[11px] text-slate-300">
                                  양쪽 모두 눌러야 대기실로 이동합니다.
                                </div>
                              </div>
                              <div className="flex items-center gap-2">
                                <button
                                  type="button"
                                  onClick={() => roomClientRef.current?.backToLobby()}
                                  className="flex-1 py-2 rounded-xl bg-sky-600 hover:bg-sky-500 text-white text-xs font-black shadow transition"
                                >
                                  대기실
                                </button>
                                <button
                                  type="button"
                                  onClick={handleLeaveOnlineRoom}
                                  className="flex-1 py-2 rounded-xl bg-rose-600/90 hover:bg-rose-500 text-white text-xs font-bold shadow transition"
                                >
                                  나가기
                                </button>
                              </div>
                            </>
                          )}

                          {!oppWantsRematch && !oppWantsLobby && (iWantRematch || iWantLobby) && (
                            <>
                              <div className="space-y-1">
                                <div className="text-sm font-black text-slate-100">
                                  {iWantRematch
                                    ? '⏳ 재시작 동의 대기 중 (1/2)'
                                    : '⏳ 대기실 이동 동의 대기 중 (1/2)'}
                                </div>
                                <div className="text-[11px] text-slate-400">
                                  상대방에게 확인 팝업이 전송되었습니다.
                                </div>
                              </div>
                              <div className="flex items-center gap-2">
                                <button
                                  type="button"
                                  onClick={() => roomClientRef.current?.cancelVote()}
                                  className="flex-1 py-2 rounded-xl bg-slate-800 hover:bg-slate-700 border border-slate-600 text-slate-200 text-xs font-bold transition"
                                >
                                  요청 취소
                                </button>
                                <button
                                  type="button"
                                  onClick={handleLeaveOnlineRoom}
                                  className="flex-1 py-2 rounded-xl bg-rose-600/90 hover:bg-rose-500 text-white text-xs font-bold transition"
                                >
                                  나가기
                                </button>
                              </div>
                            </>
                          )}
                        </div>
                      );
                    })()}

                    {/* My Robot Live Durability HUD: Weapon + 4 Wheels + Core/Armor */}
                    <div className="absolute bottom-16 left-3">
                      <RobotStatusHud
                        robotName={myBp.name}
                        damage={pvpTelemetry.playerDamage}
                        immob={pvpTelemetry.playerImmob}
                      />
                    </div>

                    {/* Touch / Mouse Controls */}
                    <div className="absolute bottom-3 left-3 flex items-center gap-1.5 bg-slate-950/90 border border-slate-700 px-3 py-2 rounded-xl backdrop-blur shadow-xl">
                      {[
                        { k: 'w', label: 'W 전진' },
                        { k: 's', label: 'S 후진' },
                        { k: 'a', label: 'A 좌회전' },
                        { k: 'd', label: 'D 우회전' },
                      ].map((btn) => (
                        <button
                          key={btn.k}
                          onMouseDown={() => virtualKeysRef.current.add(btn.k)}
                          onMouseUp={() => virtualKeysRef.current.delete(btn.k)}
                          onMouseLeave={() => virtualKeysRef.current.delete(btn.k)}
                          className={`px-2.5 py-1.5 rounded-lg text-xs font-mono font-bold border transition select-none ${
                            pvpTelemetry.activeKeys.includes(btn.k)
                              ? 'bg-cyan-500 border-cyan-300 text-slate-950 scale-105'
                              : 'bg-slate-900 hover:bg-slate-800 border-slate-700 text-slate-200'
                          }`}
                        >
                          {btn.label}
                        </button>
                      ))}
                      <button
                        onMouseDown={() => {
                          virtualKeysRef.current.add(' ');
                          setWeaponTriggerCounter((c) => c + 1);
                        }}
                        onMouseUp={() => virtualKeysRef.current.delete(' ')}
                        onMouseLeave={() => virtualKeysRef.current.delete(' ')}
                        className="px-3 py-1.5 rounded-lg text-xs font-mono font-black bg-red-600 hover:bg-red-500 active:scale-95 text-white border border-red-400 shadow"
                      >
                        SPACE 무기작동!
                      </button>
                    </div>

                    {/* Dedicated Floating Online Battle Chat Window (bottom-right of 3D arena) */}
                    <OnlineBattleChatWindow
                      messages={pvpChatMessages}
                      onSend={(text) => roomClientRef.current?.sendChat(text)}
                      roomCode={pvpRoomState.roomCode}
                    />
                  </main>

                  {/* Right Sidebar: Online Match Telemetry + Detached Parts Feed */}
                  <aside className="w-80 bg-slate-900 border-l border-slate-800 p-3 flex flex-col gap-3 shrink-0 overflow-y-auto">
                    <div className="bg-slate-950 border border-slate-800 p-2.5 rounded-xl space-y-1">
                      <div className="flex items-center justify-between text-xs font-bold text-slate-100">
                        <span>실시간 1:1 온라인 대전</span>
                        <span className="font-mono text-[10px] text-emerald-300">
                          {pvpRole === 'host' ? '방장' : '게스트'} · {pvpPingMs ?? '--'}ms
                        </span>
                      </div>
                      <div className="text-[11px] text-slate-400 font-mono flex items-center justify-between">
                        <span>
                          방 {pvpRoomState.roomCode} · 매치 #{pvpRoomState.matchId}
                        </span>
                        {pvpRole === 'host' && (pvpTelemetry.fairDelayMs ?? 0) > 0 && (
                          <span
                            title="게스트 평균 지연에 맞춘 공정 입력 동기화 (핑 튐 제외)"
                            className="text-[10px] text-sky-300"
                          >
                            공정 동기화 +{pvpTelemetry.fairDelayMs}ms
                          </span>
                        )}
                      </div>
                    </div>

                    <div className="grid grid-cols-2 gap-2 text-xs font-mono">
                      <div className="bg-slate-950 p-2 rounded-lg border border-slate-800">
                        <div className="text-[10px] text-slate-500">내 주행 속도</div>
                        <div className="text-base font-bold text-sky-300">
                          {pvpTelemetry.playerSpeed.toFixed(1)} m/s
                        </div>
                      </div>
                      <div className="bg-slate-950 p-2 rounded-lg border border-slate-800">
                        <div className="text-[10px] text-slate-500">내 무기 회전수</div>
                        <div className="text-base font-bold text-red-400">
                          {pvpTelemetry.weaponTipRpm !== undefined
                            ? `${pvpTelemetry.weaponRpm.toFixed(0)} / ${pvpTelemetry.weaponTipRpm.toFixed(0)} RPM`
                            : `${pvpTelemetry.weaponRpm.toFixed(0)} RPM`}
                        </div>
                      </div>
                      <div className="bg-slate-950 p-2 rounded-lg border border-slate-800 col-span-2">
                        <div className="text-[10px] text-slate-500">내 무기 회전 에너지</div>
                        <div className="text-base font-bold text-orange-300">
                          {pvpTelemetry.weaponTipEnergyJ !== undefined
                            ? `${pvpTelemetry.weaponEnergyJ.toFixed(0)} / ${pvpTelemetry.weaponTipEnergyJ.toFixed(0)} J`
                            : `${pvpTelemetry.weaponEnergyJ.toFixed(0)} J`}
                        </div>
                      </div>
                    </div>

                    {pvpTelemetry.enemyDamage && (
                      <div className="bg-slate-950 p-2.5 rounded-xl border border-slate-800 space-y-1.5">
                        <div className="text-[11px] font-bold text-rose-400 flex justify-between">
                          <span>상대 부위별 내구도 ({oppLabel})</span>
                          <span className="font-mono text-amber-300">
                            {pvpTelemetry.enemyDamage.detachedParts}/{pvpTelemetry.enemyDamage.totalParts} 이탈
                          </span>
                        </div>
                        {(Object.keys(MATERIAL_CATEGORY_SPECS) as StructuralCategory[]).map((cat) => {
                          const spec = MATERIAL_CATEGORY_SPECS[cat];
                          const st = pvpTelemetry.enemyDamage!.byCategory[cat];
                          return (
                            <div key={cat} className="space-y-0.5">
                              <div className="flex justify-between text-[10px] font-mono">
                                <span className="text-slate-300">{spec.label}</span>
                                <span className="text-slate-400">
                                  {st.intact}/{st.total} ({st.hpPct}%)
                                </span>
                              </div>
                              <div className="w-full h-1.5 bg-slate-900 rounded-full overflow-hidden">
                                <div
                                  className={`h-full ${spec.barColor} transition-all duration-150`}
                                  style={{ width: `${st.hpPct}%` }}
                                />
                              </div>
                            </div>
                          );
                        })}
                      </div>
                    )}

                    <div className="flex-1 bg-slate-950 p-2.5 rounded-xl border border-slate-800 flex flex-col min-h-[140px]">
                      <div className="text-[11px] font-bold text-amber-400 flex items-center gap-1.5 mb-2">
                        <Flame className="w-3.5 h-3.5" />
                        실시간 PvP 파츠 파손 로그
                      </div>
                      {pvpTelemetry.detachedLogs.length === 0 ? (
                        <div className="text-[11px] text-slate-500 text-center my-auto">
                          WASD로 돌진하고 SPACE로 무기를 작동시켜 상대 로봇의 파츠와 바퀴를 날려버리세요!
                        </div>
                      ) : (
                        <div className="space-y-1 font-mono text-[10px] overflow-y-auto">
                          {pvpTelemetry.detachedLogs.map((log, idx) => {
                            const spec = MATERIAL_CATEGORY_SPECS[log.category];
                            return (
                              <div
                                key={idx}
                                className="flex items-center justify-between bg-slate-900 px-2 py-1 rounded border border-slate-800 gap-1"
                              >
                                <span
                                  className={`truncate ${
                                    log.side === 'enemy' ? 'text-emerald-300' : 'text-red-300'
                                  }`}
                                >
                                  [{log.side === 'enemy' ? '상대' : '내 로봇'}] {log.partName}
                                </span>
                                <span
                                  className={`text-[8px] px-1 py-0.5 rounded border shrink-0 ${spec.colorClass}`}
                                >
                                  {spec.shortLabel}
                                </span>
                              </div>
                            );
                          })}
                        </div>
                      )}
                    </div>
                  </aside>
                </>
              );
            })()
          )}
        </div>
      )}

      {/* ==================== TAB 4: FULL 3D ROBOTICS & PHYSICS TESTING LABORATORY ==================== */}
      {activeTab === 'testbed' && (
        <div className="flex-1 flex min-h-0">
          {/* Left Panel: Experiments + Live Environment Controls + Debug Overlays */}
          <aside className="w-80 bg-slate-900 border-r border-slate-800 flex flex-col h-full shrink-0">
            <div className="p-3 border-b border-slate-800 flex items-center justify-between shrink-0">
              <h2 className="text-xs font-black text-emerald-400 flex items-center gap-1.5">
                <Cpu className="w-4 h-4" />
                3D 물리 계측 실험실 ({SCENARIOS.length}종)
              </h2>
              <button
                onClick={() => setTestResetCounter((c) => c + 1)}
                title="현재 실험 초기화"
                className="px-2 py-1 rounded bg-slate-800 hover:bg-slate-700 text-amber-400 text-[10px] font-bold flex items-center gap-1"
              >
                <RotateCcw className="w-3 h-3" />
                초기화
              </button>
            </div>

            <div className="flex-1 overflow-y-auto p-2.5 space-y-3">
              {/* Experiment Selector */}
              <div className="space-y-1.5">
                <div className="text-[10px] font-bold text-slate-400 px-0.5">실험 시나리오 선택</div>
                {SCENARIOS.map((sc) => (
                  <button
                    key={sc.id}
                    onClick={() => {
                      setScenarioId(sc.id);
                      setTestResetCounter((c) => c + 1);
                    }}
                    className={`w-full text-left p-2 rounded-lg border transition ${
                      sc.id === scenarioId
                        ? 'bg-emerald-950/60 border-emerald-500 shadow'
                        : 'bg-slate-800/70 border-slate-700/60 hover:bg-slate-800'
                    }`}
                  >
                    <div className="text-xs font-bold text-slate-100">{sc.title}</div>
                    <div className="text-[10px] font-mono text-emerald-400/90 mt-0.5">{sc.subtitle}</div>
                  </button>
                ))}
              </div>

              {/* Live Physical Environment Parameters */}
              <div className="bg-slate-950/85 border border-slate-800 rounded-xl p-2.5 space-y-2.5">
                <div className="text-[11px] font-bold text-cyan-300 flex items-center justify-between">
                  <span className="flex items-center gap-1">
                    <Sliders className="w-3.5 h-3.5" />
                    실시간 물리 환경 조절
                  </span>
                  <button
                    type="button"
                    onClick={() =>
                      setDebug((d) => ({
                        ...d,
                        gravityY: -9.81,
                        floorFriction: 0.75,
                        globalRestitution: 0.3,
                        substeps: 2,
                        timeScale: 1.0,
                      }))
                    }
                    className="text-[10px] text-slate-400 hover:text-white underline"
                  >
                    지구 표준
                  </button>
                </div>

                {/* Gravity Presets + Slider */}
                <div className="space-y-1">
                  <div className="flex justify-between text-[10px] font-mono">
                    <span className="text-slate-400">중력 가속도 (g)</span>
                    <span className="text-cyan-300 font-bold">{debug.gravityY.toFixed(2)} m/s²</span>
                  </div>
                  <div className="grid grid-cols-5 gap-1">
                    {[
                      { label: '무중력', g: 0 },
                      { label: '달', g: -1.62 },
                      { label: '화성', g: -3.72 },
                      { label: '지구', g: -9.81 },
                      { label: '목성', g: -24.8 },
                    ].map((preset) => (
                      <button
                        key={preset.label}
                        type="button"
                        onClick={() => setDebug((d) => ({ ...d, gravityY: preset.g }))}
                        className={`py-0.5 rounded text-[9px] font-bold border transition ${
                          Math.abs(debug.gravityY - preset.g) < 0.2
                            ? 'bg-cyan-600 border-cyan-400 text-white'
                            : 'bg-slate-900 border-slate-700 text-slate-400 hover:text-slate-200'
                        }`}
                      >
                        {preset.label}
                      </button>
                    ))}
                  </div>
                  <input
                    type="range"
                    min={-25}
                    max={0}
                    step={0.1}
                    value={debug.gravityY}
                    onChange={(e) => setDebug((d) => ({ ...d, gravityY: Number(e.target.value) }))}
                    className="w-full accent-cyan-400"
                  />
                </div>

                {/* Floor Friction Slider */}
                <div className="space-y-0.5">
                  <div className="flex justify-between text-[10px] font-mono">
                    <span className="text-slate-400">바닥 마찰계수 (μ)</span>
                    <span className="text-emerald-300">
                      {debug.floorFriction.toFixed(2)}{' '}
                      {debug.floorFriction <= 0.12 ? '(얼음판)' : debug.floorFriction >= 1.1 ? '(고그립)' : ''}
                    </span>
                  </div>
                  <input
                    type="range"
                    min={0.05}
                    max={1.4}
                    step={0.05}
                    value={debug.floorFriction}
                    onChange={(e) =>
                      setDebug((d) => ({ ...d, floorFriction: Number(e.target.value) }))
                    }
                    className="w-full accent-emerald-400"
                  />
                </div>

                {/* Global Restitution Slider */}
                <div className="space-y-0.5">
                  <div className="flex justify-between text-[10px] font-mono">
                    <span className="text-slate-400">충돌 반발계수 (e)</span>
                    <span className="text-amber-300">
                      {debug.globalRestitution.toFixed(2)}{' '}
                      {debug.globalRestitution >= 0.8 ? '(슈퍼볼)' : ''}
                    </span>
                  </div>
                  <input
                    type="range"
                    min={0.05}
                    max={0.95}
                    step={0.05}
                    value={debug.globalRestitution}
                    onChange={(e) =>
                      setDebug((d) => ({ ...d, globalRestitution: Number(e.target.value) }))
                    }
                    className="w-full accent-amber-400"
                  />
                </div>

                {/* Substeps Precision */}
                <div className="flex items-center justify-between text-[10px]">
                  <span className="text-slate-400">솔버 정밀도 (Substeps)</span>
                  <div className="flex gap-1">
                    {[1, 2, 3, 4].map((st) => (
                      <button
                        key={st}
                        type="button"
                        onClick={() => setDebug((d) => ({ ...d, substeps: st }))}
                        className={`px-2 py-0.5 rounded font-mono text-[10px] ${
                          debug.substeps === st
                            ? 'bg-emerald-600 text-white font-bold'
                            : 'bg-slate-800 text-slate-400'
                        }`}
                      >
                        {st}x
                      </button>
                    ))}
                  </div>
                </div>
              </div>
            </div>

            {/* Bottom Playback & 5 Scientific Debug Overlays */}
            <div className="p-3 border-t border-slate-800 bg-slate-950/90 space-y-2 shrink-0">
              <div className="flex items-center gap-1.5">
                <button
                  onClick={() => setDebug((d) => ({ ...d, paused: !d.paused }))}
                  className="flex-1 py-1.5 rounded-lg bg-emerald-700 hover:bg-emerald-600 text-xs font-bold flex items-center justify-center gap-1"
                >
                  {debug.paused ? <Play className="w-3.5 h-3.5" /> : <Pause className="w-3.5 h-3.5" />}
                  {debug.paused ? '재생' : '일시정지'}
                </button>
                <button
                  onClick={() => {
                    setDebug((d) => ({ ...d, paused: true }));
                    setStepOnceCounter((c) => c + 1);
                  }}
                  className="px-3 py-1.5 rounded-lg bg-slate-800 hover:bg-slate-700 text-xs font-bold flex items-center gap-1"
                >
                  <SkipForward className="w-3.5 h-3.5 text-cyan-400" />
                  1프레임
                </button>
              </div>

              <div className="grid grid-cols-5 gap-1">
                {[
                  { key: 'showContacts' as const, label: '접촉점', activeCls: 'bg-emerald-950 border-emerald-500 text-emerald-300' },
                  { key: 'showVelocity' as const, label: '속도', activeCls: 'bg-sky-950 border-sky-500 text-sky-300' },
                  { key: 'showCom' as const, label: 'CoM', activeCls: 'bg-pink-950 border-pink-500 text-pink-300' },
                  { key: 'showTrails' as const, label: '궤적', activeCls: 'bg-cyan-950 border-cyan-500 text-cyan-300' },
                  { key: 'showWireframe' as const, label: '와이어', activeCls: 'bg-amber-950 border-amber-500 text-amber-300' },
                ].map((ov) => (
                  <button
                    key={ov.key}
                    type="button"
                    onClick={() => setDebug((d) => ({ ...d, [ov.key]: !d[ov.key] }))}
                    className={`py-1 rounded text-[10px] font-bold border transition ${
                      debug[ov.key]
                        ? ov.activeCls
                        : 'bg-slate-900 border-slate-700 text-slate-500 hover:text-slate-300'
                    }`}
                  >
                    {ov.label}
                  </button>
                ))}
              </div>

              <div className="text-[11px] text-slate-300 flex items-center justify-between">
                <span className="text-[10px] text-slate-400">타임스케일</span>
                <div className="flex gap-1">
                  {[0.1, 0.25, 0.5, 1.0, 1.5].map((ts) => (
                    <button
                      key={ts}
                      onClick={() => setDebug((d) => ({ ...d, timeScale: ts }))}
                      className={`px-1.5 py-0.5 rounded font-mono text-[10px] ${
                        debug.timeScale === ts ? 'bg-cyan-600 text-white font-bold' : 'bg-slate-800 text-slate-400'
                      }`}
                    >
                      {ts}x
                    </button>
                  ))}
                </div>
              </div>
            </div>
          </aside>

          {/* Center 3D Laboratory Viewport + Hands-On Equipment Toolbar */}
          <main className="flex-1 relative min-w-0">
            <PhysicsViewport
              scenarioId={scenarioId}
              resetCounter={testResetCounter}
              stepOnceCounter={stepOnceCounter}
              labCommand={labCommand}
              debug={debug}
              onTelemetry={setTestTelemetry}
            />

            {/* Top Lab Status Header */}
            <div className="absolute top-3 left-3 right-3 pointer-events-none flex items-start justify-between gap-3">
              <div className="bg-slate-950/88 border border-slate-700/80 px-3.5 py-2 rounded-xl backdrop-blur max-w-xl shadow-xl">
                <div className="text-xs font-bold text-emerald-300 flex items-center gap-2">
                  <span>{currentScenario.title}</span>
                  <span className="text-[10px] font-mono px-1.5 py-0.5 rounded bg-slate-900 border border-slate-700 text-cyan-300">
                    g={debug.gravityY.toFixed(1)} · μ={debug.floorFriction.toFixed(2)} · e={debug.globalRestitution.toFixed(2)}
                  </span>
                </div>
                <div className="text-[11px] text-slate-300 mt-0.5">{currentScenario.description}</div>
                <div className="text-[10px] text-amber-300 font-semibold mt-0.5">
                  카메라 이동: W/A/S/D (Q/E 상하 · Shift 가속 · 마우스 드래그 회전) · 장치: Space · 테스트 로봇: 방향키
                </div>
              </div>
            </div>

            {/* Bottom Interactive Laboratory Equipment & Spawner Workbench */}
            <div className="absolute bottom-4 left-1/2 -translate-x-1/2 bg-slate-950/92 border border-cyan-600/50 px-3 py-2 rounded-2xl shadow-2xl backdrop-blur flex items-center gap-1.5 flex-wrap justify-center max-w-[96%]">
              <span className="text-[10px] font-bold text-cyan-300 px-1.5 hidden sm:inline">
                실험 장비
              </span>
              <button
                type="button"
                onClick={() => sendLabCommand('spawn-cube')}
                className="px-2.5 py-1.5 rounded-lg bg-slate-800 hover:bg-sky-700 border border-slate-700 text-[11px] font-bold text-slate-100 transition"
              >
                📦 +큐브 5kg
              </button>
              <button
                type="button"
                onClick={() => sendLabCommand('spawn-sphere')}
                className="px-2.5 py-1.5 rounded-lg bg-slate-800 hover:bg-amber-700 border border-slate-700 text-[11px] font-bold text-slate-100 transition"
              >
                🟠 +탄성구
              </button>
              <button
                type="button"
                onClick={() => sendLabCommand('spawn-cylinder')}
                className="px-2.5 py-1.5 rounded-lg bg-slate-800 hover:bg-emerald-700 border border-slate-700 text-[11px] font-bold text-slate-100 transition"
              >
                🛢️ +드럼통
              </button>
              <button
                type="button"
                onClick={() => sendLabCommand('spawn-tower')}
                className="px-2.5 py-1.5 rounded-lg bg-slate-800 hover:bg-indigo-700 border border-slate-700 text-[11px] font-bold text-slate-100 transition"
              >
                🏗️ +파괴타워
              </button>
              <div className="h-5 w-px bg-slate-700 mx-0.5" />
              <button
                type="button"
                onClick={() => sendLabCommand('fire-cannon')}
                className="px-3 py-1.5 rounded-lg bg-rose-600 hover:bg-rose-500 active:scale-95 border border-rose-400 text-[11px] font-black text-white shadow transition"
              >
                💥 16kg 강구 발사
              </button>
              <button
                type="button"
                onClick={() => sendLabCommand('radial-blast')}
                className="px-2.5 py-1.5 rounded-lg bg-amber-600 hover:bg-amber-500 active:scale-95 border border-amber-400 text-[11px] font-black text-slate-950 shadow transition"
              >
                ⚡ 충격파
              </button>
              <button
                type="button"
                onClick={() => sendLabCommand('trigger-action')}
                className="px-2.5 py-1.5 rounded-lg bg-cyan-600 hover:bg-cyan-500 active:scale-95 border border-cyan-400 text-[11px] font-black text-white shadow transition"
              >
                🔧 장치 작동 (Space)
              </button>
            </div>
          </main>

          {/* Right Panel: Live Oscilloscopes + Scientific Telemetry + Impact Sensor Log */}
          <aside className="w-80 bg-slate-900 border-l border-slate-800 p-3 flex flex-col gap-3 shrink-0 overflow-y-auto">
            <div className="font-bold text-xs text-emerald-400 flex items-center justify-between pb-1.5 border-b border-slate-800">
              <span className="flex items-center gap-1.5">
                <Activity className="w-4 h-4" />
                실시간 오실로스코프 · 계측기
              </span>
              <span className="font-mono text-[10px] text-slate-400">60Hz SAT</span>
            </div>

            {/* Oscilloscope 1: Total Kinetic Energy Waveform */}
            {(() => {
              const maxKe = Math.max(100, ...testTelemetry.keHistory);
              const kePts = testTelemetry.keHistory
                .map((v, i) => {
                  const x = (i / Math.max(1, testTelemetry.keHistory.length - 1)) * 260;
                  const y = 52 - (v / maxKe) * 46;
                  return `${x.toFixed(1)},${y.toFixed(1)}`;
                })
                .join(' ');
              const maxImp = Math.max(50, ...testTelemetry.impulseHistory);
              return (
                <div className="space-y-2">
                  <div className="bg-slate-950 border border-slate-800 rounded-xl p-2 space-y-1">
                    <div className="flex justify-between text-[10px] font-mono">
                      <span className="text-cyan-400 font-bold">총 운동에너지 KE (J)</span>
                      <span className="text-cyan-200">{testTelemetry.stats.totalKineticEnergy.toFixed(0)} J</span>
                    </div>
                    <svg viewBox="0 0 260 56" className="w-full h-14 bg-slate-900/80 rounded border border-slate-800">
                      <line x1="0" y1="28" x2="260" y2="28" stroke="#1e293b" strokeDasharray="3 3" />
                      <polyline
                        fill="none"
                        stroke="#22d3ee"
                        strokeWidth="2"
                        points={kePts}
                      />
                    </svg>
                  </div>

                  {/* Oscilloscope 2: Impact Impulse Spike Monitor */}
                  <div className="bg-slate-950 border border-slate-800 rounded-xl p-2 space-y-1">
                    <div className="flex justify-between text-[10px] font-mono">
                      <span className="text-amber-400 font-bold">충돌 임펄스 스파이크 (N·s)</span>
                      <span className="text-amber-200">최대 {testTelemetry.peakImpulseNs} N·s</span>
                    </div>
                    <svg viewBox="0 0 260 48" className="w-full h-12 bg-slate-900/80 rounded border border-slate-800">
                      {testTelemetry.impulseHistory.map((v, i) => {
                        const h = Math.max(0, (v / maxImp) * 42);
                        const x = (i / Math.max(1, testTelemetry.impulseHistory.length)) * 260;
                        return h > 0.5 ? (
                          <rect
                            key={i}
                            x={x}
                            y={45 - h}
                            width="3.2"
                            height={h}
                            fill={v > 80 ? '#f43f5e' : '#f59e0b'}
                          />
                        ) : null;
                      })}
                    </svg>
                  </div>
                </div>
              );
            })()}

            {/* Scientific KPI Measurement Grid */}
            <div className="grid grid-cols-2 gap-1.5 text-[11px] font-mono">
              <div className="bg-slate-950 p-2 rounded-lg border border-slate-800">
                <div className="text-[9px] text-slate-500">솔버 연산 시간</div>
                <div className="text-sm font-bold text-emerald-300">
                  {testTelemetry.stats.stepTimeMs.toFixed(2)} ms
                </div>
              </div>
              <div className="bg-slate-950 p-2 rounded-lg border border-slate-800">
                <div className="text-[9px] text-slate-500">활성 강체 · 접촉점</div>
                <div className="text-sm font-bold text-sky-300">
                  {testTelemetry.bodyCount}체 · {testTelemetry.stats.contactPointCount}점
                </div>
              </div>
              <div className="bg-slate-950 p-2 rounded-lg border border-slate-800">
                <div className="text-[9px] text-slate-500">최고 속도</div>
                <div className="text-sm font-bold text-cyan-300">
                  {testTelemetry.maxSpeedMs.toFixed(1)} m/s
                </div>
              </div>
              <div className="bg-slate-950 p-2 rounded-lg border border-slate-800">
                <div className="text-[9px] text-slate-500">최고 도달 고도</div>
                <div className="text-sm font-bold text-amber-300">
                  {testTelemetry.maxAltitudeM.toFixed(2)} m
                </div>
              </div>
              <div className="bg-slate-950 p-2 rounded-lg border border-slate-800">
                <div className="text-[9px] text-slate-500">무기 RPM · 자이로 롤</div>
                <div className="text-xs font-bold text-rose-300">
                  {testTelemetry.weaponRpm.toFixed(0)} · {testTelemetry.playerRollDeg.toFixed(1)}°
                </div>
              </div>
              <div className="bg-slate-950 p-2 rounded-lg border border-slate-800">
                <div className="text-[9px] text-slate-500">파단된 조인트</div>
                <div className="text-sm font-bold text-purple-300">
                  {testTelemetry.brokenJointCount} 개
                </div>
              </div>
            </div>

            {/* Live Impact Sensor Log */}
            <div className="flex-1 bg-slate-950 border border-slate-800 rounded-xl p-2.5 flex flex-col min-h-[140px]">
              <div className="text-[11px] font-bold text-amber-400 flex items-center gap-1.5 mb-2">
                <Flame className="w-3.5 h-3.5" />
                실시간 충격 센서 로그
              </div>
              {testTelemetry.recentImpacts.length === 0 ? (
                <div className="text-[11px] text-slate-500 text-center my-auto">
                  강구를 발사하거나 물체를 투하하면 실시간 충돌 임펄스(N·s)가 여기에 기록됩니다.
                </div>
              ) : (
                <div className="space-y-1 font-mono text-[10px] overflow-y-auto">
                  {testTelemetry.recentImpacts.map((imp, idx) => (
                    <div
                      key={idx}
                      className="flex items-center justify-between bg-slate-900 px-2 py-1 rounded border border-slate-800 gap-1"
                    >
                      <span className="truncate text-slate-300">
                        [{imp.time}] {imp.label}
                      </span>
                      <span className="text-amber-300 font-bold shrink-0">{imp.impulse} N·s</span>
                    </div>
                  ))}
                </div>
              )}
            </div>
          </aside>
        </div>
      )}

      {/* Account Registration & Login Modal */}
      {authModalMode && (
        <AuthDialogModal
          mode={authModalMode}
          onClose={() => setAuthModalMode(null)}
          onSwitchMode={(nextMode) => setAuthModalMode(nextMode)}
          onLoginSuccess={handleLoginSuccess}
        />
      )}

      {/* Master Admin Approval Mailbox Modal (SATO only) */}
      {masterMailOpen && authToken && authUser?.role === 'master' && (
        <MasterMailModal
          token={authToken}
          onClose={() => {
            setMasterMailOpen(false);
            setLeaderboardRefreshKey((k) => k + 1);
          }}
          onPendingCountChange={(cnt) => {
            setMasterPendingCount(cnt);
            setLeaderboardRefreshKey((k) => k + 1);
          }}
        />
      )}

      {/* Master Dedicated Server Notice Chat Modal (SATO only) */}
      {serverNoticeOpen && authToken && authUser?.role === 'master' && (
        <ServerNoticeModal
          token={authToken}
          history={serverNoticeHistory}
          onSent={(item) => setServerNoticeHistory((prev) => [item, ...prev].slice(0, 30))}
          onClose={() => setServerNoticeOpen(false)}
        />
      )}

      {/* Global Top Server Notice Banner (auto-hides after 3 seconds) */}
      {activeServerNotice && (
        <div className="fixed top-14 left-1/2 -translate-x-1/2 z-50 pointer-events-none max-w-xl w-[92%]">
          <div className="px-5 py-3 rounded-2xl bg-gradient-to-r from-pink-950/95 via-slate-950/95 to-amber-950/95 border-2 border-pink-400/80 shadow-2xl backdrop-blur-md flex items-center gap-3">
            <div className="w-8 h-8 rounded-xl bg-pink-500/25 border border-pink-400 flex items-center justify-center shrink-0">
              <Megaphone className="w-4 h-4 text-pink-300 animate-pulse" />
            </div>
            <div className="min-w-0">
              <div className="text-[10px] font-black text-pink-300 tracking-wide">
                서버 전체 공지 · {activeServerNotice.senderName}
              </div>
              <div className="text-sm font-bold text-white break-words">
                {activeServerNotice.text}
              </div>
            </div>
          </div>
        </div>
      )}

      {/* Garage Save Limit / Error Toast */}
      {garageErrorToast && (
        <div className="fixed top-14 right-4 z-50 px-4 py-2.5 rounded-xl bg-rose-950/95 border border-rose-500 text-xs font-bold text-rose-100 shadow-2xl">
          {garageErrorToast}
        </div>
      )}
    </div>
  );
}

export default App;
