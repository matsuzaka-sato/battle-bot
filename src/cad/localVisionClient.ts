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

/**
 * Pure 2-Pass Large Vision AI Photo -> Parametric CAD Blueprint request.
 * Reads API key strictly from `.env` on the backend server (ZERO web UI key input, ZERO preset fallback!).
 */
export async function requestPureVisionBlueprint(
  imageDataUrl: string,
  hintText = ''
): Promise<PureVisionBlueprintResponse> {
  const blobRes = await fetch(imageDataUrl);
  const blob = await blobRes.blob();
  const form = new FormData();
  form.append('image', blob, 'robot.png');
  form.append('hint_text', hintText);

  const controller = new AbortController();
  const timer = window.setTimeout(() => controller.abort(), 150000);
  let res: Response;
  try {
    res = await fetch(`${LOCAL_VISION_SERVER_URL}/api/blueprint-from-photo`, {
      method: 'POST',
      body: form,
      signal: controller.signal,
    });
  } catch {
    window.clearTimeout(timer);
    throw new Error(
      `대형 비전 AI 백엔드 서버(${LOCAL_VISION_SERVER_URL})에 연결할 수 없습니다. 서버 실행 상태를 확인해 주세요.`
    );
  }
  window.clearTimeout(timer);

  if (!res.ok) {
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
