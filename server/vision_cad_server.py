"""
BattleBot Pure 2-Pass Large Vision AI Parametric CAD Blueprint Server
- Reads API key strictly from project `.env` (NO web UI key input box, NO preset template matching!)
- Supports Google Gemini (gemini-2.5-pro / gemini-2.5-flash), OpenAI (gpt-4o / gpt-4.1),
  and OpenRouter (google/gemini-2.5-pro, anthropic/claude-sonnet-4, openai/gpt-4o, etc.)
- Pipeline:
    Pass 1: Deep Visual Mechanical Analysis of the uploaded photo (Korean engineering report)
    Pass 2: Zero-Preset Parametric 3D CAD Blueprint JSON generation using TRUE custom CAD primitives:
            - extrude-polygon (arbitrary 2D vertex polygons extruded in 3D with CNC bevels)
            - tube-path       (arbitrary 3D spline curves for arms, rollcages, claws, hoses)
            - toothed-disc    (arbitrary circular saws, gears, flywheels with custom teeth & cutouts)
            - + 20 industrial CAD primitives & arbitrary multi-DOF kinematic joint trees (weaponJoints[])!
"""

import asyncio
import base64
import hashlib
import hmac
import io
import json
import math
import os
import random
import re
import secrets
import sqlite3
import threading
import time
import uuid
from dataclasses import dataclass, field
from pathlib import Path
from typing import Any, Dict, List, Optional, Tuple

import requests
from fastapi import Body, FastAPI, File, Form, Header, HTTPException, UploadFile, WebSocket, WebSocketDisconnect
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import FileResponse
from fastapi.staticfiles import StaticFiles
from PIL import Image
from starlette.websockets import WebSocketState

SERVER_DIR = Path(__file__).resolve().parent
PROJECT_ROOT = SERVER_DIR.parent
ENV_PATH = PROJECT_ROOT / ".env"

app = FastAPI(title="BattleBot Large Vision AI Pure CAD Blueprint Server")
app.add_middleware(
    CORSMiddleware,
    allow_origins=["*"],
    allow_methods=["*"],
    allow_headers=["*"],
)


def read_env_config() -> Tuple[Optional[str], Optional[str], Optional[str]]:
    """
    Dynamically reads `.env` (and OS environment) on every request so saving `.env`
    immediately activates the Large Vision AI without even restarting the server!
    Returns (provider, model, api_key).
    """
    env_vars: Dict[str, str] = {}
    if ENV_PATH.exists():
        for raw_line in ENV_PATH.read_text(encoding="utf-8", errors="ignore").splitlines():
            line = raw_line.strip()
            if not line or line.startswith("#") or "=" not in line:
                continue
            k, v = line.split("=", 1)
            env_vars[k.strip()] = v.strip().strip('"').strip("'")

    def get_val(name: str, default: str = "") -> str:
        return env_vars.get(name) or os.environ.get(name, "") or default

    if get_val("GEMINI_API_KEY"):
        return "gemini", get_val("GEMINI_MODEL", "gemini-3-flash-preview"), get_val("GEMINI_API_KEY")
    if get_val("OPENAI_API_KEY"):
        return "openai", get_val("OPENAI_MODEL", "gpt-4o"), get_val("OPENAI_API_KEY")
    if get_val("OPENROUTER_API_KEY"):
        return (
            "openrouter",
            get_val("OPENROUTER_MODEL", "google/gemini-2.5-pro"),
            get_val("OPENROUTER_API_KEY"),
        )
    return None, None, None


UNIFIED_CAD_BLUEPRINT_PROMPT = """You are a world-class BattleBots 3D CAD Mechanical Engineer.
Carefully inspect the uploaded robot photo from scratch. NEVER force it into a preset template!
Output ONE strict, valid JSON object (no markdown fences) that FIRST writes your thorough engineering analysis in "engineeringAnalysis" and THEN builds a COMPLETE, PHOTO-FAITHFUL 40~58 part 3D CAD Blueprint!

CRITICAL QUALITY & ENGINEERING RULES:
1. 100% PHOTO FIDELITY (LOOK EXACTLY LIKE THE PHOTO!):
   - Match the uploaded photo's EXACT silhouette, sloped armor angles, wheel count/size/placement, weapon type/shape, and exact hex colors.
   - NEVER add random decorations, neon strips, or pipes that are NOT visible in the photo!
2. 40~58 PHOTO-FAITHFUL 3D PARTS (USE "mirrorX": true SMARTLY!):
   - Using "mirrorX": true on symmetric left/right parts (with x > 0) AUTOMATICALLY creates both left and right parts from ONE JSON entry!
   - So write ~18~26 well-crafted entries in "chassisBlocks" (with ~14 using mirrorX:true -> yields 32~42 chassis parts!), plus 2~3 wheel entries (with mirrorX:true -> 4 wheels), plus 8~16 weapon parts -> **44~60 total real 3D parts** with clean, compact JSON!
   - Include authentic structures visible in the photo: sculpted main hull ("extrude-polygon"), lower skid plate, sloped front/side armor plates, beveled panel seams, recessed frame ribs, horizontal steel wheel axles, suspension mounts, weapon turret/pylon, and detailed multi-part weapon blades/arms/teeth.
3. ZERO FLOATING BLOCKS (100% SOLIDLY CONNECTED!):
   - Every chassis block MUST touch or slightly overlap (0.02~0.08m) the main hull or an adjacent connected block.
   - Every wheel MUST have a clean horizontal steel axle connecting its hub directly into the chassis side wall.
   - Every root weapon joint's "pivot" MUST sit solidly on a chassis mount/pylon, and every part in "weaponJoints[].parts[]" MUST connect continuously back to [0, 0, 0].
4. COMBAT-EFFECTIVE WEAPON REACH, ZERO SELF-OVERLAP & BALANCED CoM:
   - The weapon's striking edge/tip MUST protrude cleanly beyond the front/side chassis bumper (including any front auxiliary wedge/ramp/forks — at least +0.35m ahead of the frontmost hull/ramp edge, or +0.25m radially for 360° ring spinners) so it physically hits opponent robots!
   - OVERHEAD DOWNWARD-STRIKE HITBOX CHECK: For overhead downward-striking weapons (hammersaw, overhead hammer, hydraulic crusher — blades/rollers exempt), verify that the striking head hitbox at its downward strike angle lands STRICTLY IN FRONT OF the front wedge/auxiliary ramp (tip_z <= hull_and_ramp_min_z - 0.25) so it never hits its own front ramp!
   - ZERO SELF-INTERSECTION (CRITICAL!): For front horizontal spinners (OBSIDIAN REAPER / Tombstone style), the spinning blade's FULL 360° circle MUST clear the front chassis wall and front wheels (pivot_z + blade_radius <= hull_front_z - 0.05) — mount it on a clean overhanging top boom above the blade plane so the blade NEVER slices through its own body! (Centered 360° full-body ring spinners surrounding the hull externally like VORTEX RING are allowed.)
   - Keep heavy weapons balanced over the wheelbase so activating the weapon does NOT shift the Center of Mass (CoM) violently or tip the robot forward!
   - Keep weapon parts above the arena floor (y > -maxWheelRadius + 0.05) at rest/spin.
5. EXACT COORDINATE & PRIMITIVE RULES (RADIANS ONLY — NEVER DEGREES!):
   - Front faces -Z, Rear faces +Z, Up is +Y, Right is +X, Left is -X.
   - y = 0 is the MAIN WHEEL AXLE HEIGHT. Arena floor is at y = -maxWheelRadius.
   - REQUIRED FULL-SIZE ARENA SCALE: chassisWidth 1.60~1.88m, chassisLength 2.05~2.32m, chassisHeight 0.55~0.78m, wheels radius 0.38~0.48m, width 0.28~0.38m.
   - ALL "rotation": [rx, ry, rz] values MUST be in RADIANS (e.g. 90 deg = 1.5708, NEVER write 90!).
   - IMPORTANT PRIMITIVE AXES:
     * "extrude-polygon": "polygon2d": [[u0,v0],...] (4~10 vertices), "polygonPlane": "yz" (u=-Z forward, v=+Y up) | "xz" (u=X, v=-Z) | "xy" (u=X, v=Y), "extrudeDepth": thickness (m).
     * "tube-path": "tubePath": [[x0,y0,z0],...] (3~5 points), "tubeRadius": 0.025~0.08.
     * "toothed-disc": "discRadius": radius (m), "toothCount": 8~22, "toothDepth": 0.04~0.14, "cutoutCount": 0~5, "size": [thickness_X, diameter_Y, diameter_Z].
     * "blade": horizontal chamfered spinner bar with "size": [BAR_LENGTH_X, THICKNESS_Y, CHORD_WIDTH_Z] (e.g. [1.55, 0.08, 0.22] for a wide horizontal spinner!).
     * "cylinder" / "hex-prism": aligned along Y by default; rotate z by 1.5708 for horizontal X axles!
     * Other primitives: "chamfer-octa", "trapezoid-prism", "wedge", "truss-plate", "helical-coil", "capsule-tank", "tapered-cone", "torus-ring", "piston", "drum-tooth", "neon-strip", "vent-grille", "fin-blade", "gear-cog", "ribbed-armor", "armored-dome", "lattice-cage", "chain-belt".

KINEMATIC WEAPON JOINTS ("weaponJoints[]") & BODY-TO-WEAPON PROPORTION INFERENCE:
- BEFORE writing "weaponJoints[]", measure the photo's exact body-to-weapon visual proportions and deduce the mechanism in "weaponProportionAnalysis":
  * "weaponToBodyLengthRatio": ratio of weapon length/reach to chassisLength (e.g. 0.35 for compact drum, 0.75 for flipper/hammer, 1.05 for long spinner bar/hammersaw arm, 1.25 for 360° ring).
  * "weaponToBodyWidthRatio": ratio of weapon span/width to chassisWidth (e.g. 0.15 for narrow vertical saw, 0.50 for flipper, 0.95 for wide horizontal bar, 1.25 for 360° ring).
  * "mountLocation": "front-low" | "front-center" | "top-overhang-boom" | "top-rear-turret" | "perimeter-360" | "dual-side-pincer".
  * "actuationType": "horizontal-spin" | "vertical-spin" | "ring-spin-360" | "upward-flipper" | "downward-hammer" | "hammersaw-2dof" | "crusher-jaw" | "linear-spear".
- Match the inferred mechanism to EXACT joint kinematics:
  * Horizontal Spinner ("horizontal-spin"): motion="spin", axis=[0, 1, 0], speed=42, blade size=[chassisWidth * weaponToBodyWidthRatio, 0.08, 0.22].
  * Vertical Spinner / Drum / Saw ("vertical-spin"): motion="spin", axis=[1, 0, 0], speed=38, disc/cylinder oriented in YZ plane.
  * 360° Ring / Shell ("ring-spin-360"): motion="spin", axis=[0, 1, 0], pivot=[0, 0.04, 0], outer ring radius > chassis diagonal.
  * Flipper / Lifter ("upward-flipper"): motion="swing", axis=[1, 0, 0], limits=[0, 1.15], restAngle=0 (lip flush at floor y=-maxWheelRadius+0.05), strikeDir=1 (flips UP).
  * Overhead Hammer / Axe ("downward-hammer"): motion="swing", axis=[1, 0, 0], limits=[-0.35, 1.85], restAngle=1.15 (cocked back), strikeDir=-1 (slams FORWARD-DOWN), speed=15.
  * 2-DOF Hammersaw ("hammersaw-2dof"): Joint 1 parentId="chassis" motion="swing" arm + Joint 2 parentId=Joint1.id motion="spin" axis=[1,0,0] saw tip.
  * Crusher / Dual Pincer ("crusher-jaw"): top beak motion="swing" axis=[1,0,0] strikeDir=-1, OR left/right jaws motion="swing" axis=[0,1,0] opposite strikeDir (+1/-1).
  * Pneumatic Spear ("linear-spear"): motion="slide", axis=[0, 0, -1], limits=[0, 0.75], strikeDir=1.
- "parentId": "chassis" for root joints, OR another joint's "id" for 2-DOF chains.
- Each joint's "parts[]" coordinates are LOCAL relative to that joint's "pivot".

RETURN STRICT VALID JSON ONLY:
{
  "engineeringAnalysis": "Concise Korean+English mechanical analysis of the photo's silhouette, body-to-weapon ratios, armor panels, wheels, weapon mechanism, reach, and colors (6~10 lines).",
  "weaponProportionAnalysis": {
    "weaponToBodyLengthRatio": 0.85,
    "weaponToBodyWidthRatio": 0.45,
    "mountLocation": "top-rear-turret",
    "actuationType": "downward-hammer",
    "rationale": "사진상 차체 길이 대비 약 85% 길이의 암이 상부 터렛에 장착되어 전방으로 내려치는 해머 구조"
  },
  "robotName": "COOL UPPERCASE NAME",
  "notes": "한 줄 한국어 설계 요약",
  "primaryHex": "#rrggbb",
  "secondaryHex": "#rrggbb",
  "accentHex": "#rrggbb",
  "finish": "brushed-gunmetal" | "matte-titanium" | "metallic-paint",
  "chassisWidth": 1.68,
  "chassisHeight": 0.60,
  "chassisLength": 2.12,
  "analysisChecklist": [
    "① 차체 윤곽·비율: ...",
    "② 장갑·구조 설계: ...",
    "③ 구동부·바퀴 설계: ...",
    "④ 무기 관절·리치 설계: ...",
    "⑤ 재질·색상 포인트: ..."
  ],
  "chassisBlocks": [
    {
      "id": "main-hull-core",
      "name": "맞춤형 CNC 베벨 메인 선체",
      "primitive": "extrude-polygon",
      "structuralCategory": "steel-armor",
      "position": [0, 0, 0],
      "size": [1.1, 0.58, 2.0],
      "polygonPlane": "yz",
      "polygon2d": [[-1.0, -0.28], [1.0, -0.28], [0.95, 0.28], [0.1, 0.34], [-0.95, -0.05]],
      "extrudeDepth": 1.05,
      "hexColor": "#334155",
      "isEmissive": false,
      "mirrorX": false
    }
  ],
  "wheels": [
    { "id": "w-r", "x": 0.98, "z": 0.45, "radius": 0.46, "width": 0.30, "kind": "combat-wheel", "rimHex": "#22c55e", "mirrorX": true }
  ],
  "weaponJoints": [
    {
      "id": "j-1",
      "name": "주무기 관절",
      "parentId": "chassis",
      "motion": "swing",
      "pivot": [0, 0.42, 0.18],
      "axis": [1, 0, 0],
      "speed": 13,
      "limits": [-0.55, 1.5],
      "restAngle": 0.65,
      "strikeDir": -1,
      "parts": []
    }
  ]
}"""


