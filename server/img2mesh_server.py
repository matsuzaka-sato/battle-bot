import io
import os
import sys
import time
import uuid
from pathlib import Path
from typing import Optional

import numpy as np
import torch
import trimesh
from fastapi import FastAPI, File, Form, HTTPException, UploadFile
from fastapi.middleware.cors import CORSMiddleware
from PIL import Image

# Add cloned TripoSR repository to sys.path
SERVER_DIR = Path(__file__).resolve().parent
PROJECT_ROOT = SERVER_DIR.parent
TRIPOSR_DIR = SERVER_DIR / "TripoSR"
OUTPUT_DIR = PROJECT_ROOT / "public" / "generated-models"
OUTPUT_DIR.mkdir(parents=True, exist_ok=True)

if str(TRIPOSR_DIR) not in sys.path:
    sys.path.insert(0, str(TRIPOSR_DIR))

from tsr.system import TSR  # noqa: E402
from tsr.utils import remove_background, resize_foreground  # noqa: E402

try:
    import rembg
    REMBG_SESSION = rembg.new_session()
except Exception:
    rembg = None
    REMBG_SESSION = None


app = FastAPI(title="BattleBot Local TripoSR RTX 4060 Image-to-3D Server")
app.add_middleware(
    CORSMiddleware,
    allow_origins=["*"],
    allow_methods=["*"],
    allow_headers=["*"],
)

DEVICE = "cuda:0" if torch.cuda.is_available() else "cpu"
MODEL: Optional[TSR] = None


def get_model() -> TSR:
    global MODEL
    if MODEL is None:
        print(f"[TripoSR] Loading stabilityai/TripoSR onto {DEVICE}...")
        t0 = time.time()
        model = TSR.from_pretrained(
            "stabilityai/TripoSR",
            config_name="config.yaml",
            weight_name="model.ckpt",
        )
        model.renderer.set_chunk_size(8192)
        model.to(DEVICE)
        MODEL = model
        print(f"[TripoSR] Model ready on {DEVICE} in {time.time() - t0:.2f}s!")
    return MODEL


def smart_remove_background(img: Image.Image) -> Image.Image:
    """
    Cleanly segments the robot from its background.
    Uses rembg if available (best for arbitrary photos), with fast corner-color fallback.
    """
    rgba = img.convert("RGBA")
    arr = np.array(rgba)

    # If image already has meaningful transparency, preserve it
    if arr[..., 3].min() < 200:
        return rgba

    # Check if background is already near-solid white (like our studio AI concept arts)
    corners = np.array([arr[0, 0, :3], arr[0, -1, :3], arr[-1, 0, :3], arr[-1, -1, :3]], dtype=np.float32)
    corner_std = corners.std(axis=0).mean()
    corner_mean = corners.mean(axis=0)

    if rembg is not None and REMBG_SESSION is not None:
        try:
            return remove_background(img.convert("RGB"), REMBG_SESSION)
        except Exception:
            pass

    # Fallback: color distance from uniform background
    if corner_std < 25.0:
        rgb = arr[..., :3].astype(np.float32)
        dist = np.linalg.norm(rgb - corner_mean, axis=-1)
        alpha = np.clip((dist - 22.0) * (255.0 / 28.0), 0, 255).astype(np.uint8)
        arr[..., 3] = alpha
        return Image.fromarray(arr, mode="RGBA")

    return rgba


def auto_level_and_align_mesh(mesh: trimesh.Trimesh) -> trimesh.Trimesh:
    """
    Automatically fixes diagonal/tilted TripoSR meshes generated from elevated 3/4 photos:
    1. Uses trimesh.poses.compute_stable_poses() to find the flattest upright resting plane
       so all 4 wheels sit flush on y = 0!
    2. Uses 2D XZ PCA on vertices so the robot's major axis is aligned cleanly straight (not diagonal!).
    3. Centers X/Z, places minY = 0, and scales largest horizontal span to 2.6m.
    """
    try:
        transforms, probs = trimesh.poses.compute_stable_poses(mesh, n_samples=1)
        z_to_y = trimesh.transformations.rotation_matrix(-np.pi / 2.0, [1, 0, 0])
        best_T = None
        best_score = -1.0
        for T, p in zip(transforms[:12], probs[:12]):
            T_yup = z_to_y @ T
            up_dot = float(T_yup[1, 1])
            if up_dot > 0.25:
                score = float(p) * (up_dot ** 1.5)
                if score > best_score:
                    best_score = score
                    best_T = T_yup
        if best_T is not None:
            mesh.apply_transform(best_T)
    except Exception as exc:
        print(f"[TripoSR] Stable pose leveling skipped: {exc}")

    # Align horizontal XZ principal axis so the bot faces straight instead of diagonally
    try:
        pts_xz = mesh.vertices[:, [0, 2]]
        pts_xz = pts_xz - pts_xz.mean(axis=0)
        cov = np.cov(pts_xz.T)
        _eigvals, eigvecs = np.linalg.eigh(cov)
        major = eigvecs[:, 1]  # longest horizontal axis -> align with Z
        angle = float(np.arctan2(major[0], major[1]))
        rot_y = trimesh.transformations.rotation_matrix(-angle, [0, 1, 0])
        mesh.apply_transform(rot_y)
    except Exception as exc:
        print(f"[TripoSR] XZ PCA alignment skipped: {exc}")

    # Center horizontally, place bottom flush at y = 0, scale largest horizontal span = 2.6m
    bounds = mesh.bounds
    size = bounds[1] - bounds[0]
    center = (bounds[0] + bounds[1]) * 0.5
    mesh.apply_translation([-center[0], -bounds[0][1], -center[2]])

    max_horiz = max(float(size[0]), float(size[2]), 1e-4)
    scale = 2.6 / max_horiz
    mesh.apply_scale(scale)

    # Re-clamp exact bottom to y = 0 after scaling
    b2 = mesh.bounds
    c2 = (b2[0] + b2[1]) * 0.5
    mesh.apply_translation([-c2[0], -b2[0][1], -c2[2]])
    return mesh


