import React, { useEffect, useRef } from 'react';
import * as THREE from 'three';
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js';
import { RoomEnvironment } from 'three/examples/jsm/environments/RoomEnvironment.js';
import { GroundAlignmentReport, RobotCADBlueprint } from '../cad/types';
import { buildCADRobotMeshes } from '../cad/cadMeshBuilder';

export type ForgeStep = 1 | 2 | 3 | 4 | 5;

interface CADForgePreview3DProps {
  blueprint: RobotCADBlueprint;
  forgeStep: ForgeStep;
  explodedFactor: number;
  weaponTestActive: boolean;
  showColliderBox: boolean;
  onAlignmentReport: (report: GroundAlignmentReport) => void;
  onSwatchesReady: (swatches: { armorPrimary: string; steelMachined: string; accent: string }) => void;
}

/**
 * 5-Step Interactive 3D CAD Workshop Viewport:
 * - Step 1 & 2: Clean Clay CAD Geometry Inspection (shows all 30+ distinct shapes clearly!)
 * - Step 3: Ground Contact Plane & 4-Wheel Alignment Laser Checkers
 * - Step 4: Live Separated Weapon + Telescopic Piston + 4-Wheel Actuation Test
 * - Step 5: Full Photo-Analyzed Procedural PBR Materials + Point Color Accents!
 */
