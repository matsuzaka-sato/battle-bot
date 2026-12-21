// Procedural Web Audio API Combat Sound Synthesizer
// Tuned for deep, heavy, dull steel-on-steel BattleBot impacts (no bright synth beeps!).

let audioCtx: AudioContext | null = null;
let noiseBuffer: AudioBuffer | null = null;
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

function getNoiseBuffer(ctx: AudioContext): AudioBuffer {
  if (noiseBuffer && noiseBuffer.sampleRate === ctx.sampleRate) {
    return noiseBuffer;
  }
  const len = Math.floor(ctx.sampleRate * 0.6);
  const buf = ctx.createBuffer(1, len, ctx.sampleRate);
  const data = buf.getChannelData(0);
  for (let i = 0; i < len; i++) {
    data[i] = Math.random() * 2 - 1;
  }
  noiseBuffer = buf;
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

/** Heavy, dull thick-steel collision thud + damped clunk */
export function playMetalClang(intensity = 0.6): void {
  if (!canPlay('clang', 65)) return;
  const ctx = getCtx();
  if (!ctx) return;

  const vol = Math.max(0.08, Math.min(0.45, intensity * 0.38));
  const now = ctx.currentTime;

  // 1. Heavy chassis body thud (95Hz -> 36Hz)
  const body = ctx.createOscillator();
  const bodyGain = ctx.createGain();
  body.type = 'sine';
  body.frequency.setValueAtTime(95 + Math.random() * 15, now);
  body.frequency.exponentialRampToValueAtTime(36, now + 0.14);
  bodyGain.gain.setValueAtTime(vol * 0.85, now);
  bodyGain.gain.exponentialRampToValueAtTime(0.001, now + 0.15);
  body.connect(bodyGain).connect(ctx.destination);
  body.start(now);
  body.stop(now + 0.16);

  // 2. Damped low-mid steel clunk (230Hz -> 145Hz)
  const clunk = ctx.createOscillator();
  const clunkGain = ctx.createGain();
  clunk.type = 'triangle';
  clunk.frequency.setValueAtTime(220 + Math.random() * 35, now);
  clunk.frequency.exponentialRampToValueAtTime(140, now + 0.08);
  clunkGain.gain.setValueAtTime(vol * 0.32, now);
  clunkGain.gain.exponentialRampToValueAtTime(0.001, now + 0.09);
  clunk.connect(clunkGain).connect(ctx.destination);
  clunk.start(now);
  clunk.stop(now + 0.1);

  // 3. Dull steel-plate crunch noise (low-mid bandpass 420Hz)
  const src = ctx.createBufferSource();
  src.buffer = getNoiseBuffer(ctx);
  const bp = ctx.createBiquadFilter();
  bp.type = 'bandpass';
  bp.frequency.setValueAtTime(420 + Math.random() * 120, now);
  bp.Q.setValueAtTime(1.1, now);
  const nGain = ctx.createGain();
  nGain.gain.setValueAtTime(vol * 0.7, now);
  nGain.gain.exponentialRampToValueAtTime(0.001, now + 0.1);
  src.connect(bp).connect(nGain).connect(ctx.destination);
  src.start(now);
  src.stop(now + 0.11);
}

/** Heavy mechanical saw/spinner bite & metallic scrape (no synth buzz) */
export function playSawGrind(intensity = 0.7): void {
  if (!canPlay('grind', 85)) return;
  const ctx = getCtx();
  if (!ctx) return;

  const vol = Math.max(0.08, Math.min(0.42, intensity * 0.36));
  const now = ctx.currentTime;

  // Low-mid mechanical tearing / grinding noise
  const src = ctx.createBufferSource();
  src.buffer = getNoiseBuffer(ctx);
  const bp = ctx.createBiquadFilter();
  bp.type = 'bandpass';
  bp.frequency.setValueAtTime(760 + Math.random() * 160, now);
  bp.frequency.exponentialRampToValueAtTime(340, now + 0.15);
  bp.Q.setValueAtTime(1.6, now);

  const gain = ctx.createGain();
  gain.gain.setValueAtTime(vol * 0.9, now);
  gain.gain.exponentialRampToValueAtTime(0.001, now + 0.16);
  src.connect(bp).connect(gain).connect(ctx.destination);
  src.start(now);
  src.stop(now + 0.17);

  // Subtle short spark grit (very brief, low level)
  const spark = ctx.createBufferSource();
  spark.buffer = getNoiseBuffer(ctx);
  const hp = ctx.createBiquadFilter();
  hp.type = 'bandpass';
  hp.frequency.setValueAtTime(1750, now);
  hp.Q.setValueAtTime(1.5, now);
  const sGain = ctx.createGain();
  sGain.gain.setValueAtTime(vol * 0.28, now);
  sGain.gain.exponentialRampToValueAtTime(0.001, now + 0.06);
  spark.connect(hp).connect(sGain).connect(ctx.destination);
  spark.start(now);
  spark.stop(now + 0.07);
}

/** Deep, dull, heavy sub-bass thud for full-power overhead hammer slams */
export function playHeavyHammerSlam(intensity = 0.85): void {
  if (!canPlay('hammer', 100)) return;
  const ctx = getCtx();
  if (!ctx) return;

  const vol = Math.max(0.18, Math.min(0.62, intensity * 0.55));
  const now = ctx.currentTime;

  // 1. Deep sub-bass impact thump (105Hz -> 28Hz)
  const sub = ctx.createOscillator();
  const sGain = ctx.createGain();
  sub.type = 'sine';
  sub.frequency.setValueAtTime(105, now);
  sub.frequency.exponentialRampToValueAtTime(28, now + 0.28);
  sGain.gain.setValueAtTime(vol, now);
  sGain.gain.exponentialRampToValueAtTime(0.001, now + 0.32);
  sub.connect(sGain).connect(ctx.destination);
  sub.start(now);
  sub.stop(now + 0.34);

  // 2. Dull heavy steel-plate crunch (lowpass 380Hz -> 100Hz)
  const src = ctx.createBufferSource();
  src.buffer = getNoiseBuffer(ctx);
  const lp = ctx.createBiquadFilter();
  lp.type = 'lowpass';
  lp.frequency.setValueAtTime(380, now);
  lp.frequency.exponentialRampToValueAtTime(100, now + 0.22);
  const nGain = ctx.createGain();
  nGain.gain.setValueAtTime(vol * 0.85, now);
  nGain.gain.exponentialRampToValueAtTime(0.001, now + 0.24);
  src.connect(lp).connect(nGain).connect(ctx.destination);
  src.start(now);
  src.stop(now + 0.25);
}

/** Pneumatic CO2 flipper mechanical punch + air release */
export function playPneumaticFlip(): void {
  if (!canPlay('flip', 140)) return;
  const ctx = getCtx();
  if (!ctx) return;

  const now = ctx.currentTime;

  const thump = ctx.createOscillator();
  const tGain = ctx.createGain();
  thump.type = 'sine';
  thump.frequency.setValueAtTime(130, now);
  thump.frequency.exponentialRampToValueAtTime(48, now + 0.09);
  tGain.gain.setValueAtTime(0.24, now);
  tGain.gain.exponentialRampToValueAtTime(0.001, now + 0.1);
  thump.connect(tGain).connect(ctx.destination);
  thump.start(now);
  thump.stop(now + 0.11);

  const src = ctx.createBufferSource();
  src.buffer = getNoiseBuffer(ctx);
  const bp = ctx.createBiquadFilter();
  bp.type = 'bandpass';
  bp.frequency.setValueAtTime(850, now);
  bp.Q.setValueAtTime(1.2, now);
  const gain = ctx.createGain();
  gain.gain.setValueAtTime(0.16, now);
  gain.gain.exponentialRampToValueAtTime(0.001, now + 0.14);
  src.connect(bp).connect(gain).connect(ctx.destination);
  src.start(now);
  src.stop(now + 0.15);
}

/** Dull metallic snap & clatter when a part breaks off */
export function playPartDetach(): void {
  if (!canPlay('detach', 95)) return;
  const ctx = getCtx();
  if (!ctx) return;

  const now = ctx.currentTime;

  const clunk = ctx.createOscillator();
  const cGain = ctx.createGain();
  clunk.type = 'triangle';
  clunk.frequency.setValueAtTime(160, now);
  clunk.frequency.exponentialRampToValueAtTime(55, now + 0.11);
  cGain.gain.setValueAtTime(0.22, now);
  cGain.gain.exponentialRampToValueAtTime(0.001, now + 0.12);
  clunk.connect(cGain).connect(ctx.destination);
  clunk.start(now);
  clunk.stop(now + 0.13);

  const src = ctx.createBufferSource();
  src.buffer = getNoiseBuffer(ctx);
  const bp = ctx.createBiquadFilter();
  bp.type = 'bandpass';
  bp.frequency.setValueAtTime(480, now);
  bp.frequency.exponentialRampToValueAtTime(190, now + 0.11);
  bp.Q.setValueAtTime(1.4, now);
  const nGain = ctx.createGain();
  nGain.gain.setValueAtTime(0.22, now);
  nGain.gain.exponentialRampToValueAtTime(0.001, now + 0.12);
  src.connect(bp).connect(nGain).connect(ctx.destination);
  src.start(now);
  src.stop(now + 0.13);
}