def prepare_image_b64(raw_bytes: bytes) -> Tuple[str, str]:
    img = Image.open(io.BytesIO(raw_bytes)).convert("RGB")
    img.thumbnail((1024, 1024), Image.Resampling.LANCZOS)
    buf = io.BytesIO()
    img.save(buf, format="JPEG", quality=90)
    b64 = base64.b64encode(buf.getvalue()).decode("ascii")
    return "image/jpeg", b64


def call_large_vision_ai(
    provider: str,
    model: str,
    api_key: str,
    mime_type: str,
    image_b64: str,
    prompt_text: str,
    json_mode: bool = False,
    max_tokens: int = 24576,
) -> Tuple[str, str]:
    if provider == "gemini":
        # Prefer strong Gemini 3 Flash FIRST (with one 2.5s retry on transient 429/503 before falling back to 3.5/3.7/3.6 -> lite!)
        fallback_models = [
            model,
            "gemini-3-flash-preview",
            "gemini-3.5-flash",
            "gemini-3.7-flash",
            "gemini-3.6-flash",
            "gemini-3.1-flash-lite-preview",
        ]
        candidates_models: List[str] = []
        for m in fallback_models:
            if m and m not in candidates_models:
                candidates_models.append(m)

        gen_cfg: Dict[str, Any] = {
            "temperature": 0.2,
            "maxOutputTokens": max_tokens,
        }
        if json_mode:
            gen_cfg["responseMimeType"] = "application/json"

        payload = {
            "contents": [
                {
                    "role": "user",
                    "parts": [
                        {"text": prompt_text},
                        {"inline_data": {"mime_type": mime_type, "data": image_b64}},
                    ],
                }
            ],
            "generationConfig": gen_cfg,
        }

        last_err = "Gemini API 호출 실패"
        saw_rate_limit = False
        for idx, try_model in enumerate(candidates_models):
            # Retry primary model once after brief backoff on 429/503 so we don't prematurely fall back to lite!
            attempts = 2 if idx == 0 else 1
            for attempt in range(attempts):
                url = (
                    f"https://generativelanguage.googleapis.com/v1beta/models/"
                    f"{try_model}:generateContent?key={api_key}"
                )
                try:
                    res = requests.post(url, json=payload, timeout=75)
                except requests.RequestException as exc:
                    last_err = f"{try_model} 연결/타임아웃 오류: {exc}"
                    print(f"[PureCAD] {last_err}", flush=True)
                    break

                if res.status_code == 429:
                    saw_rate_limit = True
                    last_err = f"{try_model} 할당량 초과 (429)"
                    print(f"[PureCAD] {last_err} (attempt {attempt + 1}/{attempts})", flush=True)
                    if attempt + 1 < attempts:
                        time.sleep(3.0)
                        continue
                    break

                if res.status_code in (404, 500, 502, 503, 504):
                    last_err = f"{try_model} 오류 ({res.status_code}): {res.text[:160]}"
                    print(f"[PureCAD] {last_err}", flush=True)
                    if res.status_code == 503 and attempt + 1 < attempts:
                        time.sleep(2.0)
                        continue
                    break

                if not res.ok:
                    raise HTTPException(
                        status_code=502,
                        detail=f"Gemini API 오류 ({res.status_code}): {res.text[:240]}",
                    )

                data = res.json()
                parts = data.get("candidates", [{}])[0].get("content", {}).get("parts", [])
                answer_parts = [
                    p.get("text", "")
                    for p in parts
                    if isinstance(p, dict) and not p.get("thought") and isinstance(p.get("text"), str)
                ]
                text = "".join(answer_parts).strip()
                if not text:
                    text = "".join(
                        p.get("text", "") for p in parts if isinstance(p, dict)
                    ).strip()
                if text:
                    return text, try_model
                last_err = f"{try_model}가 빈 응답을 반환했습니다."
                break

        if saw_rate_limit:
            raise HTTPException(
                status_code=429,
                detail="Gemini AI 요청이 잠시 몰려 무료 할당량을 초과했습니다. 15~20초 뒤 다시 시도해 주세요!",
            )
        raise HTTPException(status_code=502, detail=last_err)

    endpoint = (
        "https://openrouter.ai/api/v1/chat/completions"
        if provider == "openrouter"
        else "https://api.openai.com/v1/chat/completions"
    )
    payload_oa: Dict[str, Any] = {
        "model": model,
        "temperature": 0.2,
        "max_tokens": max_tokens,
        "messages": [
            {
                "role": "user",
                "content": [
                    {"type": "text", "text": prompt_text},
                    {
                        "type": "image_url",
                        "image_url": {"url": f"data:{mime_type};base64,{image_b64}"},
                    },
                ],
            }
        ],
    }
    if json_mode:
        payload_oa["response_format"] = {"type": "json_object"}

    res = requests.post(
        endpoint,
        headers={
            "Content-Type": "application/json",
            "Authorization": f"Bearer {api_key}",
        },
        json=payload_oa,
        timeout=120,
    )
    if not res.ok:
        raise HTTPException(
            status_code=502,
            detail=f"{provider} API 오류 ({res.status_code}): {res.text[:240]}",
        )
    data = res.json()
    text = data.get("choices", [{}])[0].get("message", {}).get("content", "").strip()
    if not text:
        raise HTTPException(status_code=502, detail=f"{provider}가 빈 응답을 반환했습니다.")
    return text, model


def extract_json_object(raw_text: str) -> Dict[str, Any]:
    cleaned = re.sub(r"^```(?:json)?\s*", "", raw_text, flags=re.IGNORECASE)
    cleaned = re.sub(r"\s*```$", "", cleaned).strip()
    start = cleaned.find("{")
    if start < 0:
        raise ValueError(f"JSON 객체를 찾을 수 없습니다: {raw_text[:200]}")
    end = cleaned.rfind("}")
    candidate = cleaned[start : end + 1] if end > start else cleaned[start:]
    # Strip trailing commas before ] or }
    candidate = re.sub(r",\s*([}\]])", r"\1", candidate)
    try:
        return json.loads(candidate)
    except json.JSONDecodeError:
        # Attempt gentle recovery if JSON was truncated near the tail
        repaired = candidate
        in_str = False
        esc = False
        stack: List[str] = []
        for ch in repaired:
            if esc:
                esc = False
                continue
            if ch == "\\":
                esc = True
                continue
            if ch == '"':
                in_str = not in_str
                continue
            if not in_str:
                if ch == "{":
                    stack.append("}")
                elif ch == "[":
                    stack.append("]")
                elif ch in ("}", "]") and stack and stack[-1] == ch:
                    stack.pop()
        if in_str:
            repaired += '"'
        repaired = re.sub(r",\s*$", "", repaired)
        repaired += "".join(reversed(stack))
        repaired = re.sub(r",\s*([}\]])", r"\1", repaired)
        return json.loads(repaired)


@app.get("/health")
def health():
    provider, model, api_key = read_env_config()
    configured = bool(provider and api_key)
    return {
        "status": "ok",
        "configured": configured,
        "provider": provider or "unconfigured",
        "visionModel": model or "none",
        "visionReady": configured,
        "envPath": str(ENV_PATH),
    }


def _block_aabb_py(blk: Dict[str, Any]) -> Tuple[float, float, float, float, float, float]:
    pos = blk.get("position") or [0.0, 0.0, 0.0]
    size = blk.get("size") or [0.2, 0.2, 0.2]
    px, py, pz = float(pos[0]), float(pos[1]), float(pos[2])
    sx, sy, sz = max(0.02, float(size[0])), max(0.02, float(size[1])), max(0.02, float(size[2]))
    prim = str(blk.get("primitive") or "chamfer-octa")

    if prim == "extrude-polygon" and isinstance(blk.get("polygon2d"), list) and len(blk["polygon2d"]) >= 3:
        plane = str(blk.get("polygonPlane") or "yz")
        depth = float(blk.get("extrudeDepth") or (sy if plane == "xz" else sz if plane == "xy" else sx))
        us = [float(pt[0]) for pt in blk["polygon2d"] if isinstance(pt, list) and len(pt) >= 2]
        vs = [float(pt[1]) for pt in blk["polygon2d"] if isinstance(pt, list) and len(pt) >= 2]
        if us and vs:
            min_u, max_u, min_v, max_v = min(us), max(us), min(vs), max(vs)
            if plane == "yz":
                return (px - depth * 0.5, px + depth * 0.5, py + min_v, py + max_v, pz - max_u, pz - min_u)
            if plane == "xz":
                return (px + min_u, px + max_u, py - depth * 0.5, py + depth * 0.5, pz - max_v, pz - min_v)
            return (px + min_u, px + max_u, py + min_v, py + max_v, pz - depth * 0.5, pz + depth * 0.5)

    if prim == "tube-path" and isinstance(blk.get("tubePath"), list) and len(blk["tubePath"]) >= 2:
        r = float(blk.get("tubeRadius") or 0.045)
        pts = [pt for pt in blk["tubePath"] if isinstance(pt, list) and len(pt) >= 3]
        if pts:
            xs = [px + float(pt[0]) for pt in pts]
            ys = [py + float(pt[1]) for pt in pts]
            zs = [pz + float(pt[2]) for pt in pts]
            return (min(xs) - r, max(xs) + r, min(ys) - r, max(ys) + r, min(zs) - r, max(zs) + r)

    if prim == "toothed-disc":
        r = float(blk.get("discRadius") or max(sy, sz) * 0.5)
        t = max(0.04, min(0.24, sx))
        return (px - t * 0.5, px + t * 0.5, py - r, py + r, pz - r, pz + r)

    # Conservative bound for potentially rotated primitives
    rot = blk.get("rotation")
    if isinstance(rot, list) and len(rot) >= 3 and any(abs(float(a)) > 0.05 for a in rot[:3]):
        rad = math.sqrt(sx * sx + sy * sy + sz * sz) * 0.5
        return (px - rad, px + rad, py - rad, py + rad, pz - rad, pz + rad)

    return (px - sx * 0.5, px + sx * 0.5, py - sy * 0.5, py + sy * 0.5, pz - sz * 0.5, pz + sz * 0.5)


def _aabb_gap_py(
    a: Tuple[float, float, float, float, float, float],
    b: Tuple[float, float, float, float, float, float],
) -> float:
    dx = max(0.0, a[0] - b[1], b[0] - a[1])
    dy = max(0.0, a[2] - b[3], b[2] - a[3])
    dz = max(0.0, a[4] - b[5], b[4] - a[5])
    return math.sqrt(dx * dx + dy * dy + dz * dz)


def _expand_mirrored_blocks_py(raw_list: Any) -> List[Dict[str, Any]]:
    out: List[Dict[str, Any]] = []
    if not isinstance(raw_list, list):
        return out
    for idx, item in enumerate(raw_list[:80]):
        if not isinstance(item, dict):
            continue
        out.append(item)
        pos = item.get("position") or [0.0, 0.0, 0.0]
        if item.get("mirrorX") and isinstance(pos, list) and len(pos) >= 3 and abs(float(pos[0])) > 0.03:
            mir = dict(item)
            mir["id"] = f"{item.get('id', f'blk-{idx}')}-mirror"
            mir["position"] = [-float(pos[0]), float(pos[1]), float(pos[2])]
            out.append(mir)
    return out


