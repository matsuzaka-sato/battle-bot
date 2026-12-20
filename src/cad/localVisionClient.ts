import { parseVisionCADJson, VisionFreeformResult } from './visionAiAnalyzer';

function resolveServerBaseUrl(): string {
  const metaEnv = (import.meta as unknown as { env?: Record<string, string | undefined> }).env;
  const envUrl = metaEnv?.VITE_VISION_API_URL?.trim();
  if (envUrl) return envUrl.replace(/\/$/, '');

  if (typeof window !== 'undefined') {
    const { hostname, port, origin } = window.location;
    // Cloud production deployment OR local single-server test on port 8000 -> same origin!
    if (
      (hostname !== 'localhost' && hostname !== '127.0.0.1') ||
      port === '8000'
    ) {
      return origin.replace(/\/$/, '');
    }
  }
  return 'http://127.0.0.1:8000';
}

export const LOCAL_VISION_SERVER_URL = resolveServerBaseUrl();

export interface LocalVisionHealth {
  reachable: boolean;
  configured: boolean;
  provider?: string;
  visionModel?: string;
  visionReady: boolean;
  envPath?: string;
}

export interface PureVisionBlueprintResponse {
  result: VisionFreeformResult;
  provider: string;
  model: string;
  elapsedSec: number;
  pass1Report: string;
}

export async function checkLocalVisionServerHealth(): Promise<LocalVisionHealth> {
  try {
    const controller = new AbortController();
    const timer = window.setTimeout(() => controller.abort(), 1800);
    const res = await fetch(`${LOCAL_VISION_SERVER_URL}/health`, {
      signal: controller.signal,
    });
    window.clearTimeout(timer);
    if (!res.ok) return { reachable: false, configured: false, visionReady: false };
    const data = (await res.json()) as {
      configured?: boolean;
      provider?: string;
      visionModel?: string;
      visionReady?: boolean;
      envPath?: string;
    };
    return {
      reachable: true,
      configured: Boolean(data.configured),
      provider: data.provider,
      visionModel: data.visionModel,
      visionReady: Boolean(data.visionReady),
      envPath: data.envPath,
    };
  } catch {
    return { reachable: false, configured: false, visionReady: false };
  }
}

async function normalizeImageToJpegBlob(imageDataUrl: string): Promise<Blob> {
  if (typeof document !== 'undefined' && typeof Image !== 'undefined') {
    try {
      const img = await new Promise<HTMLImageElement>((resolve, reject) => {
        const el = new Image();
        el.onload = () => resolve(el);
        el.onerror = reject;
        el.src = imageDataUrl;
      });
      const maxDim = 1024;
      const scale = Math.min(1, maxDim / Math.max(1, img.naturalWidth || img.width, img.naturalHeight || img.height));
      const w = Math.max(1, Math.round((img.naturalWidth || img.width) * scale));
      const h = Math.max(1, Math.round((img.naturalHeight || img.height) * scale));
      const canvas = document.createElement('canvas');
      canvas.width = w;
      canvas.height = h;
      const ctx = canvas.getContext('2d');
      if (ctx) {
        ctx.fillStyle = '#ffffff';
        ctx.fillRect(0, 0, w, h);
        ctx.drawImage(img, 0, 0, w, h);
        const jpegBlob = await new Promise<Blob | null>((resolve) =>
          canvas.toBlob((b) => resolve(b), 'image/jpeg', 0.9)
        );
        if (jpegBlob && jpegBlob.size > 0) return jpegBlob;
      }
    } catch {
      // Fallback to raw data URL fetch below
    }
  }
  const blobRes = await fetch(imageDataUrl);
  return blobRes.blob();
}

interface RawBlueprintPayload {
  ok: boolean;
  provider: string;
  model: string;
  elapsedSec: number;
  pass1Report: string;
  blueprintJson: Record<string, unknown>;
}

/**
 * Pure Large Vision AI Photo -> Parametric CAD Blueprint request.
 * Uses non-blocking async background jobs (`POST /api/blueprint-jobs` + fast polling)
 * so Render's reverse proxy NEVER hits a 502 timeout even when Gemini takes 60~100s!
 */
