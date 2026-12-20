"""
Pre-generates genuine TripoSR 3D .glb meshes on the local RTX 4060 GPU
for all 3 built-in AI BattleBot concept arts.
"""
from pathlib import Path
from PIL import Image
from img2mesh_server import PROJECT_ROOT, OUTPUT_DIR, reconstruct_pil_to_glb

PRESETS = [
    ("obsidian-reaper.jpg", "obsidian-reaper.glb"),
    ("solar-minotaur.jpg", "solar-minotaur.glb"),
    ("apex-flipper.jpg", "apex-flipper.glb"),
]

def main():
    src_dir = PROJECT_ROOT / "public" / "ai-robots"
    for src_name, out_name in PRESETS:
        src_path = src_dir / src_name
        out_path = OUTPUT_DIR / out_name
        print(f"\n[Prebake] Reconstructing {src_name} -> {out_name} ...")
        img = Image.open(src_path)
        info = reconstruct_pil_to_glb(img, out_path, resolution=256)
        print(f"[Prebake] DONE: {info}")

if __name__ == "__main__":
    main()