def audit_blueprint_json_python(bp: Dict[str, Any]) -> Dict[str, Any]:
    """Read-only 3D engineering audit used to guide Pass 3 Vision AI Self-Refinement."""
    chassis = _expand_mirrored_blocks_py(bp.get("chassisBlocks"))
    raw_wheels = bp.get("wheels") if isinstance(bp.get("wheels"), list) else []
    wheels: List[Dict[str, Any]] = []
    for w in raw_wheels[:8]:
        if not isinstance(w, dict):
            continue
        wheels.append(w)
        if w.get("mirrorX") and abs(float(w.get("x") or 0.0)) > 0.05:
            mw = dict(w)
            mw["id"] = f"{w.get('id', 'w')}-mirror"
            mw["x"] = -float(w.get("x") or 0.0)
            wheels.append(mw)

    joints = bp.get("weaponJoints") if isinstance(bp.get("weaponJoints"), list) else []
    weapon_parts_count = 0
    for j in joints:
        if isinstance(j, dict):
            weapon_parts_count += len(_expand_mirrored_blocks_py(j.get("parts")))

    total_parts = len(chassis) + len(wheels) + weapon_parts_count
    issues: List[str] = []

    if total_parts < 40:
        issues.append(
            f"PART COUNT TOO LOW: Currently {total_parts} expanded parts (chassis={len(chassis)}, wheels={len(wheels)}, weapon={weapon_parts_count}). "
            f"Add photo-faithful mechanical sub-parts (beveled armor panels, structural ribs, axle housings, wheel guards, weapon blade teeth/reinforcements visible in the photo — using mirrorX:true for symmetric pairs) to reach 42~60 total parts!"
        )

    c_boxes = [_block_aabb_py(b) for b in chassis]
    floating_chassis_ids: List[str] = []
    if len(c_boxes) > 1:
        # Pick largest central block as anchor seed
        best_seed = 0
        best_vol = -1.0
        for i, bb in enumerate(c_boxes):
            vol = max(0.0, bb[1] - bb[0]) * max(0.0, bb[3] - bb[2]) * max(0.0, bb[5] - bb[4])
            if vol > best_vol:
                best_vol = vol
                best_seed = i
        visited = {best_seed}
        queue = [best_seed]
        while queue:
            cur = queue.pop(0)
            for j_idx in range(len(c_boxes)):
                if j_idx not in visited and _aabb_gap_py(c_boxes[cur], c_boxes[j_idx]) <= 0.08:
                    visited.add(j_idx)
                    queue.append(j_idx)
        for idx, b in enumerate(chassis):
            if idx not in visited:
                bid = str(b.get("id") or f"blk-{idx}")
                if not bid.endswith("-mirror"):
                    # Find nearest connected block
                    best_c = min(visited, key=lambda c: _aabb_gap_py(c_boxes[idx], c_boxes[c]))
                    gap = _aabb_gap_py(c_boxes[idx], c_boxes[best_c])
                    floating_chassis_ids.append(f"{bid} (gap {gap:.2f}m from {chassis[best_c].get('id', 'hull')})")

    if floating_chassis_ids:
        issues.append(
            f"FLOATING CHASSIS BLOCKS DETECTED ({len(floating_chassis_ids)}): {', '.join(floating_chassis_ids[:8])}. "
            f"Adjust their positions or add clean photo-matched structural mounts so every block physically contacts the hull (gap = 0m)!"
        )

    # Check wheel-to-chassis connection & weapon reach
    if c_boxes:
        hull_min_x = min(bb[0] for bb in c_boxes)
        hull_max_x = max(bb[1] for bb in c_boxes)
        hull_min_z = min(bb[4] for bb in c_boxes)
        hull_max_z = max(bb[5] for bb in c_boxes)
        max_wr = max((float(w.get("radius") or 0.4) for w in wheels), default=0.4)

        floating_wheels: List[str] = []
        for w in wheels:
            wx = float(w.get("x") or 0.0)
            wz = float(w.get("z") or 0.0)
            wr = float(w.get("radius") or 0.4)
            ww = float(w.get("width") or 0.3)
            wy = -(max_wr - wr)
            w_box = (wx - ww * 0.5, wx + ww * 0.5, wy - wr, wy + wr, wz - wr, wz + wr)
            min_gap = min(_aabb_gap_py(w_box, cb) for cb in c_boxes)
            if min_gap > 0.09:
                wid = str(w.get("id") or "wheel")
                if not wid.endswith("-mirror"):
                    floating_wheels.append(f"{wid} (gap {min_gap:.2f}m)")
        if floating_wheels:
            issues.append(
                f"DETACHED WHEELS ({len(floating_wheels)}): {', '.join(floating_wheels)}. "
                f"Add clean horizontal steel axle shafts connecting each wheel hub into the chassis side wall!"
            )

        # Check root weapon joint pivot attachment & weapon combat reach
        weapon_front_z = 999.0
        weapon_max_r = 0.0
        floating_pivots: List[str] = []
        for j in joints:
            if not isinstance(j, dict):
                continue
            parent_id = str(j.get("parentId") or "chassis")
            piv = j.get("pivot") or [0.0, 0.0, 0.0]
            px, py, pz = float(piv[0]), float(piv[1]), float(piv[2])
            if parent_id == "chassis":
                p_box = (px - 0.1, px + 0.1, py - 0.1, py + 0.1, pz - 0.1, pz + 0.1)
                p_gap = min(_aabb_gap_py(p_box, cb) for cb in c_boxes)
                if p_gap > 0.10:
                    floating_pivots.append(f"{j.get('id', 'joint')} pivot at {piv} (gap {p_gap:.2f}m)")
                # Estimate max reach across root + child parts
                motion = str(j.get("motion") or "swing")
                all_rel_pts: List[Tuple[float, float, float]] = []
                for p in _expand_mirrored_blocks_py(j.get("parts")):
                    pb = _block_aabb_py(p)
                    for x_v in (pb[0], pb[1]):
                        for y_v in (pb[2], pb[3]):
                            for z_v in (pb[4], pb[5]):
                                all_rel_pts.append((x_v, y_v, z_v))
                for child in joints:
                    if isinstance(child, dict) and str(child.get("parentId") or "") == str(j.get("id") or ""):
                        cpiv = child.get("pivot") or [0.0, 0.0, 0.0]
                        cpx, cpy, cpz = float(cpiv[0]), float(cpiv[1]), float(cpiv[2])
                        for p in _expand_mirrored_blocks_py(child.get("parts")):
                            pb = _block_aabb_py(p)
                            for x_v in (pb[0], pb[1]):
                                for y_v in (pb[2], pb[3]):
                                    for z_v in (pb[4], pb[5]):
                                        all_rel_pts.append((cpx + x_v, cpy + y_v, cpz + z_v))
                for rx, ry, rz in all_rel_pts:
                    if motion == "spin":
                        rad = math.sqrt(rx * rx + ry * ry + rz * rz)
                        weapon_front_z = min(weapon_front_z, pz - rad)
                        weapon_max_r = max(weapon_max_r, math.hypot(px, pz) + rad)
                    elif motion == "swing":
                        rad = math.sqrt(ry * ry + rz * rz)
                        weapon_front_z = min(weapon_front_z, pz - rad)
                        weapon_max_r = max(weapon_max_r, math.hypot(px + rx, pz - rad))
                    else:
                        weapon_front_z = min(weapon_front_z, pz + rz)
                        weapon_max_r = max(weapon_max_r, math.hypot(px + rx, pz + rz))

        if floating_pivots:
            issues.append(
                f"FLOATING WEAPON PIVOT: {', '.join(floating_pivots)}. "
                f"Attach a clean steel mounting turret/boom from the chassis directly to the pivot!"
            )

        hull_r = math.hypot(max(abs(hull_min_x), abs(hull_max_x)), max(abs(hull_min_z), abs(hull_max_z)))
        fwd_protrusion = (hull_min_z - weapon_front_z) if weapon_front_z < 900.0 else 0.0
        rad_protrusion = weapon_max_r - hull_r
        if joints and fwd_protrusion < 0.30 and rad_protrusion < 0.20:
            issues.append(
                f"WEAPON REACH TOO SHORT: Weapon only extends {fwd_protrusion:+.2f}m past the front chassis bumper (hull front z={hull_min_z:.2f}m). "
                f"Extend the weapon arm/blade/drum forward (or ring radius outward) so it protrudes at least +0.35m beyond the hull and can physically strike enemy robots!"
            )

        # Check front horizontal spinner self-overlap with chassis/front wheels (exempt centered 360° ring spinners!)
        for j in joints:
            if not isinstance(j, dict):
                continue
            if str(j.get("parentId") or "chassis") != "chassis":
                continue
            motion = str(j.get("motion") or "swing")
            axis = j.get("axis") or [1, 0, 0]
            piv = j.get("pivot") or [0.0, 0.0, 0.0]
            is_y_spin = motion == "spin" and abs(float(axis[1])) >= 0.7
            is_centered_ring = is_y_spin and abs(float(piv[0])) < 0.25 and abs(float(piv[2])) < 0.32
            if is_y_spin and not is_centered_ring:
                blade_r = 0.0
                for p in _expand_mirrored_blocks_py(j.get("parts")):
                    pb = _block_aabb_py(p)
                    r = math.hypot(max(abs(pb[0]), abs(pb[1])), max(abs(pb[4]), abs(pb[5])))
                    blade_r = max(blade_r, r)
                rear_sweep_z = float(piv[2]) + blade_r
                if rear_sweep_z > hull_min_z - 0.03:
                    issues.append(
                        f"WEAPON OVERLAPS CHASSIS: Front horizontal spinner '{j.get('id', 'spinner')}' (radius {blade_r:.2f}m at z={float(piv[2]):.2f}m) sweeps back to z={rear_sweep_z:.2f}m and clips through the front hull (hull front z={hull_min_z:.2f}m)! "
                        f"Move pivot further forward (or slightly shorten blade radius) and mount it under an overhanging top boom so pivot_z + blade_radius <= hull_front_z - 0.05 with ZERO chassis overlap!"
                    )

    return {
        "ok": len(issues) == 0,
        "total_parts": total_parts,
        "issues": issues,
        "summary": f"parts={total_parts}, issues={len(issues)}",
    }


PASS3_REFINEMENT_PROMPT = """You are a senior BattleBots 3D CAD Inspector reviewing your own Pass 2 3D CAD Blueprint JSON against the uploaded photo.

STRICT QUALITY RULES:
1. KEEP 100% FIDELITY TO THE UPLOADED PHOTO! Preserve the exact overall silhouette, armor style, weapon design, wheel placement, and exact photo colors.
2. NEVER add fake unrelated clutter (do NOT add random neon strips, giant pipes, fake exhausts, or random floating cubes that do not match the photo!).
3. Fix ONLY the specific engineering issues listed below:
   - Connect every listed floating chassis block, detached wheel (clean horizontal steel axle), or floating weapon pivot cleanly into the hull.
   - Ensure the weapon protrudes realistically past the front/side chassis bumper so it can physically strike enemy robots in combat.
   - If part count is below 40, refine the robot with PHOTO-FAITHFUL mechanical sub-parts (layered beveled armor seams, mounting brackets, wheel hub bolts, weapon reinforcement ribs/teeth, panel details actually matching the robot's style in the photo, using "mirrorX": true for symmetry) until total expanded parts >= 42!

RETURN THE COMPLETE, IMPROVED STRICT JSON OBJECT ONLY (same exact schema as Pass 2, no markdown fences)."""


# =============================================================================
# NON-BLOCKING ASYNC BLUEPRINT JOB QUEUE (100% Immune to Render Proxy 502 Timeouts!)
# =============================================================================
BLUEPRINT_JOBS: Dict[str, Dict[str, Any]] = {}
BLUEPRINT_JOBS_LOCK = threading.Lock()


def _prune_old_blueprint_jobs() -> None:
    now = time.time()
    with BLUEPRINT_JOBS_LOCK:
        stale = [jid for jid, info in BLUEPRINT_JOBS.items() if now - info.get("createdAt", now) > 600]
        for jid in stale:
            BLUEPRINT_JOBS.pop(jid, None)


