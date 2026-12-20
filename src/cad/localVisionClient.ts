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

/**
 * Pure Large Vision AI Photo -> Parametric CAD Blueprint request.
 * Reads API key strictly from `.env` on the backend server (ZERO web UI key input, ZERO preset fallback!).
 */
export async function requestPureVisionBlueprint(
  imageDataUrl: string,
  hintText = ''
): Promise<PureVisionBlueprintResponse> {
  const blob = await normalizeImageToJpegBlob(imageDataUrl);
  const form = new FormData();
  form.append('image', blob, 'robot.jpg');
  form.append('hint_text', hintText);

  const controller = new AbortController();
  const timer = window.setTimeout(() => controller.abort(), 140000);
  let res: Response;
  try {
    res = await fetch(`${LOCAL_VISION_SERVER_URL}/api/blueprint-from-photo`, {
      method: 'POST',
      body: form,
      signal: controller.signal,
    });
  } catch (err) {
    window.clearTimeout(timer);
    if (err instanceof DOMException && err.name === 'AbortError') {
      throw new Error('AI 도면 설계 시간이 초과되었습니다. 잠시 후 다시 시도해 주세요.');
    }
    throw new Error(
      `AI 설계 서버(${LOCAL_VISION_SERVER_URL}) 연결이 불안정하거나 응답이 끊어졌습니다. 잠시 후 다시 시도해 주세요.`
    );
  }
  window.clearTimeout(timer);

  if (!res.ok) {
    if (res.status === 429) {
      throw new Error(
        'AI 요청이 잠시 몰렸습니다(무료 할당량 초과). 15~20초 정도 기다렸다가 다시 시도해 주세요!'
      );
    }
    let detail = `서버 오류 (${res.status})`;
    try {
      const errJson = (await res.json()) as { detail?: string };
      if (errJson.detail) detail = errJson.detail;
    } catch {
      // keep default
    }
    throw new Error(detail);
  }

  const json = (await res.json()) as {
    ok: boolean;
    provider: string;
    model: string;
    elapsedSec: number;
    pass1Report: string;
    blueprintJson: Record<string, unknown>;
  };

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