export const CADForgePreview3D: React.FC<CADForgePreview3DProps> = ({
  blueprint,
  forgeStep,
  explodedFactor,
  weaponTestActive,
  showColliderBox,
  onAlignmentReport,
  onSwatchesReady,
}) => {
  const mountRef = useRef<HTMLDivElement>(null);
  const explodedRef = useRef(explodedFactor);
  explodedRef.current = explodedFactor;
  const weaponTestRef = useRef(weaponTestActive);
  weaponTestRef.current = weaponTestActive;
  const onReportRef = useRef(onAlignmentReport);
  onReportRef.current = onAlignmentReport;
  const onSwatchesRef = useRef(onSwatchesReady);
  onSwatchesRef.current = onSwatchesReady;

  const clayPreview = forgeStep === 1 || forgeStep === 2;

  useEffect(() => {
    const container = mountRef.current;
    if (!container) return;

    const scene = new THREE.Scene();
    scene.background = new THREE.Color('#090f1d');

    const camera = new THREE.PerspectiveCamera(
      39,
      container.clientWidth / Math.max(1, container.clientHeight),
      0.1,
      100
    );
    camera.position.set(3.2, 2.25, 3.6);

    const renderer = new THREE.WebGLRenderer({ antialias: true });
    renderer.setSize(container.clientWidth, container.clientHeight);
    renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
    renderer.shadowMap.enabled = true;
    renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    renderer.outputColorSpace = THREE.SRGBColorSpace;
    renderer.toneMapping = THREE.ACESFilmicToneMapping;
    renderer.toneMappingExposure = 1.2;
    container.innerHTML = '';
    container.appendChild(renderer.domElement);

    const pmrem = new THREE.PMREMGenerator(renderer);
    const envTex = pmrem.fromScene(new RoomEnvironment(), 0.04).texture;
    scene.environment = envTex;

    const controls = new OrbitControls(camera, renderer.domElement);
    controls.enableDamping = true;
    controls.mouseButtons = {
      LEFT: THREE.MOUSE.PAN,
      MIDDLE: THREE.MOUSE.DOLLY,
      RIGHT: THREE.MOUSE.ROTATE,
    };
    controls.target.set(0, 0.55, 0);

    scene.add(new THREE.AmbientLight('#ffffff', 0.65));
    scene.add(new THREE.HemisphereLight('#ffffff', '#334155', 0.72));
    const keyLight = new THREE.DirectionalLight('#ffffff', 1.65);
    keyLight.position.set(5, 10, 6);
    keyLight.castShadow = true;
    keyLight.shadow.mapSize.set(1024, 1024);
    scene.add(keyLight);

    // Precision CAD Floor Deck at y = 0.000m
    const floor = new THREE.Mesh(
      new THREE.CylinderGeometry(3.2, 3.4, 0.14, 48),
      new THREE.MeshStandardMaterial({ color: '#111827', metalness: 0.4, roughness: 0.62 })
    );
    floor.position.y = -0.07;
    floor.receiveShadow = true;
    scene.add(floor);

    const grid = new THREE.GridHelper(6, 12, '#334155', '#1e293b');
    grid.position.y = 0.002;
    scene.add(grid);

    const ring = new THREE.Mesh(
      new THREE.RingGeometry(2.75, 2.86, 48),
      new THREE.MeshBasicMaterial({
        color: forgeStep === 3 ? '#22c55e' : blueprint.palette.accent,
        side: THREE.DoubleSide,
      })
    );
    ring.rotation.x = -Math.PI / 2;
    ring.position.y = 0.005;
    scene.add(ring);

    // Front (-Z) Alignment Guide Arrow
    scene.add(
      new THREE.ArrowHelper(
        new THREE.Vector3(0, 0, -1),
        new THREE.Vector3(0, 0.02, -1.65),
        1.1,
        0x22d3ee,
        0.35,
        0.24
      )
    );

    // Build 30+ Shape Modular CAD Robot
    const built = buildCADRobotMeshes(blueprint, { clayPreview });
    scene.add(built.root);
    onReportRef.current(built.alignmentReport);
    onSwatchesRef.current(built.pbr.swatchDataUrls);

    // Step 3 Ground Contact Rings under each of the 4 wheels (visualizes exact y=0.000m contact!)
    if (forgeStep === 3) {
      const wx = blueprint.chassisWidth * 0.5 + blueprint.wheelWidth * 0.54 + blueprint.wheelTrackOffset;
      const wz = blueprint.chassisLength * 0.5 * blueprint.wheelBaseRatio;
      for (const [x, z] of [
        [-wx, -wz],
        [ wx, -wz],
        [-wx,  wz],
        [ wx,  wz],
      ]) {
        const contactMarker = new THREE.Mesh(
          new THREE.RingGeometry(0.18, 0.28, 24),
          new THREE.MeshBasicMaterial({ color: '#22c55e', side: THREE.DoubleSide })
        );
        contactMarker.rotation.x = -Math.PI / 2;
        contactMarker.position.set(x, 0.008, z);
        scene.add(contactMarker);
      }
    }

    if (showColliderBox || forgeStep === 3) {
      const cw = blueprint.chassisWidth + blueprint.wheelWidth * 0.9;
      const ch = blueprint.wheelRadius * 2;
      const cl = blueprint.chassisLength;
      const boxWire = new THREE.LineSegments(
        new THREE.EdgesGeometry(new THREE.BoxGeometry(cw, ch, cl)),
        new THREE.LineBasicMaterial({ color: '#22c55e' })
      );
      boxWire.position.y = blueprint.wheelRadius;
      scene.add(boxWire);

      // Also visualize separated weapon collider wireframe (orange) attached to weaponGroup!
      if (blueprint.weaponType === 'pneumatic-flipper') {
        const flipperDz = blueprint.chassisLength * 0.6;
        const flipperDy = blueprint.chassisHeight * 0.58;
        const armLen = Math.hypot(flipperDz, flipperDy) * blueprint.weaponScale;
        const slopeRad = Math.atan2(flipperDy, flipperDz);
        const armW = blueprint.chassisWidth * 0.43 * blueprint.weaponScale;
        const wWire = new THREE.LineSegments(
          new THREE.EdgesGeometry(new THREE.BoxGeometry(armW, 0.11, armLen + 0.22)),
          new THREE.LineBasicMaterial({ color: '#f97316' })
        );
        wWire.rotation.x = -slopeRad;
        wWire.position.set(
          0,
          -(armLen * 0.5 + 0.11) * Math.sin(slopeRad),
          -(armLen * 0.5 + 0.11) * Math.cos(slopeRad)
        );
        built.weaponGroup.add(wWire);
      }
    }

    const resizeObserver = new ResizeObserver(() => {
      if (!container) return;
      camera.aspect = container.clientWidth / Math.max(1, container.clientHeight);
      camera.updateProjectionMatrix();
      renderer.setSize(container.clientWidth, container.clientHeight);
    });
    resizeObserver.observe(container);

    let rafId = 0;
    let t = 0;
    let wheelAngle = 0;

    const animate = () => {
      rafId = requestAnimationFrame(animate);
      t += 0.016;

      built.setExploded(explodedRef.current);

      const active = weaponTestRef.current && forgeStep >= 4;
      if (blueprint.freeformAssembly && blueprint.weaponType === 'photo-custom-weapon') {
        // Animate ALL open-ended freeform kinematic joints (arbitrary 1-DOF, 2-DOF, 3-DOF chains & multi-weapons!)
        built.updateFreeformJoints(0.016, active, false);
      } else if (blueprint.weaponType === 'horizontal-spinner') {
        built.weaponGroup.rotation.y += active ? 0.34 : 0;
      } else if (blueprint.weaponType === 'fullbody-spinner') {
        built.weaponGroup.rotation.y += active ? 0.36 : 0;
      } else if (blueprint.weaponType === 'vertical-drum') {
        built.weaponGroup.rotation.x += active ? 0.38 : 0;
      } else if (blueprint.weaponType === 'hammersaw' || blueprint.weaponType === 'photo-custom-weapon') {
        // 2-DOF Hammersaw: Arm swings overhead & chops down WHILE circular saw blade spins continuously at tip!
        if (built.weaponTipRotor) {
          built.weaponTipRotor.rotation.x += active ? 0.52 : 0;
        }
        const cycle = t % 2.2;
        const target = active
          ? cycle < 0.75
            ? 0.95
            : cycle < 1.05
            ? 0.95 - ((cycle - 0.75) / 0.3) * 1.4
            : cycle < 1.5
            ? -0.45
            : -0.45 + ((cycle - 1.5) / 0.7) * 1.4
          : 0.75;
        built.weaponGroup.rotation.x += (target - built.weaponGroup.rotation.x) * 0.28;
      } else if (blueprint.weaponType === 'articulated-spinner') {
        if (built.weaponTipRotor) {
          built.weaponTipRotor.rotation.x += active ? 0.5 : 0;
        }
        const target = active ? 0.45 + Math.sin(t * 3.2) * 0.55 : 0.1;
        built.weaponGroup.rotation.x += (target - built.weaponGroup.rotation.x) * 0.22;
      } else if (blueprint.weaponType === 'vertical-saw' || blueprint.weaponType === 'twin-vertical-disc') {
        built.weaponGroup.rotation.x += active ? 0.18 : 0;
      } else if (blueprint.weaponType === 'hydraulic-crusher') {
        const target = active ? 0.2 + Math.sin(t * 3.8) * 0.55 : 0.45;
        built.weaponGroup.rotation.x += (target - built.weaponGroup.rotation.x) * 0.22;
      } else if (blueprint.weaponType === 'lifter-arm') {
        const cycle = t % 2.4;
        const target = active
          ? cycle < 0.8
            ? 0
            : cycle < 1.3
            ? ((cycle - 0.8) / 0.5) * 1.15
            : cycle < 1.8
            ? 1.15
            : (1 - (cycle - 1.8) / 0.6) * 1.15
          : 0;
        built.weaponGroup.rotation.x += (target - built.weaponGroup.rotation.x) * 0.28;
      } else if (blueprint.weaponType === 'flamethrower-wedge') {
        const pulse = active ? 1.0 + Math.sin(t * 28) * 0.16 : 0.65;
        built.weaponGroup.scale.set(1, 1, pulse);
      } else if (blueprint.weaponType === 'ramming-spike') {
        const jab = active ? Math.max(0, Math.sin(t * 7.5)) * 0.48 : 0;
        built.weaponGroup.position.z =
          built.weaponAnchorLocal.z - explodedRef.current * 0.95 - jab;
      } else if (blueprint.weaponType === 'pneumatic-flipper') {
        // Realistic Pneumatic Flipper Cycle:
        // 0.0~0.9s: 100% FLUSH CLOSED (0 rad)
        // 0.9~1.12s: Explosive pneumatic snap open (0 -> 1.10 rad = 63°)
        // 1.12~1.65s: Hold open so twin 2-stage chrome pistons are clearly visible
        // 1.65~2.4s: Smooth hydraulic retract back to 0.0 rad (completely closed!)
        let target = 0;
        if (active) {
          const cycle = t % 2.4;
          if (cycle < 0.9) {
            target = 0;
          } else if (cycle < 1.12) {
            target = ((cycle - 0.9) / 0.22) * 1.1;
          } else if (cycle < 1.65) {
            target = 1.1;
          } else {
            target = (1 - (cycle - 1.65) / 0.75) * 1.1;
          }
        }
        built.weaponGroup.rotation.x += (target - built.weaponGroup.rotation.x) * 0.35;
        built.updateFlipperPistons(built.weaponGroup.rotation.x);
      } else if (blueprint.weaponType === 'overhead-hammer') {
        const target = active ? 0.75 + Math.sin(t * 7.0) * 1.05 : 1.05;
        built.weaponGroup.rotation.x += (target - built.weaponGroup.rotation.x) * 0.2;
      }

      if (active) {
        wheelAngle -= 0.16;
        built.setWheelAngles(wheelAngle, wheelAngle);
      }

      controls.update();
      renderer.render(scene, camera);
    };
    rafId = requestAnimationFrame(animate);

    return () => {
      cancelAnimationFrame(rafId);
      resizeObserver.disconnect();
      built.dispose();
      controls.dispose();
      envTex.dispose();
      pmrem.dispose();
      renderer.dispose();
    };
  }, [blueprint, forgeStep, clayPreview, showColliderBox]);

  return (
    <div
      ref={mountRef}
      className="w-full h-full"
      onContextMenu={(e) => e.preventDefault()}
    />
  );
};