def _run_blueprint_pipeline(
    raw_bytes: bytes,
    hint_text: str,
    provider: str,
    model: str,
    api_key: str,
    job_id: Optional[str] = None,
) -> Dict[str, Any]:
    def set_stage(stage_text: str) -> None:
        if job_id:
            with BLUEPRINT_JOBS_LOCK:
                if job_id in BLUEPRINT_JOBS:
                    BLUEPRINT_JOBS[job_id]["stage"] = stage_text

    t0 = time.time()
    set_stage("사진을 정밀 분석용 포맷으로 준비 중...")
    try:
        mime_type, image_b64 = prepare_image_b64(raw_bytes)
    except Exception as exc:
        raise HTTPException(status_code=400, detail=f"이미지 디코딩 실패: {exc}")

    user_note = f"\n\nUser instruction / note: {hint_text.strip()}" if hint_text.strip() else ""

    # PASS 1 (UNIFIED CoT + 40+ PART CAD BLUEPRINT IN ONE FAST CALL -> 2x faster & HALF API quota!)
    set_stage("AI가 사진을 분석하고 40+ 파츠 3D CAD 설계도를 작성하는 중...")
    print(f"[PureCAD] Unified Pass ({provider}:{model}) inspecting photo & building 40+ part CAD...", flush=True)
    raw_blueprint, used_model = call_large_vision_ai(
        provider=provider,
        model=model,
        api_key=api_key,
        mime_type=mime_type,
        image_b64=image_b64,
        prompt_text=UNIFIED_CAD_BLUEPRINT_PROMPT + user_note,
        json_mode=True,
        max_tokens=24576,
    )

    try:
        blueprint_json = extract_json_object(raw_blueprint)
    except Exception as exc:
        raise HTTPException(status_code=502, detail=f"대형 AI 도면 JSON 파싱 실패: {exc}")

    pass1_report = str(blueprint_json.get("engineeringAnalysis") or "").strip()
    if not pass1_report:
        cl = blueprint_json.get("analysisChecklist")
        pass1_report = "\n".join(str(x) for x in cl) if isinstance(cl, list) else str(blueprint_json.get("notes") or "")

    # CONDITIONAL PASS 2 (AI Self-Audit & Photo-Faithful Repair):
    audit_p1 = audit_blueprint_json_python(blueprint_json)
    t_after_p1 = time.time() - t0
    print(f"[PureCAD] Pass 1 done in {t_after_p1:.2f}s ({used_model}) | audit: {audit_p1['summary']}", flush=True)

    if not audit_p1["ok"] and t_after_p1 < 42.0:
        try:
            set_stage("AI가 허공 부유 파츠·무기 리치·파츠 수를 최종 검수하는 중...")
            print(f"[PureCAD] Running AI Self-Refinement ({len(audit_p1['issues'])} issues)...", flush=True)
            issues_text = "\n".join(f"- {iss}" for iss in audit_p1["issues"])
            refine_prompt = (
                f"{PASS3_REFINEMENT_PROMPT}\n\n"
                f"=== AUTOMATED 3D ENGINEERING AUDIT FINDINGS ===\n{issues_text}\n\n"
                f"=== BLUEPRINT JSON TO REFINE ===\n{json.dumps(blueprint_json, ensure_ascii=False)}\n"
                f"{user_note}\n"
                f"Output the refined, photo-faithful strict JSON Blueprint:"
            )
            refine_raw, used_model_2 = call_large_vision_ai(
                provider=provider,
                model=used_model,
                api_key=api_key,
                mime_type=mime_type,
                image_b64=image_b64,
                prompt_text=refine_prompt,
                json_mode=True,
                max_tokens=24576,
            )
            refined_json = extract_json_object(refine_raw)
            if isinstance(refined_json.get("chassisBlocks"), list) and len(refined_json["chassisBlocks"]) > 0:
                audit_p2 = audit_blueprint_json_python(refined_json)
                print(f"[PureCAD] Refinement audit ({used_model_2}): {audit_p2['summary']}", flush=True)
                if len(audit_p2["issues"]) <= len(audit_p1["issues"]) or audit_p2["total_parts"] > audit_p1["total_parts"]:
                    blueprint_json = refined_json
                    used_model = used_model_2
        except Exception as exc:
            print(f"[PureCAD] Refinement skipped (keeping Pass 1): {exc}", flush=True)

    elapsed = round(time.time() - t0, 2)
    print(
        f"[PureCAD] Pipeline done! Total {elapsed}s ({used_model}) | "
        f"chassisBlocks={len(blueprint_json.get('chassisBlocks', []))}, "
        f"wheels={len(blueprint_json.get('wheels', []))}, "
        f"weaponJoints={len(blueprint_json.get('weaponJoints', []))}",
        flush=True,
    )

    return {
        "ok": True,
        "provider": provider,
        "model": used_model,
        "elapsedSec": elapsed,
        "pass1Report": pass1_report,
        "blueprintJson": blueprint_json,
    }


@app.post("/api/blueprint-jobs")
async def create_blueprint_job(
    image: UploadFile = File(...),
    hint_text: str = Form(default=""),
):
    """Starts non-blocking background AI CAD generation and returns jobId immediately (<100ms) -> ZERO Render 502 timeouts!"""
    provider, model, api_key = read_env_config()
    if not provider or not model or not api_key:
        raise HTTPException(
            status_code=503,
            detail=(
                f"대형 비전 AI API 키가 설정되지 않았습니다. "
                f"프로젝트 폴더의 `.env` 파일({ENV_PATH})에 GEMINI_API_KEY (또는 OPENAI_API_KEY / OPENROUTER_API_KEY)를 입력 후 저장해 주세요."
            ),
        )

    _prune_old_blueprint_jobs()
    raw_bytes = await image.read()
    job_id = uuid.uuid4().hex[:12]

    with BLUEPRINT_JOBS_LOCK:
        BLUEPRINT_JOBS[job_id] = {
            "jobId": job_id,
            "status": "running",
            "stage": "사진을 AI 설계 서버에 전달했습니다...",
            "createdAt": time.time(),
            "result": None,
            "error": None,
            "statusCode": 200,
        }

    def worker() -> None:
        try:
            res = _run_blueprint_pipeline(raw_bytes, hint_text, provider, model, api_key, job_id=job_id)
            with BLUEPRINT_JOBS_LOCK:
                if job_id in BLUEPRINT_JOBS:
                    BLUEPRINT_JOBS[job_id]["status"] = "done"
                    BLUEPRINT_JOBS[job_id]["stage"] = "3D CAD 설계 완료!"
                    BLUEPRINT_JOBS[job_id]["result"] = res
        except HTTPException as exc:
            with BLUEPRINT_JOBS_LOCK:
                if job_id in BLUEPRINT_JOBS:
                    BLUEPRINT_JOBS[job_id]["status"] = "error"
                    BLUEPRINT_JOBS[job_id]["statusCode"] = exc.status_code
                    BLUEPRINT_JOBS[job_id]["error"] = str(exc.detail)
        except Exception as exc:
            with BLUEPRINT_JOBS_LOCK:
                if job_id in BLUEPRINT_JOBS:
                    BLUEPRINT_JOBS[job_id]["status"] = "error"
                    BLUEPRINT_JOBS[job_id]["statusCode"] = 500
                    BLUEPRINT_JOBS[job_id]["error"] = f"AI 도면 생성 중 오류: {exc}"

    threading.Thread(target=worker, daemon=True).start()
    return {
        "ok": True,
        "jobId": job_id,
        "status": "running",
        "stage": "사진을 AI 설계 서버에 전달했습니다...",
    }


@app.get("/api/blueprint-jobs/{job_id}")
def get_blueprint_job(job_id: str):
    with BLUEPRINT_JOBS_LOCK:
        job = BLUEPRINT_JOBS.get(job_id)
        if not job:
            raise HTTPException(status_code=404, detail="설계 작업을 찾을 수 없습니다. 다시 시도해 주세요.")
        return {
            "jobId": job["jobId"],
            "status": job["status"],
            "stage": job["stage"],
            "result": job["result"],
            "error": job["error"],
            "statusCode": job["statusCode"],
        }


@app.post("/api/blueprint-from-photo")
async def blueprint_from_photo(
    image: UploadFile = File(...),
    hint_text: str = Form(default=""),
):
    provider, model, api_key = read_env_config()
    if not provider or not model or not api_key:
        raise HTTPException(
            status_code=503,
            detail=(
                f"대형 비전 AI API 키가 설정되지 않았습니다. "
                f"프로젝트 폴더의 `.env` 파일({ENV_PATH})에 GEMINI_API_KEY (또는 OPENAI_API_KEY / OPENROUTER_API_KEY)를 입력 후 저장해 주세요."
            ),
        )

    raw_bytes = await image.read()
    # Run in worker thread so Uvicorn event loop (/health & WebSockets) NEVER blocks!
    return await asyncio.to_thread(_run_blueprint_pipeline, raw_bytes, hint_text, provider, model, api_key)


# =============================================================================
# REAL-TIME 1v1 PvP MULTIPLAYER WEBSOCKET ROOM RELAY (Host-Authoritative 60Hz)
# =============================================================================
ROOM_CODE_ALPHABET = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789"


@dataclass
class PlayerSlot:
    ws: WebSocket
    role: str  # "host" | "guest"
    player_id: str = field(default_factory=lambda: uuid.uuid4().hex[:12])
    name: str = "PLAYER"
    ready: bool = False
    blueprint: Optional[Dict[str, Any]] = None
    last_seen: float = field(default_factory=time.time)

    def is_alive(self, now: float) -> bool:
        if self.ws.client_state != WebSocketState.CONNECTED:
            return False
        return (now - self.last_seen) < 25.0


@dataclass
class BattleRoom:
    code: str
    created_at: float = field(default_factory=time.time)
    had_players: bool = False
    phase: str = "lobby"  # "lobby" | "playing"
    match_id: int = 0
    host: Optional[PlayerSlot] = None
    guest: Optional[PlayerSlot] = None
    chat_history: List[Dict[str, Any]] = field(default_factory=list)
    rematch_votes: set = field(default_factory=set)
    lobby_votes: set = field(default_factory=set)
    recorded_match_ids: set = field(default_factory=set)

    def public_summary(self) -> Dict[str, Any]:
        return {
            "roomCode": self.code,
            "phase": self.phase,
            "matchId": self.match_id,
            "hostName": self.host.name if self.host else "",
            "hostRobotName": (
                (self.host.blueprint or {}).get("name", "로봇 준비 중")
                if self.host
                else ""
            ),
            "guestName": self.guest.name if self.guest else None,
            "guestRobotName": (
                (self.guest.blueprint or {}).get("name", "로봇 준비 중")
                if self.guest
                else None
            ),
            "hasGuest": self.guest is not None,
            "createdAt": self.created_at,
        }

    def full_state_payload(self) -> Dict[str, Any]:
        def serialize_slot(slot: Optional[PlayerSlot]) -> Optional[Dict[str, Any]]:
            if not slot:
                return None
            return {
                "playerId": slot.player_id,
                "role": slot.role,
                "name": slot.name,
                "ready": slot.ready,
                "blueprint": slot.blueprint,
            }

        return {
            "type": "room_state",
            "roomCode": self.code,
            "phase": self.phase,
            "matchId": self.match_id,
            "host": serialize_slot(self.host),
            "guest": serialize_slot(self.guest),
            "chatHistory": self.chat_history[-40:],
            "rematchVotes": sorted(self.rematch_votes),
            "lobbyVotes": sorted(self.lobby_votes),
        }


BATTLE_ROOMS: Dict[str, BattleRoom] = {}


def generate_room_code() -> str:
    for _ in range(40):
        code = "".join(random.choice(ROOM_CODE_ALPHABET) for _ in range(6))
        if code not in BATTLE_ROOMS:
            return code
    return f"B{int(time.time()) % 100000:05d}"


async def safe_ws_send(ws: WebSocket, payload: Dict[str, Any]) -> bool:
    if ws.client_state != WebSocketState.CONNECTED:
        return False
    try:
        await ws.send_json(payload)
        return True
    except Exception:
        return False


async def safe_ws_send_text(ws: WebSocket, raw_text: str) -> bool:
    if ws.client_state != WebSocketState.CONNECTED:
        return False
    try:
        await ws.send_text(raw_text)
        return True
    except Exception:
        return False


def make_chat_entry(
    sender_name: str,
    sender_role: str,
    text: str,
    is_system: bool = False,
) -> Dict[str, Any]:
    return {
        "id": uuid.uuid4().hex[:10],
        "senderName": sender_name,
        "senderRole": sender_role,
        "text": text[:200],
        "ts": int(time.time() * 1000),
        "isSystem": is_system,
    }


async def broadcast_chat(
    room: BattleRoom,
    sender_name: str,
    sender_role: str,
    text: str,
    is_system: bool = False,
) -> None:
    entry = make_chat_entry(sender_name, sender_role, text, is_system=is_system)
    room.chat_history.append(entry)
    if len(room.chat_history) > 60:
        room.chat_history = room.chat_history[-60:]
    payload = {"type": "chat_message", "message": entry}
    if room.host:
        await safe_ws_send(room.host.ws, payload)
    if room.guest:
        await safe_ws_send(room.guest.ws, payload)


async def ensure_room_integrity(room: BattleRoom) -> bool:
    """
    Prunes disconnected/half-open sockets, promotes guest -> host if host is gone,
    and auto-deletes empty rooms from BATTLE_ROOMS.
    Returns True if the room still exists, False if deleted.
    """
    now = time.time()
    host_died = room.host is not None and not room.host.is_alive(now)
    guest_died = room.guest is not None and not room.guest.is_alive(now)

    if host_died:
        room.host = None
        room.phase = "lobby"
        room.rematch_votes.clear()
        room.lobby_votes.clear()
    if guest_died:
        room.guest = None
        room.phase = "lobby"
        room.rematch_votes.clear()
        room.lobby_votes.clear()

    # Auto-promote remaining guest to host whenever host slot is empty!
    if room.host is None and room.guest is not None:
        promoted = room.guest
        promoted.role = "host"
        promoted.ready = False
        room.host = promoted
        room.guest = None
        room.phase = "lobby"
        room.rematch_votes.clear()
        room.lobby_votes.clear()
        await safe_ws_send(
            promoted.ws,
            {
                "type": "assigned",
                "role": "host",
                "playerId": promoted.player_id,
                "roomCode": room.code,
                "notice": "기존 방장이 나가서 방장 권한이 자동으로 이전되었습니다.",
            },
        )
        await broadcast_chat(
            room,
            "시스템",
            "system",
            f"기존 방장이 나가서 {promoted.name}님에게 방장 권한이 양도되었습니다.",
            is_system=True,
        )

    # Auto-delete empty rooms immediately once players have left (or unclaimed after 15s)
    if room.host is None and room.guest is None:
        if room.had_players or (now - room.created_at) > 15.0:
            BATTLE_ROOMS.pop(room.code, None)
            return False
    return True


async def prune_all_rooms() -> None:
    for code in list(BATTLE_ROOMS.keys()):
        rm = BATTLE_ROOMS.get(code)
        if rm is not None:
            await ensure_room_integrity(rm)


