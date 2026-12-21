import * as THREE from 'three';

export interface BuiltBattleBoxArena {
  group: THREE.Group;
  update: (dt: number, impactFlash?: number) => void;
  dispose: () => void;
}

function createBattleBoxFloorTexture(): THREE.CanvasTexture {
  const size = 1024;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d')!;

  // 1. Dark brushed steel floor base
  ctx.fillStyle = '#18202c';
  ctx.fillRect(0, 0, size, size);

  // Subtle brushed metal streaks
  for (let i = 0; i < 420; i++) {
    const y = Math.random() * size;
    const w = 80 + Math.random() * 260;
    const x = Math.random() * (size - w);
    ctx.fillStyle = i % 2 === 0 ? 'rgba(255,255,255,0.025)' : 'rgba(0,0,0,0.06)';
    ctx.fillRect(x, y, w, 2);
  }

  // 2. Bolted steel deck panel grid (8x8 plates)
  const cells = 8;
  const cellPx = size / cells;
  ctx.strokeStyle = '#0c111a';
  ctx.lineWidth = 3;
  for (let i = 0; i <= cells; i++) {
    const p = i * cellPx;
    ctx.beginPath();
    ctx.moveTo(p, 0);
    ctx.lineTo(p, size);
    ctx.stroke();
    ctx.beginPath();
    ctx.moveTo(0, p);
    ctx.lineTo(size, p);
    ctx.stroke();
  }

  // Panel corner rivets
  ctx.fillStyle = '#334155';
  for (let gx = 0; gx < cells; gx++) {
    for (let gy = 0; gy < cells; gy++) {
      const x0 = gx * cellPx;
      const y0 = gy * cellPx;
      const offs = 10;
      for (const [rx, ry] of [
        [x0 + offs, y0 + offs],
        [x0 + cellPx - offs, y0 + offs],
        [x0 + offs, y0 + cellPx - offs],
        [x0 + cellPx - offs, y0 + cellPx - offs],
      ]) {
        ctx.beginPath();
        ctx.arc(rx, ry, 2.2, 0, Math.PI * 2);
        ctx.fill();
      }
    }
  }

  // 3. Outer yellow/black hazard chevron border
  const borderW = 36;
  ctx.save();
  ctx.beginPath();
  ctx.rect(0, 0, size, borderW);
  ctx.rect(0, size - borderW, size, borderW);
  ctx.rect(0, 0, borderW, size);
  ctx.rect(size - borderW, 0, borderW, size);
  ctx.clip();
  ctx.fillStyle = '#eab308';
  ctx.fillRect(0, 0, size, size);
  ctx.fillStyle = '#111827';
  const step = 32;
  for (let d = -size; d < size * 2; d += step) {
    ctx.beginPath();
    ctx.moveTo(d, 0);
    ctx.lineTo(d + step * 0.5, 0);
    ctx.lineTo(d + step * 0.5 - size, size);
    ctx.lineTo(d - size, size);
    ctx.closePath();
    ctx.fill();
  }
  ctx.restore();

  // Inner border outline
  ctx.strokeStyle = '#facc15';
  ctx.lineWidth = 4;
  ctx.strokeRect(borderW, borderW, size - borderW * 2, size - borderW * 2);

  // 4. Center BattleBox circle & combat crosshairs
  const cx = size / 2;
  const cy = size / 2;

  ctx.strokeStyle = 'rgba(220, 38, 38, 0.85)';
  ctx.lineWidth = 10;
  ctx.beginPath();
  ctx.arc(cx, cy, 220, 0, Math.PI * 2);
  ctx.stroke();

  ctx.strokeStyle = 'rgba(248, 250, 252, 0.22)';
  ctx.lineWidth = 4;
  ctx.beginPath();
  ctx.arc(cx, cy, 150, 0, Math.PI * 2);
  ctx.stroke();

  // Center X / cross lines
  ctx.strokeStyle = 'rgba(255, 255, 255, 0.12)';
  ctx.lineWidth = 3;
  ctx.beginPath();
  ctx.moveTo(cx - 260, cy);
  ctx.lineTo(cx + 260, cy);
  ctx.moveTo(cx, cy - 260);
  ctx.lineTo(cx, cy + 260);
  ctx.stroke();

  // 5. Blue (Player, +Z bottom) and Red (Enemy, -Z top) starting squares
  // Enemy Red Square (-Z)
  ctx.strokeStyle = 'rgba(239, 68, 68, 0.85)';
  ctx.fillStyle = 'rgba(239, 68, 68, 0.14)';
  ctx.lineWidth = 6;
  ctx.fillRect(cx - 90, 175, 180, 140);
  ctx.strokeRect(cx - 90, 175, 180, 140);

  // Player Cyan/Blue Square (+Z)
  ctx.strokeStyle = 'rgba(56, 189, 248, 0.85)';
  ctx.fillStyle = 'rgba(56, 189, 248, 0.14)';
  ctx.fillRect(cx - 90, size - 315, 180, 140);
  ctx.strokeRect(cx - 90, size - 315, 180, 140);

  // 6. 4 Corner Kill-Saw / Hazard Floor Plates (flush visual markers)
  const hazardCoords = [
    [165, 165],
    [size - 165, 165],
    [165, size - 165],
    [size - 165, size - 165],
  ];
  for (const [hx, hy] of hazardCoords) {
    ctx.save();
    ctx.translate(hx, hy);
    ctx.fillStyle = '#1f2937';
    ctx.fillRect(-52, -52, 104, 104);
    ctx.strokeStyle = '#f59e0b';
    ctx.lineWidth = 4;
    ctx.strokeRect(-52, -52, 104, 104);
    // Saw slot lines
    ctx.fillStyle = '#090d14';
    ctx.fillRect(-34, -6, 68, 12);
    ctx.fillRect(-6, -34, 12, 68);
    ctx.restore();
  }

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 8;
  return tex;
}

