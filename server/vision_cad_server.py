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

import base64
import io
import json
import os
import random
import re
import time
import uuid
from dataclasses import dataclass, field
from pathlib import Path
from typing import Any, Dict, List, Optional, Tuple

import requests
from fastapi import FastAPI, File, Form, HTTPException, UploadFile, WebSocket, WebSocketDisconnect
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


PASS1_ANALYSIS_PROMPT = """You are a senior BattleBots mechanical engineer.
Carefully inspect the uploaded robot photo from scratch. Do NOT map it to any fixed preset!
Write a thorough, concrete mechanical engineering analysis of ONLY what is actually visible in the photo:
1. Overall silhouette & Arena Heavyweight dimensions (width ~1.6-1.9m, height ~0.55-0.80m, length ~2.0-2.35m; front slope, rear height, ground clearance).
2. Chassis & armor breakdown (exact panel shapes, angles, wedges, pontoons, rollcage, vents, fins, wheel guards, axle mounts, fasteners, colors & hex estimates, surface finish — aim for 40+ rich modular parts).
3. Mobility system (exact count, position, diameter, width, axle attachment points connecting each wheel solidly into the chassis, and type of wheels/tracks/skid rollers).
4. Weapon & secondary mechanisms (exact attachment pylon/turret anchored solidly onto the chassis, kinematic degrees of freedom, exact striking reach beyond the front/side hull so the weapon clearly contacts enemy robots before the chassis does, shapes, tooth count, arm curve).
5. Structural connectivity check (confirm zero floating/disconnected blocks: every armor plate, fender, axle, weapon turret, and blade/tooth must physically join its parent structure).
6. Color & accent map (exact primary, secondary, accent hex colors and where each color sits on the robot).

Also include a concise 5-bullet Korean summary at the end starting with "KOREAN_CHECKLIST:".
Be geometrically precise — Pass 2 will turn your exact analysis into a complete 40+ part 3D CAD Blueprint JSON."""


