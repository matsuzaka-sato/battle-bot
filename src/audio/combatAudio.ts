// Procedural Web Audio API Combat Sound Synthesizer
// Generates realistic metal clangs, spinning saw/blade grinding, heavy hammer slams,
// pneumatic flipper bursts, and part-break clatters with zero external audio files.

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

/** Crisp steel-on-steel metallic clang */
export function playMetalClang(intensity = 0.6): void {
  if (!canPlay('clang', 55)) return;
  const ctx = getCtx();
  if (!ctx) return;

  const vol = Math.max(0.05, Math.min(0.42, intensity * 0.36));
  const now = ctx.currentTime;

  // Inharmonic steel plate partials
  const freqs = [390 + Math.random() * 60, 740 + Math.random() * 90, 1320 + Math.random() * 140];
  for (let i = 0; i < freqs.length; i++) {
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = i === 0 ? 'triangle' : 'sine';
    osc.frequency.setValueAtTime(freqs[i], now);
    osc.frequency.exponentialRampToValueAtTime(freqs[i] * 0.88, now + 0.16);

    const g = vol / (i + 1.2);
    gain.gain.setValueAtTime(g, now);
    gain.gain.exponentialRampToValueAtTime(0.001, now + 0.18 - i * 0.03);

    osc.connect(gain).connect(ctx.destination);
    osc.start(now);
    osc.stop(now + 0.2);
  }

  // Short metallic transient crunch
  const src = ctx.createBufferSource();
  src.buffer = getNoiseBuffer(ctx);
  const bp = ctx.createBiquadFilter();
  bp.type = 'bandpass';
  bp.frequency.setValueAtTime(2200, now);
  bp.Q.setValueAtTime(2.5, now);
  const nGain = ctx.createGain();
  nGain.gain.setValueAtTime(vol * 0.55, now);
  nGain.gain.exponentialRampToValueAtTime(0.001, now + 0.08);
  src.connect(bp).connect(nGain).connect(ctx.destination);
  src.start(now);
  src.stop(now + 0.09);
}

/** High-RPM saw blade / spinner metallic grinding & spark screech */
export function playSawGrind(intensity = 0.7): void {
  if (!canPlay('grind', 75)) return;
  const ctx = getCtx();
  if (!ctx) return;

  const vol = Math.max(0.06, Math.min(0.4, intensity * 0.34));
  const now = ctx.currentTime;

  // Swept high-frequency metal-grinding noise
  const src = ctx.createBufferSource();
  src.buffer = getNoiseBuffer(ctx);
  const bp = ctx.createBiquadFilter();
  bp.type = 'bandpass';
  bp.frequency.setValueAtTime(2600 + Math.random() * 600, now);
  bp.frequency.exponentialRampToValueAtTime(1400, now + 0.18);
  bp.Q.setValueAtTime(3.2, now);

  const gain = ctx.createGain();
  gain.gain.setValueAtTime(vol, now);
  gain.gain.exponentialRampToValueAtTime(0.001, now + 0.19);
  src.connect(bp).connect(gain).connect(ctx.destination);
  src.start(now);
  src.stop(now + 0.2);

  // Serrated sawtooth bite buzz
  const buzz = ctx.createOscillator();
  const bGain = ctx.createGain();
  buzz.type = 'sawtooth';
  buzz.frequency.setValueAtTime(195 + Math.random() * 45, now);
  buzz.frequency.exponentialRampToValueAtTime(110, now + 0.14);
  bGain.gain.setValueAtTime(vol * 0.32, now);
  bGain.gain.exponentialRampToValueAtTime(0.001, now + 0.15);
  buzz.connect(bGain).connect(ctx.destination);
  buzz.start(now);
  buzz.stop(now + 0.16);
}

/** Deep, heavy, dull thud for full-power overhead hammer / crusher slams */
export function playHeavyHammerSlam(intensity = 0.85): void {
  if (!canPlay('hammer', 95)) return;
  const ctx = getCtx();
  if (!ctx) return;

  const vol = Math.max(0.12, Math.min(0.55, intensity * 0.48));
  const now = ctx.currentTime;

  // Sub-bass heavy impact thump (135Hz -> 34Hz)
  const sub = ctx.createOscillator();
  const sGain = ctx.createGain();
  sub.type = 'sine';
  sub.frequency.setValueAtTime(135, now);
  sub.frequency.exponentialRampToValueAtTime(34, now + 0.24);
  sGain.gain.setValueAtTime(vol, now);
  sGain.gain.exponentialRampToValueAtTime(0.001, now + 0.28);
  sub.connect(sGain).connect(ctx.destination);
  sub.start(now);
  sub.stop(now + 0.3);

  // Dull steel-hull crunch
  const src = ctx.createBufferSource();
  src.buffer = getNoiseBuffer(ctx);
  const lp = ctx.createBiquadFilter();
  lp.type = 'lowpass';
  lp.frequency.setValueAtTime(680, now);
  lp.frequency.exponentialRampToValueAtTime(180, now + 0.2);
  const nGain = ctx.createGain();
  nGain.gain.setValueAtTime(vol * 0.65, now);
  nGain.gain.exponentialRampToValueAtTime(0.001, now + 0.22);
  src.connect(lp).connect(nGain).connect(ctx.destination);
  src.start(now);
  src.stop(now + 0.24);
}

/** Pneumatic CO2 flipper hiss burst */
export function playPneumaticFlip(): void {
  if (!canPlay('flip', 140)) return;
  const ctx = getCtx();
  if (!ctx) return;

  const now = ctx.currentTime;
  const src = ctx.createBufferSource();
  src.buffer = getNoiseBuffer(ctx);
  const hp = ctx.createBiquadFilter();
  hp.type = 'highpass';
  hp.frequency.setValueAtTime(1600, now);
  const gain = ctx.createGain();
  gain.gain.setValueAtTime(0.22, now);
  gain.gain.exponentialRampToValueAtTime(0.001, now + 0.18);
  src.connect(hp).connect(gain).connect(ctx.destination);
  src.start(now);
  src.stop(now + 0.19);
}

/** Sharp metallic snap & clatter when a part breaks off */
export function playPartDetach(): void {
  if (!canPlay('detach', 90)) return;
  const ctx = getCtx();
  if (!ctx) return;

  const now = ctx.currentTime;
  const osc = ctx.createOscillator();
  const gain = ctx.createGain();
  osc.type = 'square';
  osc.frequency.setValueAtTime(520, now);
  osc.frequency.exponentialRampToValueAtTime(140, now + 0.14);
  gain.gain.setValueAtTime(0.16, now);
  gain.gain.exponentialRampToValueAtTime(0.001, now + 0.15);
  osc.connect(gain).connect(ctx.destination);
  osc.start(now);
  osc.stop(now + 0.16);
}