def reconstruct_pil_to_glb(
    img: Image.Image,
    out_path: Path,
    resolution: int = 256,
    foreground_ratio: float = 0.85,
) -> dict:
    t0 = time.time()
    model = get_model()

    # 1. Segment foreground & pad to clean square on neutral gray (TripoSR training distribution)
    fg = smart_remove_background(img)
    fg = resize_foreground(fg, foreground_ratio)
    arr = np.array(fg).astype(np.float32) / 255.0
    rgb = arr[:, :, :3] * arr[:, :, 3:4] + (1.0 - arr[:, :, 3:4]) * 0.5
    prepared = Image.fromarray((rgb * 255.0).astype(np.uint8))

    # 2. Neural 3D Triplane Reconstruction on RTX 4060 CUDA
    with torch.no_grad():
        scene_codes = model([prepared], device=DEVICE)
        meshes = model.extract_mesh(
            scene_codes,
            has_vertex_color=True,
            resolution=resolution,
        )

    mesh: trimesh.Trimesh = meshes[0]

    # 3. Initial Z-up -> Y-up transform, then automatic Stable-Pose Ground Leveling & XZ Straight Alignment!
    rot_x = trimesh.transformations.rotation_matrix(-np.pi / 2.0, [1, 0, 0])
    mesh.apply_transform(rot_x)
    mesh = auto_level_and_align_mesh(mesh)

    # Enhance TripoSR vertex colors (sRGB gamma lift + saturation boost so PBR renders true vivid colors!)
    if mesh.visual.vertex_colors is not None:
        vc = np.asarray(mesh.visual.vertex_colors).astype(np.float32)
        if vc.max() > 1.05:
            vc[:, :3] = vc[:, :3] / 255.0
        rgb = np.clip(vc[:, :3], 0.0, 1.0)
        # Gamma lift brings dark linear TripoSR colors into vivid sRGB range
        rgb = np.power(rgb, 1.0 / 1.75)
        # Boost saturation slightly so neon cyan / crimson / yellow pop cleanly
        lum = (rgb[:, 0:1] * 0.299 + rgb[:, 1:2] * 0.587 + rgb[:, 2:3] * 0.114)
        rgb = np.clip(lum + (rgb - lum) * 1.35 + 0.03, 0.0, 1.0)
        vc_u8 = np.zeros((rgb.shape[0], 4), dtype=np.uint8)
        vc_u8[:, :3] = np.clip(rgb * 255.0, 0, 255).astype(np.uint8)
        vc_u8[:, 3] = 255
        mesh.visual = trimesh.visual.ColorVisuals(mesh=mesh, vertex_colors=vc_u8)

    # Ensure smooth outward vertex normals are computed
    _ = mesh.vertex_normals

    # Export .glb
    mesh.export(str(out_path))
    final_size = mesh.bounds[1] - mesh.bounds[0]
    elapsed = time.time() - t0

    return {
        "glbUrl": f"/generated-models/{out_path.name}",
        "vertices": int(len(mesh.vertices)),
        "faces": int(len(mesh.faces)),
        "size": [
            round(float(final_size[0]), 3),
            round(float(final_size[1]), 3),
            round(float(final_size[2]), 3),
        ],
        "elapsedSec": round(elapsed, 2),
        "device": DEVICE,
    }


@app.get("/api/health")
def health():
    gpu_name = torch.cuda.get_device_name(0) if torch.cuda.is_available() else "CPU"
    vram_gb = (
        round(torch.cuda.get_device_properties(0).total_memory / (1024**3), 1)
        if torch.cuda.is_available()
        else 0
    )
    return {
        "status": "ok",
        "device": DEVICE,
        "gpu": gpu_name,
        "vramGb": vram_gb,
        "modelLoaded": MODEL is not None,
        "rembgReady": REMBG_SESSION is not None,
    }


@app.post("/api/image-to-3d")
async def api_image_to_3d(
    image: UploadFile = File(...),
    resolution: int = Form(256),
    name: str = Form("robot"),
):
    try:
        raw = await image.read()
        pil_img = Image.open(io.BytesIO(raw))
    except Exception as exc:
        raise HTTPException(status_code=400, detail=f"Invalid image file: {exc}")

    res_clamped = max(128, min(320, int(resolution)))
    safe_name = "".join(c for c in name.lower() if c.isalnum() or c in "-_")[:24] or "bot"
    out_file = OUTPUT_DIR / f"{safe_name}-{uuid.uuid4().hex[:8]}.glb"

    try:
        result = reconstruct_pil_to_glb(pil_img, out_file, resolution=res_clamped)
        return result
    except Exception as exc:
        raise HTTPException(status_code=500, detail=f"TripoSR reconstruction failed: {exc}")


if __name__ == "__main__":
    import uvicorn

    # Preload model at startup so first user click is instant (~2-4s)
    get_model()
    uvicorn.run(app, host="127.0.0.1", port=8000)