/**
 * Builds an authentic BattleBots-style BattleBox 3D arena (steel deck, hazard borders,
 * corner steel bumper pillars, Lexan polycarbonate shield walls, stanchions, and overhead light truss).
 * Purely visual — physical floor (±10.5m) & perimeter walls (±10.75m) remain unchanged.
 */
export function buildBattleBoxArena(): BuiltBattleBoxArena {
  const group = new THREE.Group();
  const disposables: { dispose: () => void }[] = [];

  const track = <T extends { dispose: () => void }>(item: T): T => {
    disposables.push(item);
    return item;
  };

  // 1. Textured Steel BattleBox Deck Overlay (flush at y = 0.008m)
  const floorTex = track(createBattleBoxFloorTexture());
  const deckMat = track(
    new THREE.MeshStandardMaterial({
      map: floorTex,
      metalness: 0.42,
      roughness: 0.56,
    })
  );
  const deckGeo = track(new THREE.PlaneGeometry(21, 21));
  const deckMesh = new THREE.Mesh(deckGeo, deckMat);
  deckMesh.rotation.x = -Math.PI / 2;
  deckMesh.position.y = 0.008;
  deckMesh.receiveShadow = true;
  group.add(deckMesh);

  // Outer arena apron (dark industrial stage floor around BattleBox)
  const apronGeo = track(new THREE.RingGeometry(14.8, 34, 4));
  const apronMat = track(
    new THREE.MeshStandardMaterial({
      color: '#070b14',
      metalness: 0.2,
      roughness: 0.9,
      side: THREE.DoubleSide,
    })
  );
  const apronMesh = new THREE.Mesh(apronGeo, apronMat);
  apronMesh.rotation.x = -Math.PI / 2;
  apronMesh.rotation.z = Math.PI / 4;
  apronMesh.position.y = -0.05;
  group.add(apronMesh);

  // Shared materials for steel frame, hazard accents, LED strips, and Lexan walls
  const darkSteelMat = track(
    new THREE.MeshStandardMaterial({ color: '#1e293b', metalness: 0.78, roughness: 0.34 })
  );
  const brightSteelMat = track(
    new THREE.MeshStandardMaterial({ color: '#64748b', metalness: 0.85, roughness: 0.26 })
  );
  const hazardYellowMat = track(
    new THREE.MeshStandardMaterial({ color: '#eab308', metalness: 0.35, roughness: 0.45 })
  );
  const redBeaconMat = track(
    new THREE.MeshStandardMaterial({
      color: '#ef4444',
      emissive: '#dc2626',
      emissiveIntensity: 1.4,
      roughness: 0.3,
    })
  );
  const blueBeaconMat = track(
    new THREE.MeshStandardMaterial({
      color: '#38bdf8',
      emissive: '#0284c7',
      emissiveIntensity: 1.4,
      roughness: 0.3,
    })
  );
  const arenaLightStripMat = track(
    new THREE.MeshStandardMaterial({
      color: '#f8fafc',
      emissive: '#bae6fd',
      emissiveIntensity: 1.2,
      roughness: 0.2,
    })
  );
  const lexanMat = track(
    new THREE.MeshPhysicalMaterial({
      color: '#93c5fd',
      transparent: true,
      opacity: 0.13,
      roughness: 0.08,
      metalness: 0.1,
      reflectivity: 0.7,
      depthWrite: false,
      side: THREE.DoubleSide,
    })
  );

  const half = 10.62;
  const wallHeight = 2.6;

  // 2. 4 Heavy Corner Steel Pillars with Hazard Collars & Corner Beacons
  const pillarGeo = track(new THREE.BoxGeometry(0.65, wallHeight + 0.5, 0.65));
  const collarGeo = track(new THREE.BoxGeometry(0.72, 0.24, 0.72));
  const beaconGeo = track(new THREE.CylinderGeometry(0.14, 0.14, 0.22, 12));

  const corners: [number, number, boolean][] = [
    [-half, -half, false],
    [half, -half, false],
    [-half, half, true],
    [half, half, true],
  ];
  for (const [cx, cz, isPlayerSide] of corners) {
    const pillar = new THREE.Mesh(pillarGeo, darkSteelMat);
    pillar.position.set(cx, (wallHeight + 0.5) * 0.5, cz);
    pillar.castShadow = true;
    group.add(pillar);

    const collar = new THREE.Mesh(collarGeo, hazardYellowMat);
    collar.position.set(cx, 0.55, cz);
    group.add(collar);

    const beacon = new THREE.Mesh(beaconGeo, isPlayerSide ? blueBeaconMat : redBeaconMat);
    beacon.position.set(cx, wallHeight + 0.62, cz);
    group.add(beacon);
  }

  // 3. Perimeter Lexan Shield Walls, Steel Stanchions, Lower Steel Rail & Upper Frame Rail
  const lexanGeo = track(new THREE.PlaneGeometry(half * 2, wallHeight - 0.55));
  const topRailGeo = track(new THREE.BoxGeometry(half * 2, 0.22, 0.26));
  const lowRailGeo = track(new THREE.BoxGeometry(half * 2, 0.18, 0.34));
  const ledRailGeo = track(new THREE.BoxGeometry(half * 1.9, 0.06, 0.06));
  const stanchionGeo = track(new THREE.BoxGeometry(0.2, wallHeight, 0.24));

  const sides: { pos: [number, number]; rotY: number; isPlayerSide: boolean }[] = [
    { pos: [0, -half], rotY: 0, isPlayerSide: false },
    { pos: [0, half], rotY: Math.PI, isPlayerSide: true },
    { pos: [-half, 0], rotY: Math.PI / 2, isPlayerSide: false },
    { pos: [half, 0], rotY: -Math.PI / 2, isPlayerSide: false },
  ];

  for (const s of sides) {
    const sideGroup = new THREE.Group();
    sideGroup.position.set(s.pos[0], 0, s.pos[1]);
    sideGroup.rotation.y = s.rotY;

    // Transparent Lexan Shield
    const lexan = new THREE.Mesh(lexanGeo, lexanMat);
    lexan.position.set(0, 0.55 + (wallHeight - 0.55) * 0.5, 0);
    sideGroup.add(lexan);

    // Lower Steel Bumper Trim & Top Cage Header Beam
    const lowRail = new THREE.Mesh(lowRailGeo, brightSteelMat);
    lowRail.position.set(0, 0.62, 0);
    sideGroup.add(lowRail);

    const topRail = new THREE.Mesh(topRailGeo, darkSteelMat);
    topRail.position.set(0, wallHeight, 0);
    sideGroup.add(topRail);

    // Glowing arena strip along inner perimeter wall
    const ledStrip = new THREE.Mesh(
      ledRailGeo,
      s.isPlayerSide ? blueBeaconMat : redBeaconMat
    );
    ledStrip.position.set(0, 0.74, 0.16);
    sideGroup.add(ledStrip);

    // Vertical Cage Stanchions
    for (const sx of [-7.0, -3.5, 0, 3.5, 7.0]) {
      const post = new THREE.Mesh(stanchionGeo, darkSteelMat);
      post.position.set(sx, wallHeight * 0.5, 0);
      sideGroup.add(post);
    }

    group.add(sideGroup);
  }

  // 4. Overhead BattleBox Lighting Truss Frame (high at y = 8.4m so camera never clips)
  const trussBeamGeo = track(new THREE.BoxGeometry(half * 2 + 0.6, 0.3, 0.3));
  const lightBarGeo = track(new THREE.BoxGeometry(5.5, 0.12, 0.28));
  for (const z of [-half, half]) {
    const beam = new THREE.Mesh(trussBeamGeo, darkSteelMat);
    beam.position.set(0, 8.4, z);
    group.add(beam);

    const bar = new THREE.Mesh(lightBarGeo, arenaLightStripMat);
    bar.position.set(0, 8.2, z);
    group.add(bar);
  }
  for (const x of [-half, half]) {
    const beam = new THREE.Mesh(trussBeamGeo, darkSteelMat);
    beam.rotation.y = Math.PI / 2;
    beam.position.set(x, 8.4, 0);
    group.add(beam);
  }

  // 5. Animated 4-Corner Kill-Saw Blades + Hazard Glow Rings
  const sawDiscs: THREE.Mesh[] = [];
  const sawGeo = track(new THREE.CylinderGeometry(0.62, 0.62, 0.04, 16));
  const sawHubGeo = track(new THREE.CylinderGeometry(0.14, 0.14, 0.07, 8));
  const sawRingGeo = track(new THREE.RingGeometry(0.68, 0.78, 24));
  const sawRingMat = track(
    new THREE.MeshBasicMaterial({ color: '#f59e0b', side: THREE.DoubleSide, transparent: true, opacity: 0.75 })
  );
  for (const [kx, kz] of [
    [-7.1, -7.1],
    [7.1, -7.1],
    [-7.1, 7.1],
    [7.1, 7.1],
  ]) {
    const saw = new THREE.Mesh(sawGeo, brightSteelMat);
    saw.position.set(kx, 0.025, kz);
    group.add(saw);
    sawDiscs.push(saw);

    const hub = new THREE.Mesh(sawHubGeo, hazardYellowMat);
    hub.position.set(kx, 0.03, kz);
    group.add(hub);

    const hRing = new THREE.Mesh(sawRingGeo, sawRingMat);
    hRing.rotation.x = -Math.PI / 2;
    hRing.position.set(kx, 0.014, kz);
    group.add(hRing);
  }

  // 6. Tiered Stadium Bleachers & Twinkling Arena Crowd Lights (batched via 2 InstancedMeshes -> 2 draw calls!)
  const bleacherMat = track(
    new THREE.MeshStandardMaterial({ color: '#0b1120', metalness: 0.3, roughness: 0.85 })
  );
  const crowdGeo = track(new THREE.BoxGeometry(0.18, 0.18, 0.18));
  const crowdMat = track(
    new THREE.MeshBasicMaterial({
      color: '#ffffff',
      transparent: true,
      opacity: 0.65,
    })
  );
  const crowdPalette = ['#38bdf8', '#f43f5e', '#facc15', '#a855f7', '#e2e8f0'].map(
    (c) => new THREE.Color(c)
  );
  const bleacherGeo = track(new THREE.BoxGeometry(28, 1.4, 2.6));

  const sidesMeta: [number, number, number][] = [
    [0, -15.5, 0],
    [0, 15.5, Math.PI],
    [-15.5, 0, Math.PI / 2],
    [15.5, 0, -Math.PI / 2],
  ];
  const bleacherInst = new THREE.InstancedMesh(bleacherGeo, bleacherMat, 12);
  const crowdTransforms: { mat: THREE.Matrix4; color: THREE.Color }[] = [];
  const tmpM = new THREE.Matrix4();
  const tmpSideM = new THREE.Matrix4();
  const tmpLocalM = new THREE.Matrix4();
  let bIdx = 0;

  for (const [bx, bz, rot] of sidesMeta) {
    tmpSideM.makeRotationY(rot);
    tmpSideM.setPosition(bx, 0, bz);
    for (let tier = 0; tier < 3; tier++) {
      tmpLocalM.makeTranslation(0, 0.7 + tier * 1.15, -tier * 2.2);
      tmpM.multiplyMatrices(tmpSideM, tmpLocalM);
      bleacherInst.setMatrixAt(bIdx++, tmpM);

      for (let ci = -11; ci <= 11; ci += 1.8) {
        if (Math.sin(ci * 12.7 + tier * 5.3) > 0.2) {
          tmpLocalM.makeTranslation(ci, 1.55 + tier * 1.15, -tier * 2.2 + 0.5);
          const worldM = new THREE.Matrix4().multiplyMatrices(tmpSideM, tmpLocalM);
          crowdTransforms.push({
            mat: worldM,
            color: crowdPalette[Math.abs(Math.round(ci + tier)) % crowdPalette.length],
          });
        }
      }
    }
  }
  bleacherInst.instanceMatrix.needsUpdate = true;
  group.add(bleacherInst);

  if (crowdTransforms.length > 0) {
    const crowdInst = new THREE.InstancedMesh(crowdGeo, crowdMat, crowdTransforms.length);
    for (let i = 0; i < crowdTransforms.length; i++) {
      crowdInst.setMatrixAt(i, crowdTransforms[i].mat);
      crowdInst.setColorAt(i, crowdTransforms[i].color);
    }
    crowdInst.instanceMatrix.needsUpdate = true;
    if (crowdInst.instanceColor) crowdInst.instanceColor.needsUpdate = true;
    group.add(crowdInst);
  }

  // 7. Sweeping Overhead Arena Spotlight Beams (translucent cones from truss)
  const spotConeGeo = track(new THREE.ConeGeometry(3.8, 9.2, 24, 1, true));
  const spotConeMat = track(
    new THREE.MeshBasicMaterial({
      color: '#bae6fd',
      transparent: true,
      opacity: 0.045,
      side: THREE.DoubleSide,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
    })
  );
  const spotPivotA = new THREE.Group();
  spotPivotA.position.set(-6, 8.2, -6);
  const coneA = new THREE.Mesh(spotConeGeo, spotConeMat);
  coneA.position.y = -4.6;
  spotPivotA.add(coneA);
  group.add(spotPivotA);

  const spotPivotB = new THREE.Group();
  spotPivotB.position.set(6, 8.2, 6);
  const coneB = new THREE.Mesh(spotConeGeo, spotConeMat);
  coneB.position.y = -4.6;
  spotPivotB.add(coneB);
  group.add(spotPivotB);

  let animTime = 0;

  return {
    group,
    update: (dt: number, impactFlash = 0) => {
      animTime += dt;
      // Spin 4 corner Kill-Saws continuously
      for (let i = 0; i < sawDiscs.length; i++) {
        sawDiscs[i].rotation.y += (i % 2 === 0 ? 1 : -1) * 14 * dt;
      }
      // Pulse beacons & LED rails (intensifies on heavy impacts!)
      const pulse = 1.15 + Math.sin(animTime * 4.2) * 0.35 + impactFlash * 1.8;
      redBeaconMat.emissiveIntensity = pulse;
      blueBeaconMat.emissiveIntensity = pulse;
      arenaLightStripMat.emissiveIntensity = 1.1 + impactFlash * 0.9;
      sawRingMat.opacity = 0.55 + Math.sin(animTime * 6.0) * 0.25;

      // Gently sweep overhead stadium spotlights
      spotPivotA.rotation.z = Math.sin(animTime * 0.55) * 0.28;
      spotPivotA.rotation.x = Math.cos(animTime * 0.42) * 0.22;
      spotPivotB.rotation.z = -Math.sin(animTime * 0.48) * 0.28;
      spotPivotB.rotation.x = -Math.cos(animTime * 0.38) * 0.22;
    },
    dispose: () => {
      for (const d of disposables) {
        d.dispose();
      }
    },
  };
}