async def broadcast_room_state(room: BattleRoom) -> None:
    if not await ensure_room_integrity(room):
        return
    payload = room.full_state_payload()
    host_ok = True
    guest_ok = True
    if room.host:
        host_ok = await safe_ws_send(room.host.ws, payload)
    if room.guest:
        guest_ok = await safe_ws_send(room.guest.ws, payload)
    if not host_ok or not guest_ok:
        if not host_ok and room.host:
            room.host = None
            room.phase = "lobby"
        if not guest_ok and room.guest:
            room.guest = None
            room.phase = "lobby"
        if await ensure_room_integrity(room):
            refreshed = room.full_state_payload()
            if room.host:
                await safe_ws_send(room.host.ws, refreshed)
            if room.guest:
                await safe_ws_send(room.guest.ws, refreshed)


@app.post("/api/rooms")
async def create_battle_room():
    await prune_all_rooms()
    code = generate_room_code()
    BATTLE_ROOMS[code] = BattleRoom(code=code)
    return {"ok": True, "roomCode": code}


@app.get("/api/rooms")
async def list_battle_rooms():
    await prune_all_rooms()
    rooms_list = [
        rm.public_summary()
        for rm in sorted(BATTLE_ROOMS.values(), key=lambda r: r.created_at, reverse=True)
        if rm.host is not None
    ]
    return {"rooms": rooms_list}


@app.websocket("/ws/room/{room_code}")
async def ws_battle_room(websocket: WebSocket, room_code: str):
    code = room_code.strip().upper()
    await websocket.accept()

    if not code or len(code) > 12:
        await safe_ws_send(websocket, {"type": "error", "message": "잘못된 방 코드입니다."})
        await websocket.close()
        return

    room = BATTLE_ROOMS.get(code)
    if room is not None:
        still_alive = await ensure_room_integrity(room)
        if not still_alive:
            room = None

    if room is None:
        # Allow creating room on-the-fly if user connects directly with a valid code
        room = BattleRoom(code=code)
        BATTLE_ROOMS[code] = room

    if room.host is None:
        slot = PlayerSlot(ws=websocket, role="host", ready=False)
        room.host = slot
        room.had_players = True
    elif room.guest is None:
        slot = PlayerSlot(ws=websocket, role="guest", ready=False)
        room.guest = slot
        room.had_players = True
    else:
        await safe_ws_send(
            websocket,
            {"type": "error", "message": f"방 [{code}]은 이미 정원(2명)이 가득 찼습니다."},
        )
        await websocket.close()
        return

    await safe_ws_send(
        websocket,
        {
            "type": "assigned",
            "role": slot.role,
            "playerId": slot.player_id,
            "roomCode": code,
        },
    )
    await broadcast_room_state(room)

    try:
        while True:
            raw_text = await websocket.receive_text()
            slot.last_seen = time.time()

            # Zero-parse hot-path relay for real-time 1v1 PvP frames (no JSON decode/re-encode overhead!)
            if raw_text.startswith('{"type":"guest_input"'):
                if room.guest is slot and room.host is not None:
                    await safe_ws_send_text(room.host.ws, raw_text)
                continue
            if (
                raw_text.startswith('{"type":"arena_pose"')
                or raw_text.startswith('{"type":"arena_combat"')
                or raw_text.startswith('{"type":"arena_hud"')
                or raw_text.startswith('{"type":"arena_snapshot"')
            ):
                if room.host is slot and room.guest is not None:
                    await safe_ws_send_text(room.guest.ws, raw_text)
                continue

            try:
                msg = json.loads(raw_text)
            except Exception:
                continue
            if not isinstance(msg, dict):
                continue
            mtype = msg.get("type")

            if mtype == "ping":
                await safe_ws_send(websocket, {"type": "pong", "ts": msg.get("ts", 0)})
                continue

            if mtype == "join":
                raw_name = str(msg.get("playerName") or "").strip()
                slot.name = raw_name[:20] if raw_name else ("방장" if slot.role == "host" else "도전자")
                bp = msg.get("blueprint")
                if isinstance(bp, dict):
                    slot.blueprint = bp
                slot.ready = False
                # Re-assert role & playerId right after join so client role is 100% locked in!
                await safe_ws_send(
                    websocket,
                    {
                        "type": "assigned",
                        "role": slot.role,
                        "playerId": slot.player_id,
                        "roomCode": code,
                    },
                )
                await broadcast_chat(
                    room,
                    "시스템",
                    "system",
                    f"{slot.name}님이 {'방장' if slot.role == 'host' else '도전자'}으로 입장했습니다.",
                    is_system=True,
                )
                await broadcast_room_state(room)
                continue

            if mtype == "chat":
                text = str(msg.get("text") or "").strip()
                if text:
                    await broadcast_chat(room, slot.name, slot.role, text, is_system=False)
                continue

            if mtype == "update_blueprint":
                bp = msg.get("blueprint")
                if isinstance(bp, dict):
                    prev_name = (slot.blueprint or {}).get("name")
                    prev_wpn = (slot.blueprint or {}).get("weaponType")
                    slot.blueprint = bp
                    new_name = bp.get("name", "커스텀 로봇")
                    new_wpn = bp.get("weaponType", "")
                    if prev_name != new_name or prev_wpn != new_wpn:
                        await broadcast_chat(
                            room,
                            "시스템",
                            "system",
                            f"{slot.name}님이 출전 로봇을 [{new_name}] 구성으로 변경했습니다.",
                            is_system=True,
                        )
                await broadcast_room_state(room)
                continue

            if mtype == "set_ready":
                slot.ready = bool(msg.get("ready"))
                await broadcast_room_state(room)
                continue

            if mtype == "start_match":
                if room.host is not slot:
                    await safe_ws_send(
                        websocket,
                        {"type": "error", "message": "경기 시작은 방장만 누를 수 있습니다."},
                    )
                    continue
                if room.guest is None or not room.host.blueprint or not room.guest.blueprint:
                    await safe_ws_send(
                        websocket,
                        {"type": "error", "message": "상대 플레이어가 입장해야 경기를 시작할 수 있습니다."},
                    )
                    continue
                if not (room.host.ready and room.guest.ready):
                    await safe_ws_send(
                        websocket,
                        {"type": "error", "message": "방장과 도전자 모두 준비 완료해야 경기를 시작할 수 있습니다."},
                    )
                    continue
                room.phase = "playing"
                room.match_id += 1
                room.rematch_votes.clear()
                room.lobby_votes.clear()
                await broadcast_chat(
                    room,
                    "시스템",
                    "system",
                    f"매치 #{room.match_id} 시작! {room.host.name} vs {room.guest.name}",
                    is_system=True,
                )
                await broadcast_room_state(room)
                start_msg = {"type": "match_start", "matchId": room.match_id}
                await safe_ws_send(room.host.ws, start_msg)
                await safe_ws_send(room.guest.ws, start_msg)
                continue

            if mtype == "rematch":
                if room.host and room.guest and room.phase == "playing":
                    room.lobby_votes.discard(slot.role)
                    room.rematch_votes.add(slot.role)
                    if {"host", "guest"}.issubset(room.rematch_votes):
                        room.rematch_votes.clear()
                        room.lobby_votes.clear()
                        room.phase = "playing"
                        room.match_id += 1
                        await broadcast_chat(
                            room,
                            "시스템",
                            "system",
                            f"양측 모두 동의해 재경기 매치 #{room.match_id}을 시작합니다!",
                            is_system=True,
                        )
                        rematch_msg = {"type": "rematch", "matchId": room.match_id}
                        await safe_ws_send(room.host.ws, rematch_msg)
                        await safe_ws_send(room.guest.ws, rematch_msg)
                        await broadcast_room_state(room)
                    else:
                        await broadcast_chat(
                            room,
                            "시스템",
                            "system",
                            f"{slot.name}님이 재시작을 요청했습니다. 상대방 동의 시 재시작됩니다.",
                            is_system=True,
                        )
                        await broadcast_room_state(room)
                continue

            if mtype == "back_to_lobby":
                if room.host and room.guest and room.phase == "playing":
                    room.rematch_votes.discard(slot.role)
                    room.lobby_votes.add(slot.role)
                    if {"host", "guest"}.issubset(room.lobby_votes):
                        room.rematch_votes.clear()
                        room.lobby_votes.clear()
                        room.phase = "lobby"
                        room.host.ready = False
                        room.guest.ready = False
                        await broadcast_chat(
                            room,
                            "시스템",
                            "system",
                            "양측 모두 동의해 대기실로 복귀했습니다. 모두 준비 완료 후 경기를 시작할 수 있습니다.",
                            is_system=True,
                        )
                        await broadcast_room_state(room)
                    else:
                        await broadcast_chat(
                            room,
                            "시스템",
                            "system",
                            f"{slot.name}님이 대기실 이동을 요청했습니다. 상대방 동의 시 이동합니다.",
                            is_system=True,
                        )
                        await broadcast_room_state(room)
                else:
                    room.rematch_votes.clear()
                    room.lobby_votes.clear()
                    room.phase = "lobby"
                    if room.host:
                        room.host.ready = False
                    if room.guest:
                        room.guest.ready = False
                    await broadcast_room_state(room)
                continue

            if mtype == "cancel_vote":
                changed = (slot.role in room.rematch_votes) or (slot.role in room.lobby_votes)
                room.rematch_votes.discard(slot.role)
                room.lobby_votes.discard(slot.role)
                if changed:
                    await broadcast_room_state(room)
                continue

            if mtype == "match_result" and room.host is slot:
                mid = int(msg.get("matchId") or 0)
                winner_role = str(msg.get("winnerRole") or "")
                if mid > 0 and mid not in room.recorded_match_ids and winner_role in ("host", "guest"):
                    room.recorded_match_ids.add(mid)
                    winner_slot = room.host if winner_role == "host" else room.guest
                    if winner_slot and winner_slot.name:
                        new_wins = record_online_win(winner_slot.name)
                        if new_wins is not None:
                            await broadcast_chat(
                                room,
                                "시스템",
                                "system",
                                f"🏆 {winner_slot.name}님의 온라인 승리 기록이 반영되었습니다! (통산 {new_wins}승)",
                                is_system=True,
                            )
                continue

            # Fallback relay if JSON key order bypassed fast-path prefix check
            if mtype == "guest_input" and room.guest is slot:
                if room.host:
                    await safe_ws_send_text(room.host.ws, raw_text)
                continue

            if mtype in ("arena_pose", "arena_combat", "arena_hud", "arena_snapshot") and room.host is slot:
                if room.guest:
                    await safe_ws_send_text(room.guest.ws, raw_text)
                continue

    except WebSocketDisconnect:
        pass
    except Exception as exc:
        print(f"[PvP Room {code}] WS error ({slot.role}): {exc}", flush=True)
    finally:
        was_playing = room.phase == "playing"
        departed_name = slot.name
        room.rematch_votes.clear()
        room.lobby_votes.clear()
        if room.host is slot:
            room.host = None
            room.phase = "lobby"
            if room.guest is not None:
                # Immediately promote remaining guest to host!
                promoted = room.guest
                promoted.role = "host"
                promoted.ready = False
                room.host = promoted
                room.guest = None
                await safe_ws_send(
                    promoted.ws,
                    {
                        "type": "assigned",
                        "role": "host",
                        "playerId": promoted.player_id,
                        "roomCode": code,
                        "notice": f"{departed_name}님(방장)이 나가서 방장 권한이 양도되었습니다.",
                    },
                )
                await broadcast_chat(
                    room,
                    "시스템",
                    "system",
                    f"{departed_name}님이 퇴장해 {promoted.name}님이 새 방장이 되었습니다.",
                    is_system=True,
                )
                if was_playing:
                    await safe_ws_send(
                        promoted.ws,
                        {"type": "opponent_left", "message": "상대 플레이어가 나가서 대기실로 돌아왔습니다."},
                    )
                await broadcast_room_state(room)
        elif room.guest is slot:
            room.guest = None
            room.phase = "lobby"
            if room.host is not None:
                await broadcast_chat(
                    room,
                    "시스템",
                    "system",
                    f"{departed_name}님이 방에서 나갔습니다.",
                    is_system=True,
                )
                if was_playing:
                    await safe_ws_send(
                        room.host.ws,
                        {"type": "opponent_left", "message": "상대 플레이어가 나가서 대기실로 돌아왔습니다."},
                    )
                await broadcast_room_state(room)

        # Auto-delete empty room immediately!
        if room.host is None and room.guest is None:
            BATTLE_ROOMS.pop(code, None)
            print(f"[PvP Room {code}] Empty room auto-deleted.", flush=True)


# =============================================================================
# GLOBAL ONLINE LOBBY PLAZA REAL-TIME CHAT (Chat directly on Online tab WITHOUT creating a room!)
# =============================================================================
LOBBY_CHAT_CLIENTS: Dict[WebSocket, str] = {}
LOBBY_CHAT_HISTORY: List[Dict[str, Any]] = []


async def broadcast_lobby_chat(payload: Dict[str, Any]) -> None:
    dead: List[WebSocket] = []
    for client_ws in list(LOBBY_CHAT_CLIENTS.keys()):
        try:
            if client_ws.client_state == WebSocketState.CONNECTED:
                await client_ws.send_json(payload)
            else:
                dead.append(client_ws)
        except Exception:
            dead.append(client_ws)
    for d in dead:
        LOBBY_CHAT_CLIENTS.pop(d, None)


