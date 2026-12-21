import React, { useEffect, useRef } from 'react';
import * as THREE from 'three';
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js';
import { RoomEnvironment } from 'three/examples/jsm/environments/RoomEnvironment.js';
import { BotBlueprint } from '../ai3d/types';
import { buildReconstructedChassisGroup } from '../ai3d/meshBuilder';

interface BlueprintPreview3DProps {
  blueprint: BotBlueprint | null;
  showColliderBox?: boolean;
  autoRotate?: boolean;
}

/**
 * Interactive 360-degree studio turntable displaying the REAL TripoSR neural-reconstructed .glb mesh
 * with procedural RoomEnvironment IBL reflections and a clear Forward (-Z) alignment arrow!
 */
export const BlueprintPreview3D: React.FC<BlueprintPreview3DProps> = ({
  blueprint,
  showColliderBox = false,
  autoRotate = false,
}) => {
  const mountRef = useRef<HTMLDivElement>(null);
  const autoRotateRef = useRef(autoRotate);
  autoRotateRef.current = autoRotate;

  useEffect(() => {
    const container = mountRef.current;
    if (!container) return;

    const scene = new THREE.Scene();
    scene.background = new THREE.Color('#0c1220');

    const camera = new THREE.PerspectiveCamera(
      38,
      container.clientWidth / Math.max(1, container.clientHeight),
      0.1,
      100
    );
    camera.position.set(3.2, 2.4, 4.2);

    const renderer = new THREE.WebGLRenderer({ antialias: true });
    renderer.setSize(container.clientWidth, container.clientHeight);
    renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
    renderer.shadowMap.enabled = true;
    renderer.outputColorSpace = THREE.SRGBColorSpace;
    renderer.toneMapping = THREE.ACESFilmicToneMapping;
    renderer.toneMappingExposure = 1.25;
    container.innerHTML = '';
    container.appendChild(renderer.domElement);

    // Local procedural Studio IBL (zero network dependency -> makes dark armor & neon colors pop!)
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
    controls.target.set(0, 0.75, 0);

    // 3-Point Studio Lighting
    scene.add(new THREE.AmbientLight('#ffffff', 0.9));
    scene.add(new THREE.HemisphereLight('#ffffff', '#475569', 0.85));
    const keyLight = new THREE.DirectionalLight('#ffffff', 1.6);
    keyLight.position.set(5, 10, 6);
    keyLight.castShadow = true;
    scene.add(keyLight);

    const rimLight = new THREE.DirectionalLight('#bae6fd', 0.9);
    rimLight.position.set(-6, 5, -6);
    scene.add(rimLight);

    // Studio Turntable Pedestal
    const pedestal = new THREE.Mesh(
      new THREE.CylinderGeometry(2.4, 2.6, 0.14, 48),
      new THREE.MeshStandardMaterial({ color: '#1e293b', metalness: 0.45, roughness: 0.45 })
    );
    pedestal.position.y = -0.07;
    pedestal.receiveShadow = true;
    scene.add(pedestal);

    const ring = new THREE.Mesh(
      new THREE.RingGeometry(2.26, 2.36, 48),
      new THREE.MeshBasicMaterial({
        color: blueprint?.accentColor ?? '#06b6d4',
        side: THREE.DoubleSide,
      })
    );
    ring.rotation.x = -Math.PI / 2;
    ring.position.y = 0.01;
    scene.add(ring);

    // Forward Direction Guide Arrow pointing along -Z (drive forward direction!)
    const arrow = new THREE.ArrowHelper(
      new THREE.Vector3(0, 0, -1),
      new THREE.Vector3(0, 0.04, 0),
      2.6,
      0x22d3ee,
      0.55,
      0.38
    );
    scene.add(arrow);

    const botRoot = new THREE.Group();
    if (blueprint?.glbUrl) {
      const glbGroup = buildReconstructedChassisGroup(blueprint, {
        centerVertically: false,
        onLoaded: (size) => {
          if (showColliderBox) {
            const boxGeo = new THREE.BoxGeometry(size.x, size.y, size.z);
            const wire = new THREE.LineSegments(
              new THREE.EdgesGeometry(boxGeo),
              new THREE.LineBasicMaterial({ color: '#22c55e' })
            );
            wire.position.y = size.y / 2;
            botRoot.add(wire);
          }
        },
      });
      botRoot.add(glbGroup);
      scene.add(botRoot);
    }

    const resizeObserver = new ResizeObserver(() => {
      if (!container) return;
      camera.aspect = container.clientWidth / Math.max(1, container.clientHeight);
      camera.updateProjectionMatrix();
      renderer.setSize(container.clientWidth, container.clientHeight);
    });
    resizeObserver.observe(container);

    let rafId = 0;
    const animate = () => {
      rafId = requestAnimationFrame(animate);
      if (autoRotateRef.current) {
        botRoot.rotation.y += 0.008;
      }
      controls.update();
      renderer.render(scene, camera);
    };
    rafId = requestAnimationFrame(animate);

    return () => {
      cancelAnimationFrame(rafId);
      resizeObserver.disconnect();
      controls.dispose();
      envTex.dispose();
      pmrem.dispose();
      renderer.dispose();
    };
  }, [blueprint, showColliderBox]);

  return (
    <div
      ref={mountRef}
      className="w-full h-full"
      onContextMenu={(e) => e.preventDefault()}
    />
  );
};