PASS2_BLUEPRINT_PROMPT = """You are a master 3D CAD Blueprint Compiler for BattleBots.
Using BOTH the photo AND the Pass 1 Mechanical Engineering Analysis below, generate a COMPLETE, ZERO-PRESET, HIGH-DETAIL 3D CAD Blueprint JSON!

CRITICAL ENGINEERING RULES (MANDATORY — EVERY ROBOT IS AUDITED BY A 3D CAD VALIDATOR!):
1. MINIMUM 40+ REAL 3D PARTS:
   - DO NOT simplify into 10-20 boring boxes! Build a rich, sleek, realistic 42~68 part industrial BattleBot matching the photo's EXACT geometry, proportions, weapon, wheels, and colors!
   - Remember: a part with "mirrorX": true counts as 2 symmetric parts (left & right). Aim for 24~36 entries in "chassisBlocks" (yielding ~35~50 chassis parts after mirrorX) PLUS 4+ wheels PLUS 10~20 weapon parts -> 45~68 total parts!
   - Include authentic BattleBot engineering details: main sculpted hull, lower skid plate, front sloped armor/wedge, left/right armored pontoons, wheel fenders/guards, heavy axle housings, suspension coils/struts, top deck plates, cooling louver vents, corner bumper gussets, rollcage/ribs, rear exhausts, and accent light strips.
2. ZERO FLOATING / DISCONNECTED BLOCKS (100% STRUCTURAL CONNECTIVITY!):
   - EVERY block in "chassisBlocks[]" MUST physically touch or slightly overlap (by 0.02~0.08m) the main hull or an adjacent connected block. NEVER place any block floating in mid-air!
   - EVERY wheel in "wheels[]" MUST be physically bridged to the chassis side wall by an axle cylinder / suspension strut block.
   - EVERY root weapon joint's "pivot" MUST sit directly on/inside a steel mounting turret, bulkhead, or forward boom attached to the chassis (NEVER floating in empty space!).
   - EVERY part in "weaponJoints[].parts[]" MUST connect continuously back to the joint's local origin [0, 0, 0] (pivot hub -> arm/disc -> outer blades/teeth). NEVER leave teeth or heads floating detached from the arm or disc!
3. COMBAT-EFFECTIVE WEAPON REACH & PROPORTION:
   - The weapon MUST protrude cleanly BEYOND the chassis outer armor & front bumper so it strikes enemy robots BEFORE the chassis collides!
   - Front spinners / drums / saws / lifters / spikes: weapon striking edge must extend at least +0.38m~0.65m ahead of the front chassis wall (to z <= -(chassisLength/2 + 0.38m))!
   - Overhead hammers / hammersaws / crushers: swinging arm length must be >= 1.35m so at full downward swing the striking head reaches >= 0.45m past the front nose and down to enemy hull height (y ≈ 0.0~0.25m)!
   - Full-body / ring spinners: outer teeth radius must exceed chassis & wheel outer radius by >= 0.22m!
   - Weapon parts must stay above the arena floor (y > -maxWheelRadius + 0.05) at rest/spin so they do not dig into the floor.
4. TRUE PARAMETRIC CAD PRIMITIVES (mix 10+ primitive types for crisp industrial realism):
  1. "extrude-polygon": custom 2D vertex polygon extruded in 3D with CNC bevels!
     Fields: "polygon2d": [[u0,v0],[u1,v1],...] (4~12 vertices in local meters, CCW),
             "polygonPlane": "yz" (u=-Z forward, v=+Y up -> BEST for custom side-profile chassis hull, sloped pontoons, custom blades/axes/beaks!) | "xz" (u=X, v=-Z -> BEST for top-view wedges/shields/wings!) | "xy" (u=X, v=Y),
             "extrudeDepth": thickness in meters.
  2. "tube-path": custom 3D curved pipe/arm/rollcage/claw spine!
     Fields: "tubePath": [[x0,y0,z0],[x1,y1,z1],...] (3~6 3D points relative to part position), "tubeRadius": radius in meters (0.02~0.09).
  3. "toothed-disc": custom circular saw blade, flywheel, gear, or 360° toothed spinner!
     Fields: "discRadius": radius (m), "toothCount": 6~24, "toothDepth": 0.04~0.16, "cutoutCount": 0~6, "size": [thickness, diameter, diameter].
  4. Standard industrial CAD primitives (use exact "size": [sx, sy, sz], "position": [x,y,z], "rotation": [rx,ry,rz]):
     "chamfer-octa", "trapezoid-prism", "wedge", "truss-plate", "hex-prism", "helical-coil",
     "capsule-tank", "tapered-cone", "torus-ring", "cylinder", "piston", "blade", "drum-tooth",
     "neon-strip", "vent-grille", "fin-blade", "gear-cog", "ribbed-armor", "armored-dome", "lattice-cage", "chain-belt".

COORDINATE SYSTEM (METERS — MATCH ARENA HEAVYWEIGHT SCALE STRICTLY!):
- Front of robot faces -Z, Rear faces +Z, Up is +Y, Right is +X, Left is -X.
- y = 0 is the MAIN WHEEL AXLE HEIGHT. The arena floor is at y = -maxWheelRadius.
- Keep the lowest chassis skid plate at y = -maxWheelRadius + 0.09 (clears the floor cleanly!).
- REQUIRED FULL-SIZE ARENA SCALE (match our built-in robots so it NEVER looks small!):
  * chassisWidth: 1.60~1.88m (x from -0.92 to +0.92; with outer wheels spanning x = ±1.05~1.22m -> total width ~2.35m)
  * chassisLength: 2.05~2.32m (z from -1.16 to +1.16; with front wedge/weapon reaching z ≈ -1.55m~-1.75m)
  * chassisHeight: 0.55~0.78m
  * Main combat wheels: radius 0.38~0.48m, width 0.28~0.38m
- Every wheel in "wheels[]" is automatically grounded so its bottom touches the arena floor (y = -maxWheelRadius) regardless of its individual radius!

KINEMATIC WEAPON JOINTS ("weaponJoints[]"):
- Build EVERY moving mechanism in the photo with real joints!
- "parentId": "chassis" for root joints, OR another joint's "id" for 2-DOF / 3-DOF compound chains!
  (Example: Overhead Hammersaw -> Joint 1 id="arm" parentId="chassis" motion="swing" axis=[1,0,0] strikeDir=-1 limits=[-0.55,1.55] restAngle=0.7; Joint 2 id="saw" parentId="arm" motion="spin" pivot=[0,0.05,-1.50] axis=[1,0,0] speed=48 with a "toothed-disc" part!)
  (Example: Horizontal Spinner -> Joint 1 id="spinner" parentId="chassis" motion="spin" pivot=[0,0.04,-1.38] axis=[0,1,0] speed=58 with hex hub + long blade bar (length >= 1.5m) + tip teeth, mounted on a forward chassis boom!)
  (Example: Dual Pincers -> Left joint & Right joint both parentId="chassis" motion="swing" axis=[0,1,0] opposite strikeDir!)
  (Example: Multi-weapon -> Add 2+ independent joints!)
- Each joint's "parts[]" coordinates are LOCAL relative to that joint's "pivot"!

RETURN STRICT VALID JSON ONLY (no markdown fences, no commentary):
{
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
    max_tokens: int = 16384,
) -> str:
    if provider == "gemini":
        fallback_models = [
            model,
            "gemini-3-flash-preview",
            "gemini-3.6-flash",
            "gemini-3.5-flash",
            "gemini-3.1-flash-lite-preview",
        ]
        # Deduplicate while preserving priority order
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
        for try_model in candidates_models:
            url = (
                f"https://generativelanguage.googleapis.com/v1beta/models/"
                f"{try_model}:generateContent?key={api_key}"
            )
            try:
                res = requests.post(url, json=payload, timeout=75)
            except requests.RequestException as exc:
                last_err = f"{try_model} 연결/타임아웃 오류: {exc}"
                print(f"[PureCAD] {last_err}", flush=True)
                continue

            if res.status_code in (404, 429, 500, 502, 503, 504):
                last_err = f"{try_model} 오류 ({res.status_code}): {res.text[:200]}"
                continue
            if not res.ok:
                raise HTTPException(
                    status_code=502,
                    detail=f"Gemini API 오류 ({res.status_code}): {res.text[:240]}",
                )

            data = res.json()
            parts = data.get("candidates", [{}])[0].get("content", {}).get("parts", [])
            # Exclude internal thinking tokens ("thought": True) so JSON stays 100% pure!
            answer_parts = [
                p.get("text", "")
                for p in parts
                if isinstance(p, dict) and not p.get("thought") and isinstance(p.get("text"), str)
            ]
            text = "".join(answer_parts).strip()
            if not text:
                # Fallback if all parts lacked text flag
                text = "".join(
                    p.get("text", "") for p in parts if isinstance(p, dict)
                ).strip()
            if text:
                return text
            last_err = f"{try_model}가 빈 응답을 반환했습니다."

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
    return text


def extract_json_object(raw_text: str) -> Dict[str, Any]:
    cleaned = re.sub(r"^```(?:json)?\s*", "", raw_text, flags=re.IGNORECASE)
    cleaned = re.sub(r"\s*```$", "", cleaned).strip()
    start = cleaned.find("{")
    end = cleaned.rfind("}")
    if start < 0 or end <= start:
        raise ValueError(f"JSON 객체를 찾을 수 없습니다: {raw_text[:200]}")
    return json.loads(cleaned[start : end + 1])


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

    t0 = time.time()
    raw_bytes = await image.read()
    try:
        mime_type, image_b64 = prepare_image_b64(raw_bytes)
    except Exception as exc:
        raise HTTPException(status_code=400, detail=f"이미지 디코딩 실패: {exc}")

    user_note = f"\n\nUser instruction / note: {hint_text.strip()}" if hint_text.strip() else ""

    # PASS 1: Pure Visual Engineering Analysis (사진 내용 정밀 정리·분석)
    print(f"[PureCAD] Pass 1 ({provider}:{model}) inspecting photo...", flush=True)
    pass1_report = call_large_vision_ai(
        provider=provider,
        model=model,
        api_key=api_key,
        mime_type=mime_type,
        image_b64=image_b64,
        prompt_text=PASS1_ANALYSIS_PROMPT + user_note,
        json_mode=False,
        max_tokens=6144,
    )
    t1 = time.time()
    print(f"[PureCAD] Pass 1 done in {t1 - t0:.2f}s. Running Pass 2 (Pure 3D CAD Blueprint JSON)...", flush=True)

    # PASS 2: Zero-Preset Parametric 3D CAD Blueprint JSON Generation (도면 → 정밀 도형 + 관절 설계)
    pass2_prompt = (
        f"{PASS2_BLUEPRINT_PROMPT}\n\n"
        f"=== PASS 1 MECHANICAL ENGINEERING ANALYSIS ===\n{pass1_report}\n"
        f"{user_note}\n"
        f"Now output the COMPLETE strict JSON Blueprint:"
    )
    pass2_raw = call_large_vision_ai(
        provider=provider,
        model=model,
        api_key=api_key,
        mime_type=mime_type,
        image_b64=image_b64,
        prompt_text=pass2_prompt,
        json_mode=True,
        max_tokens=16384,
    )

    try:
        blueprint_json = extract_json_object(pass2_raw)
    except Exception as exc:
        raise HTTPException(status_code=502, detail=f"대형 AI 도면 JSON 파싱 실패: {exc}")

    elapsed = round(time.time() - t0, 2)
    print(
        f"[PureCAD] Pass 2 done! Total {elapsed}s | "
        f"chassisBlocks={len(blueprint_json.get('chassisBlocks', []))}, "
        f"wheels={len(blueprint_json.get('wheels', []))}, "
        f"weaponJoints={len(blueprint_json.get('weaponJoints', []))}"
    )

    return {
        "ok": True,
        "provider": provider,
        "model": model,
        "elapsedSec": elapsed,
        "pass1Report": pass1_report,
        "blueprintJson": blueprint_json,
    }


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
    if guest_died:
        room.guest = None
        room.phase = "lobby"

    # Auto-promote remaining guest to host whenever host slot is empty!
    if room.host is None and room.guest is not None:
        promoted = room.guest
        promoted.role = "host"
        promoted.ready = True
        room.host = promoted
        room.guest = None
        room.phase = "lobby"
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
        slot = PlayerSlot(ws=websocket, role="host", ready=True)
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
            msg = await websocket.receive_json()
            slot.last_seen = time.time()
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
                slot.ready = slot.role == "host"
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
                room.phase = "playing"
                room.match_id += 1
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
                if room.host and room.guest:
                    room.phase = "playing"
                    room.match_id += 1
                    await broadcast_chat(
                        room,
                        "시스템",
                        "system",
                        f"재경기 매치 #{room.match_id} 시작!",
                        is_system=True,
                    )
                    rematch_msg = {"type": "rematch", "matchId": room.match_id}
                    await safe_ws_send(room.host.ws, rematch_msg)
                    await safe_ws_send(room.guest.ws, rematch_msg)
                    await broadcast_room_state(room)
                continue

            if mtype == "back_to_lobby":
                room.phase = "lobby"
                if room.host:
                    room.host.ready = True
                if room.guest:
                    room.guest.ready = False
                await broadcast_chat(
                    room,
                    "시스템",
                    "system",
                    "대기실로 복귀했습니다. 차고지에서 로봇과 무장을 바꿀 수 있습니다.",
                    is_system=True,
                )
                await broadcast_room_state(room)
                continue

            # High-frequency real-time gameplay relay (zero mutation overhead!)
            if mtype == "guest_input" and room.guest is slot:
                if room.host:
                    await safe_ws_send(room.host.ws, msg)
                continue

            if mtype == "arena_snapshot" and room.host is slot:
                if room.guest:
                    await safe_ws_send(room.guest.ws, msg)
                continue

    except WebSocketDisconnect:
        pass
    except Exception as exc:
        print(f"[PvP Room {code}] WS error ({slot.role}): {exc}", flush=True)
    finally:
        was_playing = room.phase == "playing"
        departed_name = slot.name
        if room.host is slot:
            room.host = None
            room.phase = "lobby"
            if room.guest is not None:
                # Immediately promote remaining guest to host!
                promoted = room.guest
                promoted.role = "host"
                promoted.ready = True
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