@app.websocket("/ws/lobby-chat")
async def ws_lobby_chat(ws: WebSocket):
    await ws.accept()
    LOBBY_CHAT_CLIENTS[ws] = "플레이어"
    try:
        await safe_ws_send(
            ws,
            {
                "type": "lobby_chat_init",
                "messages": LOBBY_CHAT_HISTORY[-60:],
                "onlineCount": len(LOBBY_CHAT_CLIENTS),
            },
        )
        await broadcast_lobby_chat(
            {
                "type": "lobby_chat_presence",
                "onlineCount": len(LOBBY_CHAT_CLIENTS),
            }
        )
        while True:
            raw = await ws.receive_text()
            try:
                msg = json.loads(raw)
            except Exception:
                continue
            mtype = msg.get("type")
            if mtype == "ping":
                await safe_ws_send(ws, {"type": "pong", "ts": msg.get("ts")})
                continue
            if mtype == "set_name":
                nm = str(msg.get("name") or "").strip()[:20]
                if nm:
                    LOBBY_CHAT_CLIENTS[ws] = nm
                continue
            if mtype == "chat":
                text = str(msg.get("text") or "").strip()[:160]
                if not text:
                    continue
                sender = str(msg.get("senderName") or LOBBY_CHAT_CLIENTS.get(ws) or "플레이어").strip()[:20] or "플레이어"
                LOBBY_CHAT_CLIENTS[ws] = sender
                entry = {
                    "id": uuid.uuid4().hex[:10],
                    "senderName": sender,
                    "text": text,
                    "ts": int(time.time() * 1000),
                    "isSystem": False,
                }
                LOBBY_CHAT_HISTORY.append(entry)
                if len(LOBBY_CHAT_HISTORY) > 80:
                    del LOBBY_CHAT_HISTORY[:-80]
                await broadcast_lobby_chat(
                    {
                        "type": "lobby_chat_message",
                        "message": entry,
                        "onlineCount": len(LOBBY_CHAT_CLIENTS),
                    }
                )
    except WebSocketDisconnect:
        pass
    except Exception as exc:
        print(f"[LobbyChat] WS error: {exc}", flush=True)
    finally:
        LOBBY_CHAT_CLIENTS.pop(ws, None)
        await broadcast_lobby_chat(
            {
                "type": "lobby_chat_presence",
                "onlineCount": len(LOBBY_CHAT_CLIENTS),
            }
        )


# =============================================================================
# ACCOUNT AUTHENTICATION & MASTER ADMIN APPROVAL MAILBOX SYSTEM
# - Persistent Dual-Engine Storage:
#     1) Cloud Permanent PostgreSQL whenever DATABASE_URL is set (Render / Neon / Supabase)
#        -> survives every redeploy, code update, and server sleep/restart!
#     2) Local Durable SQLite (WAL + FULL sync) when running locally without DATABASE_URL
# - Passwords hashed with scrypt + per-user random salt (never stored in plaintext)
# - Signups enter 'pending' state until Master account (SATO) approves in Mailbox
# - Approved users move to Users list; Rejected accounts are deleted immediately
# - Master security code (elaina1017) required for user revoke / ID / password edits & DB backup/restore
# =============================================================================
AUTH_DB_PATH = Path(os.environ.get("AUTH_DB_PATH", str(SERVER_DIR / "data" / "auth.db")))
AUTH_DB_LOCK = threading.Lock()
MASTER_ACCOUNT_ID = "SATO"
MASTER_ACCOUNT_PW = "baghasatang@"
MASTER_SECURITY_CODE = "elaina1017"

try:
    import psycopg  # type: ignore
    from psycopg.rows import dict_row  # type: ignore
except Exception:
    psycopg = None  # type: ignore
    dict_row = None  # type: ignore


def _get_database_url() -> str:
    raw = os.environ.get("DATABASE_URL", "").strip()
    if not raw and ENV_PATH.exists():
        for line in ENV_PATH.read_text(encoding="utf-8", errors="ignore").splitlines():
            s = line.strip()
            if s.startswith("DATABASE_URL=") and not s.startswith("#"):
                raw = s.split("=", 1)[1].strip().strip('"').strip("'")
                break
    if raw.startswith("postgres://"):
        raw = "postgresql://" + raw[len("postgres://"):]
    return raw


AUTH_DATABASE_URL = _get_database_url()
AUTH_STORAGE_MODE = "postgres" if (AUTH_DATABASE_URL and psycopg is not None) else "sqlite"


def _hash_password(password: str, salt_hex: Optional[str] = None) -> Tuple[str, str]:
    salt = bytes.fromhex(salt_hex) if salt_hex else secrets.token_bytes(16)
    dk = hashlib.scrypt(
        password.encode("utf-8"),
        salt=salt,
        n=2**14,
        r=8,
        p=1,
        dklen=32,
    )
    return salt.hex(), dk.hex()


def _verify_password(password: str, salt_hex: str, expected_hash_hex: str) -> bool:
    try:
        _, calc_hex = _hash_password(password, salt_hex)
        return hmac.compare_digest(calc_hex, expected_hash_hex)
    except Exception:
        return False


def _open_auth_db():
    global AUTH_STORAGE_MODE
    if AUTH_STORAGE_MODE == "postgres" and psycopg is not None and AUTH_DATABASE_URL:
        return psycopg.connect(
            AUTH_DATABASE_URL,
            row_factory=dict_row,
            connect_timeout=10,
        )
    AUTH_DB_PATH.parent.mkdir(parents=True, exist_ok=True)
    conn = sqlite3.connect(str(AUTH_DB_PATH), check_same_thread=False)
    conn.row_factory = sqlite3.Row
    conn.execute("PRAGMA journal_mode=WAL")
    conn.execute("PRAGMA synchronous=FULL")
    return conn


def _db_exec(conn: Any, sql: str, params: Tuple[Any, ...] = ()):
    if AUTH_STORAGE_MODE == "postgres":
        sql_pg = sql.replace("?", "%s")
        return conn.execute(sql_pg, params)
    return conn.execute(sql, params)


def init_auth_db() -> None:
    global AUTH_STORAGE_MODE
    last_err: Optional[Exception] = None
    attempts = 3 if AUTH_STORAGE_MODE == "postgres" else 1

    for attempt in range(attempts):
        try:
            with AUTH_DB_LOCK:
                conn = _open_auth_db()
                try:
                    _db_exec(
                        conn,
                        """
                        CREATE TABLE IF NOT EXISTS users (
                            user_id TEXT PRIMARY KEY,
                            password_salt TEXT NOT NULL,
                            password_hash TEXT NOT NULL,
                            role TEXT NOT NULL DEFAULT 'user',
                            status TEXT NOT NULL DEFAULT 'pending',
                            online_wins INTEGER NOT NULL DEFAULT 0,
                            created_at DOUBLE PRECISION NOT NULL,
                            decided_at DOUBLE PRECISION,
                            decided_by TEXT
                        )
                        """,
                    )
                    if AUTH_STORAGE_MODE == "sqlite":
                        cols = {
                            r["name"] for r in _db_exec(conn, "PRAGMA table_info(users)").fetchall()
                        }
                        if "online_wins" not in cols:
                            _db_exec(
                                conn,
                                "ALTER TABLE users ADD COLUMN online_wins INTEGER NOT NULL DEFAULT 0",
                            )
                    else:
                        _db_exec(
                            conn,
                            "ALTER TABLE users ADD COLUMN IF NOT EXISTS online_wins INTEGER NOT NULL DEFAULT 0",
                        )

                    _db_exec(
                        conn,
                        """
                        CREATE TABLE IF NOT EXISTS sessions (
                            token TEXT PRIMARY KEY,
                            user_id TEXT NOT NULL,
                            created_at DOUBLE PRECISION NOT NULL
                        )
                        """,
                    )

                    _db_exec(
                        conn,
                        """
                        CREATE TABLE IF NOT EXISTS user_robots (
                            user_id TEXT NOT NULL,
                            robot_id TEXT NOT NULL,
                            blueprint_json TEXT NOT NULL,
                            saved_at DOUBLE PRECISION NOT NULL,
                            PRIMARY KEY (user_id, robot_id)
                        )
                        """,
                    )

                    # Ensure Master account (SATO) always exists and is approved
                    row = _db_exec(
                        conn,
                        "SELECT user_id, password_salt, password_hash, role, status FROM users WHERE LOWER(user_id) = LOWER(?)",
                        (MASTER_ACCOUNT_ID,),
                    ).fetchone()
                    now = time.time()
                    if row is None:
                        salt_hex, hash_hex = _hash_password(MASTER_ACCOUNT_PW)
                        _db_exec(
                            conn,
                            """
                            INSERT INTO users (user_id, password_salt, password_hash, role, status, online_wins, created_at, decided_at, decided_by)
                            VALUES (?, ?, ?, 'master', 'approved', 0, ?, ?, 'SYSTEM')
                            """,
                            (MASTER_ACCOUNT_ID, salt_hex, hash_hex, now, now),
                        )
                    else:
                        if (
                            row["role"] != "master"
                            or row["status"] != "approved"
                            or not _verify_password(
                                MASTER_ACCOUNT_PW, row["password_salt"], row["password_hash"]
                            )
                        ):
                            salt_hex, hash_hex = _hash_password(MASTER_ACCOUNT_PW)
                            _db_exec(
                                conn,
                                """
                                UPDATE users
                                SET user_id = ?, password_salt = ?, password_hash = ?, role = 'master', status = 'approved'
                                WHERE LOWER(user_id) = LOWER(?)
                                """,
                                (MASTER_ACCOUNT_ID, salt_hex, hash_hex, MASTER_ACCOUNT_ID),
                            )
                    conn.commit()
                    print(
                        f"[AuthDB] Ready (storageMode={AUTH_STORAGE_MODE})",
                        flush=True,
                    )
                    return
                finally:
                    conn.close()
        except Exception as exc:
            last_err = exc
            print(
                f"[AuthDB] Init attempt {attempt + 1}/{attempts} failed ({AUTH_STORAGE_MODE}): {exc}",
                flush=True,
            )
            time.sleep(1.0)

    # Graceful fallback to SQLite if PostgreSQL was unreachable at boot
    if AUTH_STORAGE_MODE == "postgres":
        print(
            f"[AuthDB] Falling back to local SQLite because PostgreSQL failed: {last_err}",
            flush=True,
        )
        AUTH_STORAGE_MODE = "sqlite"
        init_auth_db()


init_auth_db()


def _extract_bearer_token(authorization: Optional[str]) -> Optional[str]:
    if not authorization:
        return None
    parts = authorization.strip().split(" ", 1)
    if len(parts) == 2 and parts[0].lower() == "bearer":
        tok = parts[1].strip()
        return tok if tok else None
    return None


def _get_session_user(token: Optional[str]) -> Optional[Dict[str, Any]]:
    if not token:
        return None
    with AUTH_DB_LOCK:
        conn = _open_auth_db()
        try:
            row = _db_exec(
                conn,
                """
                SELECT u.user_id, u.role, u.status
                FROM sessions s
                JOIN users u ON LOWER(u.user_id) = LOWER(s.user_id)
                WHERE s.token = ?
                """,
                (token,),
            ).fetchone()
            if row is None or row["status"] != "approved":
                return None
            return {
                "id": row["user_id"],
                "nickname": row["user_id"],
                "role": row["role"],
                "status": row["status"],
            }
        finally:
            conn.close()


def _count_pending_requests(conn: Any) -> int:
    row = _db_exec(
        conn,
        "SELECT COUNT(*) AS cnt FROM users WHERE role != 'master' AND status = 'pending'",
    ).fetchone()
    return int(row["cnt"]) if row else 0


def record_online_win(user_id: str) -> Optional[int]:
    clean_id = (user_id or "").strip()
    if not clean_id:
        return None
    with AUTH_DB_LOCK:
        conn = _open_auth_db()
        try:
            row = _db_exec(
                conn,
                "SELECT user_id, online_wins FROM users WHERE LOWER(user_id) = LOWER(?) AND status = 'approved'",
                (clean_id,),
            ).fetchone()
            if row is None:
                return None
            new_wins = int(row["online_wins"] or 0) + 1
            _db_exec(
                conn,
                "UPDATE users SET online_wins = ? WHERE LOWER(user_id) = LOWER(?)",
                (new_wins, row["user_id"]),
            )
            conn.commit()
            return new_wins
        finally:
            conn.close()


@app.get("/api/users/leaderboard")
async def get_users_leaderboard():
    with AUTH_DB_LOCK:
        conn = _open_auth_db()
        try:
            rows = _db_exec(
                conn,
                """
                SELECT user_id, role, online_wins, created_at
                FROM users
                WHERE status = 'approved'
                ORDER BY online_wins DESC, created_at ASC
                """,
            ).fetchall()
            return {
                "ok": True,
                "storageMode": AUTH_STORAGE_MODE,
                "users": [
                    {
                        "id": r["user_id"],
                        "role": r["role"],
                        "onlineWins": int(r["online_wins"] or 0),
                    }
                    for r in rows
                ],
            }
        finally:
            conn.close()