export async function requestPureVisionBlueprint(
  imageDataUrl: string,
  hintText = ''
): Promise<PureVisionBlueprintResponse> {
  const blob = await normalizeImageToJpegBlob(imageDataUrl);
  const form = new FormData();
  form.append('image', blob, 'robot.jpg');
  form.append('hint_text', hintText);

  // 1. Enqueue background AI blueprint job (returns < 0.2s -> 100% immune to proxy 502 timeouts!)
  const startCtrl = new AbortController();
  const startTimer = window.setTimeout(() => startCtrl.abort(), 25000);
  let startRes: Response;
  try {
    startRes = await fetch(`${LOCAL_VISION_SERVER_URL}/api/blueprint-jobs`, {
      method: 'POST',
      body: form,
      signal: startCtrl.signal,
    });
  } catch (err) {
    window.clearTimeout(startTimer);
    if (err instanceof DOMException && err.name === 'AbortError') {
      throw new Error('서버 연결 시간이 초과되었습니다. 잠시 후 다시 시도해 주세요.');
    }
    throw new Error(
      `AI 설계 서버(${LOCAL_VISION_SERVER_URL}) 연결이 불안정합니다. 잠시 후 다시 시도해 주세요.`
    );
  }
  window.clearTimeout(startTimer);

  if (!startRes.ok) {
    let detail = `서버 오류 (${startRes.status})`;
    try {
      const errJson = (await startRes.json()) as { detail?: string };
      if (errJson.detail) detail = errJson.detail;
    } catch {
      // keep default
    }
    throw new Error(detail);
  }

  const startData = (await startRes.json()) as { jobId?: string };
  const jobId = startData.jobId;
  if (!jobId) {
    throw new Error('AI 설계 작업 ID를 받지 못했습니다. 다시 시도해 주세요.');
  }

  // 2. Poll lightweight status endpoint every 1.5s until done (each request < 50ms!)
  const startedAt = Date.now();
  const MAX_WAIT_MS = 165000;
  let consecutivePollErrors = 0;
  let json: RawBlueprintPayload | null = null;

  while (Date.now() - startedAt < MAX_WAIT_MS) {
    await new Promise((r) => window.setTimeout(r, 1500));
    try {
      const pollCtrl = new AbortController();
      const pollTimer = window.setTimeout(() => pollCtrl.abort(), 12000);
      const pollRes = await fetch(`${LOCAL_VISION_SERVER_URL}/api/blueprint-jobs/${encodeURIComponent(jobId)}`, {
        signal: pollCtrl.signal,
      });
      window.clearTimeout(pollTimer);

      if (!pollRes.ok) {
        if (pollRes.status === 404) {
          throw new Error('서버가 재시작되어 진행 중이던 설계가 초기화되었습니다. 한 번 더 올려주세요!');
        }
        consecutivePollErrors++;
        if (consecutivePollErrors >= 5) {
          throw new Error(`서버 상태 확인 실패 (${pollRes.status}). 잠시 후 다시 시도해 주세요.`);
        }
        continue;
      }

      consecutivePollErrors = 0;
      const pollData = (await pollRes.json()) as {
        status: 'running' | 'done' | 'error';
        stage?: string;
        result?: RawBlueprintPayload | null;
        error?: string | null;
        statusCode?: number;
      };

      if (pollData.status === 'done' && pollData.result) {
        json = pollData.result;
        break;
      }
      if (pollData.status === 'error') {
        if (pollData.statusCode === 429) {
          throw new Error(
            'AI 요청이 잠시 몰렸습니다(무료 할당량 초과). 15~20초 정도 기다렸다가 다시 시도해 주세요!'
          );
        }
        throw new Error(pollData.error || 'AI 도면 설계 중 오류가 발생했습니다.');
      }
    } catch (err) {
      if (err instanceof Error && !err.message.includes('Failed to fetch') && err.name !== 'AbortError') {
        throw err;
      }
      consecutivePollErrors++;
      if (consecutivePollErrors >= 5) {
        throw new Error('네트워크 연결이 불안정합니다. 잠시 후 다시 시도해 주세요.');
      }
    }
  }

  if (!json) {
    throw new Error('AI 도면 설계 시간이 초과되었습니다. 잠시 후 다시 시도해 주세요.');
  }

  const parsed = parseVisionCADJson(
    JSON.stringify(json.blueprintJson),
    `${json.provider}:${json.model}`
  );
  if (!parsed || parsed.chassisBlocks.length === 0) {
    throw new Error('대형 비전 AI가 유효한 3D CAD 도면을 생성하지 못했습니다. 다시 시도해 주세요.');
  }

  return {
    result: parsed,
    provider: json.provider,
    model: json.model,
    elapsedSec: json.elapsedSec,
    pass1Report: json.pass1Report,
  };
}
