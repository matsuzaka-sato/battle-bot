// Physical Modal Synthesis Combat Audio Engine
// Excites parallel high-Q bandpass steel plate resonators with micro-impulse bursts
// to produce authentic, non-synthetic steel-on-steel clangs, grinds, and heavy slams.

let audioCtx: AudioContext | null = null;
let impulseBuffer: AudioBuffer | null = null;
let scrapeBuffer: AudioBuffer | null = null;
let muted = false;

const lastPlayMs: Record<string, number> = {};

function getCtx(): AudioContext | null {
  if (muted || typeof window === 'undefined') return null;
  if (!audioCtx) {
    const Ctor =
      window.AudioContext ||
      (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
    if (!Ctor) return null;
    audioCtx = new Ctor();
  }
  if (audioCtx.state === 'suspended') {
    void audioCtx.resume().catch(() => {});
  }
  return audioCtx;
}

/** 12ms sharp steel-on-steel contact impulse (0.4ms attack, exponential decay) */
function getImpulseBuffer(ctx: AudioContext): AudioBuffer {
  if (impulseBuffer && impulseBuffer.sampleRate === ctx.sampleRate) {
    return impulseBuffer;
  }
  const len = Math.floor(ctx.sampleRate * 0.018);
  const buf = ctx.createBuffer(1, len, ctx.sampleRate);
  const data = buf.getChannelData(0);
  const attackSamples = Math.max(4, Math.floor(ctx.sampleRate * 0.0004));
  for (let i = 0; i < len; i++) {
    const env = i < attackSamples ? i / attackSamples : Math.exp(-i / (ctx.sampleRate * 0.0035));
    data[i] = (Math.random() * 2 - 1) * env;
  }
  impulseBuffer = buf;
  return buf;
}

/** 160ms serrated tooth-chatter friction buffer for spinning saw bites */
function getScrapeBuffer(ctx: AudioContext): AudioBuffer {
  if (scrapeBuffer && scrapeBuffer.sampleRate === ctx.sampleRate) {
    return scrapeBuffer;
  }
  const len = Math.floor(ctx.sampleRate * 0.16);
  const buf = ctx.createBuffer(1, len, ctx.sampleRate);
  const data = buf.getChannelData(0);
  for (let i = 0; i < len; i++) {
    const t = i / ctx.sampleRate;
    // Rapid mechanical tooth chatter (~75Hz bursts) + exponential fade
    const chatter = Math.pow(0.5 + 0.5 * Math.sin(t * Math.PI * 2 * 78), 3);
    const fade = Math.exp(-t / 0.065);
    data[i] = (Math.random() * 2 - 1) * (0.25 + 0.75 * chatter) * fade;
  }
  scrapeBuffer = buf;
  return buf;
}

function canPlay(channel: string, cooldownMs: number): boolean {
  const now = performance.now();
  const prev = lastPlayMs[channel] ?? 0;
  if (now - prev < cooldownMs) return false;
  lastPlayMs[channel] = now;
  return true;
}

export function unlockCombatAudio(): void {
  const ctx = getCtx();
  if (ctx && ctx.state === 'suspended') {
    void ctx.resume().catch(() => {});
  }
}

export function setCombatAudioMuted(nextMuted: boolean): void {
  muted = nextMuted;
}

export function isCombatAudioMuted(): boolean {
  return muted;
}

/**
 * Excites a bank of parallel high-Q steel resonator modes with an impulse buffer.
 * Real steel plates ring at non-integer frequency ratios!
 */
function triggerSteelModalRing(
  ctx: AudioContext,
  exciter: AudioBuffer,
  modesHz: number[],
  qs: number[],
  gains: number[],
  masterVol: number,
  durationSec: number
): void {
  const now = ctx.currentTime;
  const master = ctx.createGain();
  master.gain.setValueAtTime(masterVol, now);
  master.gain.exponentialRampToValueAtTime(0.001, now + durationSec);
  master.connect(ctx.destination);

  const src = ctx.createBufferSource();
  src.buffer = exciter;

  for (let i = 0; i < modesHz.length; i++) {
    const bp = ctx.createBiquadFilter();
    bp.type = 'bandpass';
    bp.frequency.setValueAtTime(modesHz[i], now);
    bp.Q.setValueAtTime(qs[i], now);

    const g = ctx.createGain();
    g.gain.setValueAtTime(gains[i], now);

    src.connect(bp).connect(g).connect(master);
  }

  // Raw hard-contact transient click
  const clickLp = ctx.createBiquadFilter();
  clickLp.type = 'lowpass';
  clickLp.frequency.setValueAtTime(3400, now);
  const clickGain = ctx.createGain();
  clickGain.gain.setValueAtTime(0.55, now);
  clickGain.gain.exponentialRampToValueAtTime(0.001, now + 0.025);
  src.connect(clickLp).connect(clickGain).connect(master);

  src.start(now);
  src.stop(now + durationSec + 0.02);
}

/** Authentic heavy steel-on-steel collision clang */
export function playMetalClang(intensity = 0.6): void {
  if (!canPlay('clang', 60)) return;
  const ctx = getCtx();
  if (!ctx) return;

  const vol = Math.max(0.18, Math.min(0.85, intensity * 0.72));
  const pitchJitter = 0.92 + Math.random() * 0.16;
  // Inharmonic thick steel armor plate modes (1 : 1.81 : 3.12 : 5.04)
  const modes = [295, 534, 920, 1485, 2260].map((f) => f * pitchJitter);
  const qs = [14, 18, 22, 24, 20];
  const gains = [1.4, 1.15, 0.95, 0.65, 0.38];

  triggerSteelModalRing(ctx, getImpulseBuffer(ctx), modes, qs, gains, vol, 0.24);
}

/** Real spinning steel teeth biting & scraping into steel armor */
export function playSawGrind(intensity = 0.7): void {
  if (!canPlay('grind', 80)) return;
  const ctx = getCtx();
  if (!ctx) return;

  const vol = Math.max(0.16, Math.min(0.75, intensity * 0.65));
  const pitchJitter = 0.94 + Math.random() * 0.14;
  const modes = [680, 1190, 1920, 2850].map((f) => f * pitchJitter);
  const qs = [10, 14, 16, 12];
  const gains = [0.9, 1.1, 0.85, 0.5];

  triggerSteelModalRing(ctx, getScrapeBuffer(ctx), modes, qs, gains, vol, 0.19);
}

/** Heavy sledgehammer / anvil steel slam (deep sub-punch + thick steel plate modes) */
export function playHeavyHammerSlam(intensity = 0.85): void {
  if (!canPlay('hammer', 95)) return;
  const ctx = getCtx();
  if (!ctx) return;

  const vol = Math.max(0.32, Math.min(0.95, intensity * 0.85));
  const now = ctx.currentTime;

  // Heavy anvil/plate modal resonance
  const pitchJitter = 0.94 + Math.random() * 0.12;
  const modes = [155, 282, 468, 790, 1240].map((f) => f * pitchJitter);
  const qs = [12, 16, 20, 18, 14];
  const gains = [1.7, 1.35, 1.05, 0.65, 0.35];
  triggerSteelModalRing(ctx, getImpulseBuffer(ctx), modes, qs, gains, vol, 0.32);

  // Physical chassis sub-bass shockwave thud
  const sub = ctx.createOscillator();
  const sGain = ctx.createGain();
  sub.type = 'sine';
  sub.frequency.setValueAtTime(92, now);
  sub.frequency.exponentialRampToValueAtTime(28, now + 0.24);
  sGain.gain.setValueAtTime(vol * 0.55, now);
  sGain.gain.exponentialRampToValueAtTime(0.001, now + 0.26);
  sub.connect(sGain).connect(ctx.destination);
  sub.start(now);
  sub.stop(now + 0.28);
}

/** Pneumatic CO2 flipper mechanical punch + air release */
export function playPneumaticFlip(): void {
  if (!canPlay('flip', 140)) return;
  const ctx = getCtx();
  if (!ctx) return;

  const now = ctx.currentTime;
  const modes = [210, 440, 880];
  triggerSteelModalRing(ctx, getImpulseBuffer(ctx), modes, [10, 12, 8], [1.0, 0.7, 0.4], 0.32, 0.12);

  const src = ctx.createBufferSource();
  src.buffer = getScrapeBuffer(ctx);
  const bp = ctx.createBiquadFilter();
  bp.type = 'bandpass';
  bp.frequency.setValueAtTime(1150, now);
  bp.Q.setValueAtTime(1.1, now);
  const gain = ctx.createGain();
  gain.gain.setValueAtTime(0.18, now);
  gain.gain.exponentialRampToValueAtTime(0.001, now + 0.13);
  src.connect(bp).connect(gain).connect(ctx.destination);
  src.start(now);
  src.stop(now + 0.14);
}

/** Sharp steel bolt snap & clatter when a part breaks off */
export function playPartDetach(): void {
  if (!canPlay('detach', 90)) return;
  const ctx = getCtx();
  if (!ctx) return;

  const modes = [380, 710, 1340, 2150];
  triggerSteelModalRing(ctx, getImpulseBuffer(ctx), modes, [16, 22, 24, 18], [0.9, 1.1, 0.85, 0.5], 0.45, 0.18);
}