@app.post("/api/auth/register")
async def auth_register(payload: Dict[str, Any] = Body(...)):
    raw_id = str(payload.get("id") or "").strip()
    raw_pw = str(payload.get("password") or "")

    if len(raw_id) < 2 or len(raw_id) > 20:
        raise HTTPException(status_code=400, detail="ID는 2~20자로 입력해 주세요.")
    if re.search(r"\s", raw_id):
        raise HTTPException(status_code=400, detail="ID에는 공백을 포함할 수 없습니다.")
    if len(raw_pw) < 4 or len(raw_pw) > 64:
        raise HTTPException(status_code=400, detail="비밀번호는 4자 이상 입력해 주세요.")

    salt_hex, hash_hex = _hash_password(raw_pw)
    now = time.time()

    with AUTH_DB_LOCK:
        conn = _open_auth_db()
        try:
            existing = _db_exec(
                conn,
                "SELECT user_id, status FROM users WHERE LOWER(user_id) = LOWER(?)",
                (raw_id,),
            ).fetchone()
            if existing is not None:
                st = existing["status"]
                if st == "pending":
                    raise HTTPException(
                        status_code=409,
                        detail="이미 가입 신청이 접수되어 승인 대기 중인 ID입니다.",
                    )
                if st == "rejected":
                    raise HTTPException(
                        status_code=409,
                        detail="비허가 처리된 ID입니다. 마스터 관리자에게 문의하거나 다른 ID를 사용해 주세요.",
                    )
                raise HTTPException(status_code=409, detail="이미 사용 중인 ID입니다.")

            _db_exec(
                conn,
                """
                INSERT INTO users (user_id, password_salt, password_hash, role, status, online_wins, created_at)
                VALUES (?, ?, ?, 'user', 'pending', 0, ?)
                """,
                (raw_id, salt_hex, hash_hex, now),
            )
            conn.commit()
        finally:
            conn.close()

    return {
        "ok": True,
        "id": raw_id,
        "status": "pending",
        "message": f"[{raw_id}] 계정 생성 신청이 접수되었습니다. 마스터 승인 후 로그인할 수 있습니다.",
    }


@app.post("/api/auth/login")
async def auth_login(payload: Dict[str, Any] = Body(...)):
    raw_id = str(payload.get("id") or "").strip()
    raw_pw = str(payload.get("password") or "")
    if not raw_id or not raw_pw:
        raise HTTPException(status_code=400, detail="ID와 비밀번호를 모두 입력해 주세요.")

    with AUTH_DB_LOCK:
        conn = _open_auth_db()
        try:
            row = _db_exec(
                conn,
                "SELECT user_id, password_salt, password_hash, role, status FROM users WHERE LOWER(user_id) = LOWER(?)",
                (raw_id,),
            ).fetchone()
            if row is None or not _verify_password(raw_pw, row["password_salt"], row["password_hash"]):
                raise HTTPException(status_code=401, detail="ID 또는 비밀번호가 올바르지 않습니다.")

            status = row["status"]
            if status == "pending":
                raise HTTPException(
                    status_code=403,
                    detail="아직 마스터 계정의 가입 허가 대기 중입니다. 허가 완료 후 로그인해 주세요.",
                )
            if status == "rejected":
                raise HTTPException(
                    status_code=403,
                    detail="가입 신청이 비허가 처리되어 로그인할 수 없습니다.",
                )

            token = secrets.token_urlsafe(32)
            _db_exec(
                conn,
                "INSERT INTO sessions (token, user_id, created_at) VALUES (?, ?, ?)",
                (token, row["user_id"], time.time()),
            )
            pending_count = _count_pending_requests(conn) if row["role"] == "master" else 0
            conn.commit()
            return {
                "ok": True,
                "token": token,
                "user": {
                    "id": row["user_id"],
                    "nickname": row["user_id"],
                    "role": row["role"],
                    "status": row["status"],
                },
                "pendingCount": pending_count,
                "storageMode": AUTH_STORAGE_MODE,
            }
        finally:
            conn.close()


@app.get("/api/auth/me")
async def auth_me(authorization: Optional[str] = Header(default=None)):
    token = _extract_bearer_token(authorization)
    user = _get_session_user(token)
    if not user:
        raise HTTPException(status_code=401, detail="로그인이 필요합니다.")
    pending_count = 0
    if user["role"] == "master":
        with AUTH_DB_LOCK:
            conn = _open_auth_db()
            try:
                pending_count = _count_pending_requests(conn)
            finally:
                conn.close()
    return {
        "ok": True,
        "user": user,
        "pendingCount": pending_count,
        "storageMode": AUTH_STORAGE_MODE,
    }


@app.post("/api/auth/logout")
async def auth_logout(authorization: Optional[str] = Header(default=None)):
    token = _extract_bearer_token(authorization)
    if token:
        with AUTH_DB_LOCK:
            conn = _open_auth_db()
            try:
                _db_exec(conn, "DELETE FROM sessions WHERE token = ?", (token,))
                conn.commit()
            finally:
                conn.close()
    return {"ok": True}


@app.get("/api/auth/admin/mail")
async def auth_admin_mail(authorization: Optional[str] = Header(default=None)):
    token = _extract_bearer_token(authorization)
    user = _get_session_user(token)
    if not user or user["role"] != "master":
        raise HTTPException(status_code=403, detail="마스터 계정만 접근할 수 있습니다.")

    with AUTH_DB_LOCK:
        conn = _open_auth_db()
        try:
            pending_rows = _db_exec(
                conn,
                """
                SELECT user_id, status, created_at, decided_at, decided_by, online_wins
                FROM users
                WHERE role != 'master' AND status = 'pending'
                ORDER BY created_at DESC
                """,
            ).fetchall()
            approved_rows = _db_exec(
                conn,
                """
                SELECT user_id, status, created_at, decided_at, decided_by, online_wins
                FROM users
                WHERE role != 'master' AND status = 'approved'
                ORDER BY online_wins DESC, created_at DESC
                """,
            ).fetchall()

            def fmt_row(r: Any) -> Dict[str, Any]:
                return {
                    "id": r["user_id"],
                    "status": r["status"],
                    "onlineWins": int(r["online_wins"] or 0),
                    "createdAt": int(r["created_at"] * 1000),
                    "decidedAt": int(r["decided_at"] * 1000) if r["decided_at"] else None,
                    "decidedBy": r["decided_by"],
                }

            pending_items = [fmt_row(r) for r in pending_rows]
            approved_items = [fmt_row(r) for r in approved_rows]
            return {
                "ok": True,
                "storageMode": AUTH_STORAGE_MODE,
                "pendingCount": len(pending_items),
                "pendingRequests": pending_items,
                "approvedUsers": approved_items,
                "requests": pending_items + approved_items,
            }
        finally:
            conn.close()


@app.post("/api/auth/admin/verify-code")
async def auth_admin_verify_code(
    payload: Dict[str, Any] = Body(...),
    authorization: Optional[str] = Header(default=None),
):
    token = _extract_bearer_token(authorization)
    user = _get_session_user(token)
    if not user or user["role"] != "master":
        raise HTTPException(status_code=403, detail="마스터 계정만 접근할 수 있습니다.")
    code = str(payload.get("securityCode") or "").strip()
    if not hmac.compare_digest(code, MASTER_SECURITY_CODE):
        raise HTTPException(status_code=403, detail="보안 코드가 올바르지 않습니다.")
    return {"ok": True}


@app.post("/api/auth/admin/decision")
async def auth_admin_decision(
    payload: Dict[str, Any] = Body(...),
    authorization: Optional[str] = Header(default=None),
):
    token = _extract_bearer_token(authorization)
    user = _get_session_user(token)
    if not user or user["role"] != "master":
        raise HTTPException(status_code=403, detail="마스터 계정만 처리할 수 있습니다.")

    target_id = str(payload.get("userId") or "").strip()
    decision = str(payload.get("decision") or "").strip().lower()
    security_code = str(payload.get("securityCode") or "").strip()
    if not target_id or decision not in ("approve", "reject"):
        raise HTTPException(status_code=400, detail="올바른 대상 ID와 처리 결과(approve/reject)를 지정해 주세요.")
    if target_id.lower() == MASTER_ACCOUNT_ID.lower():
        raise HTTPException(status_code=400, detail="마스터 계정 상태는 변경할 수 없습니다.")

    now = time.time()

    with AUTH_DB_LOCK:
        conn = _open_auth_db()
        try:
            existing = _db_exec(
                conn,
                "SELECT user_id, status FROM users WHERE LOWER(user_id) = LOWER(?)",
                (target_id,),
            ).fetchone()
            if existing is None:
                raise HTTPException(status_code=404, detail="해당 계정을 찾을 수 없습니다.")

            actual_id = existing["user_id"]
            current_status = existing["status"]

            if decision == "approve":
                _db_exec(
                    conn,
                    """
                    UPDATE users
                    SET status = 'approved', decided_at = ?, decided_by = ?
                    WHERE LOWER(user_id) = LOWER(?)
                    """,
                    (now, user["id"], actual_id),
                )
                pending_count = _count_pending_requests(conn)
                conn.commit()
                return {
                    "ok": True,
                    "userId": actual_id,
                    "status": "approved",
                    "deleted": False,
                    "pendingCount": pending_count,
                    "message": f"[{actual_id}] 계정이 허가되어 유저 목록으로 이동했습니다.",
                }

            # decision == "reject"
            if current_status == "approved":
                if not hmac.compare_digest(security_code, MASTER_SECURITY_CODE):
                    raise HTTPException(
                        status_code=403,
                        detail="이미 허가된 유저를 비허가하려면 올바른 보안 코드를 입력해야 합니다.",
                    )

            _db_exec(conn, "DELETE FROM sessions WHERE LOWER(user_id) = LOWER(?)", (actual_id,))
            _db_exec(conn, "DELETE FROM users WHERE LOWER(user_id) = LOWER(?)", (actual_id,))
            pending_count = _count_pending_requests(conn)
            conn.commit()
            return {
                "ok": True,
                "userId": actual_id,
                "status": "rejected",
                "deleted": True,
                "pendingCount": pending_count,
                "message": f"[{actual_id}] 계정이 비허가 처리되어 목록에서 삭제되었습니다.",
            }
        finally:
            conn.close()


@app.post("/api/auth/admin/update-user")
async def auth_admin_update_user(
    payload: Dict[str, Any] = Body(...),
    authorization: Optional[str] = Header(default=None),
):
    token = _extract_bearer_token(authorization)
    user = _get_session_user(token)
    if not user or user["role"] != "master":
        raise HTTPException(status_code=403, detail="마스터 계정만 변경할 수 있습니다.")

    security_code = str(payload.get("securityCode") or "").strip()
    if not hmac.compare_digest(security_code, MASTER_SECURITY_CODE):
        raise HTTPException(status_code=403, detail="보안 코드가 올바르지 않습니다.")

    target_id = str(payload.get("userId") or "").strip()
    new_user_id = str(payload.get("newUserId") or "").strip()
    new_password = str(payload.get("newPassword") or "")

    if not target_id:
        raise HTTPException(status_code=400, detail="대상 유저 ID가 필요합니다.")
    if target_id.lower() == MASTER_ACCOUNT_ID.lower():
        raise HTTPException(status_code=400, detail="마스터 계정은 여기서 변경할 수 없습니다.")
    if not new_user_id and not new_password:
        raise HTTPException(status_code=400, detail="변경할 새 ID 또는 새 비밀번호를 입력해 주세요.")

    if new_user_id:
        if len(new_user_id) < 2 or len(new_user_id) > 20:
            raise HTTPException(status_code=400, detail="새 ID는 2~20자로 입력해 주세요.")
        if re.search(r"\s", new_user_id):
            raise HTTPException(status_code=400, detail="새 ID에는 공백을 포함할 수 없습니다.")

    if new_password:
        if len(new_password) < 4 or len(new_password) > 64:
            raise HTTPException(status_code=400, detail="새 비밀번호는 4자 이상 입력해 주세요.")

    with AUTH_DB_LOCK:
        conn = _open_auth_db()
        try:
            existing = _db_exec(
                conn,
                "SELECT user_id, status FROM users WHERE LOWER(user_id) = LOWER(?)",
                (target_id,),
            ).fetchone()
            if existing is None or existing["status"] != "approved":
                raise HTTPException(status_code=404, detail="승인된 유저를 찾을 수 없습니다.")

            actual_id = existing["user_id"]
            final_id = actual_id
            changes: List[str] = []

            if new_user_id and new_user_id != actual_id:
                dup = _db_exec(
                    conn,
                    "SELECT user_id FROM users WHERE LOWER(user_id) = LOWER(?)",
                    (new_user_id,),
                ).fetchone()
                if dup is not None and dup["user_id"].lower() != actual_id.lower():
                    raise HTTPException(status_code=409, detail="이미 사용 중인 ID입니다.")
                _db_exec(
                    conn,
                    "UPDATE users SET user_id = ? WHERE LOWER(user_id) = LOWER(?)",
                    (new_user_id, actual_id),
                )
                _db_exec(
                    conn,
                    "UPDATE sessions SET user_id = ? WHERE LOWER(user_id) = LOWER(?)",
                    (new_user_id, actual_id),
                )
                final_id = new_user_id
                changes.append(f"ID 변경 ({actual_id} → {new_user_id})")

            if new_password:
                salt_hex, hash_hex = _hash_password(new_password)
                _db_exec(
                    conn,
                    "UPDATE users SET password_salt = ?, password_hash = ? WHERE LOWER(user_id) = LOWER(?)",
                    (salt_hex, hash_hex, final_id),
                )
                _db_exec(conn, "DELETE FROM sessions WHERE LOWER(user_id) = LOWER(?)", (final_id,))
                changes.append("비밀번호 변경")

            conn.commit()
            return {
                "ok": True,
                "oldUserId": actual_id,
                "newUserId": final_id,
                "message": f"[{final_id}] 계정 정보가 변경되었습니다: {', '.join(changes)}",
            }
        finally:
            conn.close()


@app.post("/api/auth/admin/backup")
async def auth_admin_backup(
    payload: Dict[str, Any] = Body(...),
    authorization: Optional[str] = Header(default=None),
):
    token = _extract_bearer_token(authorization)
    user = _get_session_user(token)
    if not user or user["role"] != "master":
        raise HTTPException(status_code=403, detail="마스터 계정만 백업할 수 있습니다.")
    code = str(payload.get("securityCode") or "").strip()
    if not hmac.compare_digest(code, MASTER_SECURITY_CODE):
        raise HTTPException(status_code=403, detail="보안 코드가 올바르지 않습니다.")

    with AUTH_DB_LOCK:
        conn = _open_auth_db()
        try:
            rows = _db_exec(
                conn,
                """
                SELECT user_id, password_salt, password_hash, role, status, online_wins, created_at, decided_at, decided_by
                FROM users
                ORDER BY created_at ASC
                """,
            ).fetchall()
            exported = [
                {
                    "user_id": r["user_id"],
                    "password_salt": r["password_salt"],
                    "password_hash": r["password_hash"],
                    "role": r["role"],
                    "status": r["status"],
                    "online_wins": int(r["online_wins"] or 0),
                    "created_at": float(r["created_at"] or time.time()),
                    "decided_at": float(r["decided_at"]) if r["decided_at"] is not None else None,
                    "decided_by": r["decided_by"],
                }
                for r in rows
            ]
            return {
                "ok": True,
                "exportedAt": int(time.time() * 1000),
                "storageMode": AUTH_STORAGE_MODE,
                "users": exported,
            }
        finally:
            conn.close()


@app.post("/api/auth/admin/restore")
async def auth_admin_restore(
    payload: Dict[str, Any] = Body(...),
    authorization: Optional[str] = Header(default=None),
):
    token = _extract_bearer_token(authorization)
    user = _get_session_user(token)
    if not user or user["role"] != "master":
        raise HTTPException(status_code=403, detail="마스터 계정만 복원할 수 있습니다.")
    code = str(payload.get("securityCode") or "").strip()
    if not hmac.compare_digest(code, MASTER_SECURITY_CODE):
        raise HTTPException(status_code=403, detail="보안 코드가 올바르지 않습니다.")

    items = payload.get("users")
    if not isinstance(items, list):
        raise HTTPException(status_code=400, detail="올바른 백업 JSON 파일이 아닙니다.")

    restored = 0
    with AUTH_DB_LOCK:
        conn = _open_auth_db()
        try:
            for u in items:
                if not isinstance(u, dict):
                    continue
                uid = str(u.get("user_id") or "").strip()
                salt = str(u.get("password_salt") or "").strip()
                phash = str(u.get("password_hash") or "").strip()
                if not uid or not salt or not phash:
                    continue
                role = "master" if uid.lower() == MASTER_ACCOUNT_ID.lower() else "user"
                status = str(u.get("status") or "approved")
                if status not in ("pending", "approved"):
                    continue
                wins = max(0, int(u.get("online_wins") or 0))
                created_at = float(u.get("created_at") or time.time())
                decided_at = float(u["decided_at"]) if u.get("decided_at") is not None else None
                decided_by = str(u.get("decided_by") or "") or None

                existing = _db_exec(
                    conn,
                    "SELECT user_id, online_wins FROM users WHERE LOWER(user_id) = LOWER(?)",
                    (uid,),
                ).fetchone()
                if role == "master":
                    # Preserve master credentials; only restore wins if higher
                    if existing is not None and wins > int(existing["online_wins"] or 0):
                        _db_exec(
                            conn,
                            "UPDATE users SET online_wins = ? WHERE LOWER(user_id) = LOWER(?)",
                            (wins, existing["user_id"]),
                        )
                    continue

                if existing is None:
                    _db_exec(
                        conn,
                        """
                        INSERT INTO users (user_id, password_salt, password_hash, role, status, online_wins, created_at, decided_at, decided_by)
                        VALUES (?, ?, ?, 'user', ?, ?, ?, ?, ?)
                        """,
                        (uid, salt, phash, status, wins, created_at, decided_at, decided_by),
                    )
                    restored += 1
                else:
                    _db_exec(
                        conn,
                        """
                        UPDATE users
                        SET password_salt = ?, password_hash = ?, status = ?, online_wins = ?, decided_at = ?, decided_by = ?
                        WHERE LOWER(user_id) = LOWER(?)
                        """,
                        (
                            salt,
                            phash,
                            status,
                            max(wins, int(existing["online_wins"] or 0)),
                            decided_at,
                            decided_by,
                            existing["user_id"],
                        ),
                    )
                    restored += 1
            conn.commit()
        finally:
            conn.close()

    return {
        "ok": True,
        "restoredCount": restored,
        "message": f"백업에서 {restored}명의 유저 계정을 성공적으로 복원했습니다.",
    }


# =============================================================================
# MASTER SERVER NOTICE BROADCAST (/ws/notice + /api/admin/notice)
# =============================================================================
NOTICE_CLIENTS: set = set()


async def broadcast_server_notice(payload: Dict[str, Any]) -> None:
    stale = []
    for ws in list(NOTICE_CLIENTS):
        ok = await safe_ws_send(ws, payload)
        if not ok:
            stale.append(ws)
    for ws in stale:
        NOTICE_CLIENTS.discard(ws)


@app.websocket("/ws/notice")
async def ws_server_notice(websocket: WebSocket):
    await websocket.accept()
    NOTICE_CLIENTS.add(websocket)
    try:
        while True:
            raw = await websocket.receive_text()
            if raw == "ping" or raw.startswith('{"type":"ping"'):
                await safe_ws_send(websocket, {"type": "pong"})
    except WebSocketDisconnect:
        pass
    except Exception:
        pass
    finally:
        NOTICE_CLIENTS.discard(websocket)


@app.post("/api/admin/notice")
async def post_admin_notice(
    payload: Dict[str, Any] = Body(...),
    authorization: Optional[str] = Header(default=None),
):
    token = _extract_bearer_token(authorization)
    user = _get_session_user(token)
    if not user or user["role"] != "master":
        raise HTTPException(status_code=403, detail="마스터 계정만 서버 공지를 보낼 수 있습니다.")
    text = str(payload.get("text") or "").strip()
    if not text:
        raise HTTPException(status_code=400, detail="공지 내용을 입력해 주세요.")
    clean_text = text[:200]
    notice_entry = {
        "type": "server_notice",
        "id": uuid.uuid4().hex[:10],
        "senderName": user["id"],
        "text": clean_text,
        "ts": int(time.time() * 1000),
    }
    await broadcast_server_notice(notice_entry)
    return {"ok": True, "notice": notice_entry, "deliveredTo": len(NOTICE_CLIENTS)}


# =============================================================================
# LOGGED-IN USER CLOUD GARAGE (Max 5 Custom Robots per Account, Persistent DB!)
# =============================================================================
MAX_USER_GARAGE_ROBOTS = 5


def _list_user_garage(conn: Any, user_id: str) -> List[Dict[str, Any]]:
    rows = _db_exec(
        conn,
        """
        SELECT robot_id, blueprint_json, saved_at
        FROM user_robots
        WHERE LOWER(user_id) = LOWER(?)
        ORDER BY saved_at DESC
        LIMIT 5
        """,
        (user_id,),
    ).fetchall()
    out: List[Dict[str, Any]] = []
    for r in rows:
        try:
            bp = json.loads(r["blueprint_json"])
            out.append(
                {
                    "id": r["robot_id"],
                    "savedAt": int(float(r["saved_at"]) * 1000),
                    "blueprint": bp,
                }
            )
        except Exception:
            continue
    return out


@app.get("/api/garage")
async def get_user_garage(authorization: Optional[str] = Header(default=None)):
    token = _extract_bearer_token(authorization)
    user = _get_session_user(token)
    if not user:
        raise HTTPException(status_code=401, detail="로그인 후 차고지를 이용할 수 있습니다.")
    with AUTH_DB_LOCK:
        conn = _open_auth_db()
        try:
            robots = _list_user_garage(conn, user["id"])
            return {"ok": True, "robots": robots, "maxSlots": MAX_USER_GARAGE_ROBOTS}
        finally:
            conn.close()


@app.post("/api/garage")
async def save_user_garage(
    payload: Dict[str, Any] = Body(...),
    authorization: Optional[str] = Header(default=None),
):
    token = _extract_bearer_token(authorization)
    user = _get_session_user(token)
    if not user:
        raise HTTPException(status_code=401, detail="로그인 후 차고지에 저장할 수 있습니다.")

    bp = payload.get("blueprint")
    if not isinstance(bp, dict) or not str(bp.get("id") or "").strip() or not str(bp.get("name") or "").strip():
        raise HTTPException(status_code=400, detail="올바른 로봇 설계도 데이터가 아닙니다.")

    robot_id = str(bp["id"]).strip()[:80]
    bp_json = json.dumps(bp, ensure_ascii=False)
    if len(bp_json.encode("utf-8")) > 2_000_000:
        raise HTTPException(status_code=413, detail="로봇 데이터 크기가 너무 큽니다.")

    now = time.time()
    with AUTH_DB_LOCK:
        conn = _open_auth_db()
        try:
            existing = _db_exec(
                conn,
                "SELECT robot_id FROM user_robots WHERE LOWER(user_id) = LOWER(?) AND robot_id = ?",
                (user["id"], robot_id),
            ).fetchone()

            if existing is not None:
                _db_exec(
                    conn,
                    """
                    UPDATE user_robots
                    SET blueprint_json = ?, saved_at = ?
                    WHERE LOWER(user_id) = LOWER(?) AND robot_id = ?
                    """,
                    (bp_json, now, user["id"], robot_id),
                )
            else:
                cnt_row = _db_exec(
                    conn,
                    "SELECT COUNT(*) AS cnt FROM user_robots WHERE LOWER(user_id) = LOWER(?)",
                    (user["id"],),
                ).fetchone()
                cnt = int(cnt_row["cnt"]) if cnt_row else 0
                if cnt >= MAX_USER_GARAGE_ROBOTS:
                    raise HTTPException(
                        status_code=400,
                        detail=f"차고지는 계정당 최대 {MAX_USER_GARAGE_ROBOTS}개까지 저장할 수 있습니다. 기존 로봇을 삭제한 뒤 저장해 주세요.",
                    )
                _db_exec(
                    conn,
                    """
                    INSERT INTO user_robots (user_id, robot_id, blueprint_json, saved_at)
                    VALUES (?, ?, ?, ?)
                    """,
                    (user["id"], robot_id, bp_json, now),
                )
            conn.commit()
            robots = _list_user_garage(conn, user["id"])
            return {"ok": True, "robots": robots, "maxSlots": MAX_USER_GARAGE_ROBOTS}
        finally:
            conn.close()


@app.delete("/api/garage/{robot_id}")
async def delete_user_garage(robot_id: str, authorization: Optional[str] = Header(default=None)):
    token = _extract_bearer_token(authorization)
    user = _get_session_user(token)
    if not user:
        raise HTTPException(status_code=401, detail="로그인이 필요합니다.")
    clean_id = robot_id.strip()
    with AUTH_DB_LOCK:
        conn = _open_auth_db()
        try:
            _db_exec(
                conn,
                "DELETE FROM user_robots WHERE LOWER(user_id) = LOWER(?) AND robot_id = ?",
                (user["id"], clean_id),
            )
            conn.commit()
            robots = _list_user_garage(conn, user["id"])
            return {"ok": True, "robots": robots, "maxSlots": MAX_USER_GARAGE_ROBOTS}
        finally:
            conn.close()


# =============================================================================
# STATIC FRONTEND HOSTING (Single-Server Cloud Mode: serves `dist/` if built!)
# =============================================================================
DIST_DIR = PROJECT_ROOT / "dist"
if DIST_DIR.exists():
    assets_dir = DIST_DIR / "assets"
    if assets_dir.exists():
        app.mount("/assets", StaticFiles(directory=str(assets_dir)), name="assets")


@app.get("/{full_path:path}")
def serve_frontend_spa(full_path: str):
    if full_path.startswith(("api/", "ws/")):
        raise HTTPException(status_code=404, detail="Not found")
    if not DIST_DIR.exists():
        return {
            "service": "BattleBot 3D CAD Vision & Online 1v1 PvP Server",
            "status": "ok",
            "hint": "Frontend not built yet (`npm run build`). Use Vite dev server or build `dist/`.",
        }
    candidate = (DIST_DIR / full_path).resolve()
    if (
        full_path
        and candidate.is_file()
        and str(candidate).startswith(str(DIST_DIR.resolve()))
    ):
        return FileResponse(str(candidate))
    index_file = DIST_DIR / "index.html"
    if index_file.exists():
        return FileResponse(str(index_file))
    raise HTTPException(status_code=404, detail="index.html not found")


if __name__ == "__main__":
    import uvicorn

    port = int(os.environ.get("PORT", "8000"))
    host = os.environ.get("HOST", "0.0.0.0")
    uvicorn.run(app, host=host, port=port)
