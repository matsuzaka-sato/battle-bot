import React from 'react';
import { FreeformWeaponJointSpec, RobotCADBlueprint, ScratchBlockSpec } from '../cad/types';

interface BlueprintDiagram2DProps {
  blueprint: RobotCADBlueprint;
  /** Render enlarged full-sheet engineering blueprint for Step 1 */
  large?: boolean;
}

function resolveJointWorldPivot(
  joint: FreeformWeaponJointSpec,
  allJoints: FreeformWeaponJointSpec[]
): [number, number, number] {
  let px = joint.pivot[0];
  let py = joint.pivot[1];
  let pz = joint.pivot[2];
  let curParent = joint.parentId;
  let guard = 0;
  while (curParent && guard < 8) {
    const parent = allJoints.find((j) => j.id === curParent);
    if (!parent) break;
    px += parent.pivot[0];
    py += parent.pivot[1];
    pz += parent.pivot[2];
    curParent = parent.parentId;
    guard++;
  }
  return [px, py, pz];
}

function renderParametricBlock2D(
  part: ScratchBlockSpec,
  origin: [number, number, number],
  view: 'top' | 'side',
  cx: number,
  cy: number,
  s: number,
  strokeColor: string,
  fillColor: string,
  key: string
) {
  const ox = origin[0] + part.position[0];
  const oy = origin[1] + part.position[1];
  const oz = origin[2] + part.position[2];

  if (part.primitive === 'tube-path' && part.tubePath && part.tubePath.length >= 2) {
    const pts = part.tubePath
      .map(([tx, ty, tz]) => {
        const wx = ox + tx;
        const wy = oy + ty;
        const wz = oz + tz;
        return view === 'top'
          ? `${(cx + wx * s).toFixed(1)},${(cy + wz * s).toFixed(1)}`
          : `${(cx + wz * s).toFixed(1)},${(cy - wy * s).toFixed(1)}`;
      })
      .join(' ');
    return (
      <polyline
        key={key}
        points={pts}
        fill="none"
        stroke={strokeColor}
        strokeWidth={Math.max(1.4, (part.tubeRadius ?? 0.04) * s * 1.6)}
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    );
  }

  if (part.primitive === 'extrude-polygon' && part.polygon2d && part.polygon2d.length >= 3) {
    const plane = part.polygonPlane ?? 'yz';
    if (view === 'side' && plane === 'yz') {
      const pts = part.polygon2d
        .map(([u, v]) => `${(cx + (oz + u) * s).toFixed(1)},${(cy - (oy + v) * s).toFixed(1)}`)
        .join(' ');
      return (
        <polygon key={key} points={pts} fill={fillColor} stroke={strokeColor} strokeWidth="1.2" />
      );
    }
    if (view === 'top' && plane === 'xz') {
      const pts = part.polygon2d
        .map(([u, v]) => `${(cx + (ox + u) * s).toFixed(1)},${(cy + (oz + v) * s).toFixed(1)}`)
        .join(' ');
      return (
        <polygon key={key} points={pts} fill={fillColor} stroke={strokeColor} strokeWidth="1.2" />
      );
    }
  }

  if (part.primitive === 'toothed-disc') {
    const r = Math.max(4, (part.discRadius ?? Math.max(part.size[0], part.size[1]) * 0.5) * s);
    const px = view === 'top' ? cx + ox * s : cx + oz * s;
    const py = view === 'top' ? cy + oz * s : cy - oy * s;
    return (
      <g key={key}>
        <circle
          cx={px}
          cy={py}
          r={r}
          fill={fillColor}
          stroke={strokeColor}
          strokeWidth="1.3"
          strokeDasharray="3 2"
        />
        <circle cx={px} cy={py} r={Math.max(1.5, r * 0.25)} fill={strokeColor} />
      </g>
    );
  }

  const w = Math.max(3, (view === 'top' ? part.size[0] : part.size[2]) * s);
  const h = Math.max(3, (view === 'top' ? part.size[2] : part.size[1]) * s);
  const rx = view === 'top' ? cx + ox * s - w / 2 : cx + oz * s - w / 2;
  const ry = view === 'top' ? cy + oz * s - h / 2 : cy - oy * s - h / 2;
  return (
    <rect
      key={key}
      x={rx}
      y={ry}
      width={w}
      height={h}
      rx={1}
      fill={fillColor}
      stroke={strokeColor}
      strokeWidth="0.95"
    />
  );
}

/** Helper to generate an octagonal chamfered polygon points string centered at (cx, cy) */
function octaPoints(cx: number, cy: number, w: number, h: number, c: number): string {
  const hw = w / 2;
  const hh = h / 2;
  const k = Math.min(c, hw * 0.45, hh * 0.45);
  return [
    `${cx - hw + k},${cy - hh}`,
    `${cx + hw - k},${cy - hh}`,
    `${cx + hw},${cy - hh + k}`,
    `${cx + hw},${cy + hh - k}`,
    `${cx + hw - k},${cy + hh}`,
    `${cx - hw + k},${cy + hh}`,
    `${cx - hw},${cy + hh - k}`,
    `${cx - hw},${cy - hh + k}`,
  ].join(' ');
}

/** Helper to generate a regular hexagon points string */
function hexPoints(cx: number, cy: number, r: number): string {
  return Array.from({ length: 6 }, (_, i) => {
    const a = (i * Math.PI) / 3;
    return `${(cx + Math.cos(a) * r).toFixed(1)},${(cy + Math.sin(a) * r).toFixed(1)}`;
  }).join(' ');
}

/** Helper to generate a zigzag coil-spring SVG path from (x1,y1) to (x2,y2) */
function coilPath(x1: number, y1: number, x2: number, y2: number, coils = 5, amp = 2.6): string {
  const dx = x2 - x1;
  const dy = y2 - y1;
  const len = Math.hypot(dx, dy) || 1;
  const nx = -dy / len;
  const ny = dx / len;
  let d = `M ${x1.toFixed(1)} ${y1.toFixed(1)}`;
  for (let i = 1; i <= coils * 2; i++) {
    const t = i / (coils * 2 + 1);
    const s = i % 2 === 0 ? amp : -amp;
    const px = x1 + dx * t + nx * s;
    const py = y1 + dy * t + ny * s;
    d += ` L ${px.toFixed(1)} ${py.toFixed(1)}`;
  }
  d += ` L ${x2.toFixed(1)} ${y2.toFixed(1)}`;
  return d;
}

/**
 * Multi-Shape Engineering 2D CAD Blueprint (Top Plan + Side Elevation)
 * Renders octagons, trapezoids, triangular truss cutouts, curved tubes, capsule tanks,
 * hexagonal valves/hubs, tapered nozzles, V-wishbones, helical coils, and cogged drums!
 */
export const BlueprintDiagram2D: React.FC<BlueprintDiagram2DProps> = ({
  blueprint,
  large = false,
}) => {
  const s = 30; // px per meter
  const cw = blueprint.chassisWidth * s;
  const cl = blueprint.chassisLength * s;
  const ch = blueprint.chassisHeight * s;
  const wr = blueprint.wheelRadius * s;
  const ww = blueprint.wheelWidth * s;
  const wl = blueprint.wedgeLength * s;
  const ws = blueprint.weaponScale;

  // Unique shape types count for badge
  const uniquePrimitives = new Set(blueprint.partsList.map((p) => p.primitive)).size;

  // Top view center = (118, 96)
  const tcx = 118;
  const tcy = 98;
  const wx = cw / 2 + ww / 2 + blueprint.wheelTrackOffset * s + 2;
  const wz = (cl / 2) * blueprint.wheelBaseRatio;

  // Side view ground line y = 248
  const groundY = 248;
  const scx = 122;
  const hullCy = groundY - wr;
  const isVisionFreeform = blueprint.freeformAssembly?.source === 'vision-ai-freeform';
  const freeform = blueprint.freeformAssembly;

  return (
    <div
      className={`bg-slate-950/95 border border-sky-700/60 rounded-xl shadow-2xl backdrop-blur ${
        large ? 'p-4 w-full' : 'p-2 w-60'
      }`}
    >
      <div
        className={`font-mono font-bold text-sky-300 flex items-center justify-between ${
          large ? 'text-xs mb-2.5' : 'text-[10px] mb-1'
        }`}
      >
        <span>{large ? '2D 정밀 부품 설계도 (평면도 · 측면도)' : '2D CAD 설계도'}</span>
        <span className="text-emerald-400">
          {uniquePrimitives}종 도형 · {blueprint.partsList.length}파츠
        </span>
      </div>
      <svg
        viewBox="0 0 236 276"
        className={`w-full bg-[#061325] rounded-lg border border-sky-900/60 ${
          large ? 'h-[460px]' : 'h-60'
        }`}
      >
        <defs>
          <pattern id="bpGridFine" width="12" height="12" patternUnits="userSpaceOnUse">
            <path d="M 12 0 L 0 0 0 12" fill="none" stroke="#0d2847" strokeWidth="0.6" />
          </pattern>
          <pattern id="bpGridMajor" width="48" height="48" patternUnits="userSpaceOnUse">
            <rect width="48" height="48" fill="url(#bpGridFine)" />
            <path d="M 48 0 L 0 0 0 48" fill="none" stroke="#143b66" strokeWidth="0.9" />
          </pattern>
        </defs>
        <rect width="236" height="276" fill="url(#bpGridMajor)" />

        {/* Center axes */}
        <line x1={tcx} y1="14" x2={tcx} y2="164" stroke="#1e4976" strokeWidth="0.7" strokeDasharray="4 3" />
        <line x1="16" y1={tcy} x2="220" y2={tcy} stroke="#1e4976" strokeWidth="0.7" strokeDasharray="4 3" />

        {/* ===== TOP VIEW (Upper Half) ===== */}
        <text x="7" y="12" fill="#38bdf8" fontSize="8" fontFamily="monospace">
          TOP PLAN (FRONT ↑)
        </text>
        <text x="155" y="12" fill="#94a3b8" fontSize="7" fontFamily="monospace">
          {blueprint.chassisWidth.toFixed(2)}×{blueprint.chassisLength.toFixed(2)}m
        </text>

        {/* Combat Wheels + Axles (Use AI-Designed Wheels for vision-ai-freeform!) */}
        {isVisionFreeform && freeform
          ? freeform.wheels.map((w, i) => {
              const x = tcx + w.x * s;
              const y = tcy + w.z * s;
              const wwPx = Math.max(4, w.width * s);
              const wrPx = Math.max(5, w.radius * s);
              return (
                <g key={w.id || i}>
                  <line
                    x1={x}
                    y1={y}
                    x2={tcx + Math.sign(w.x || 1) * Math.min(cw * 0.42, Math.abs(w.x * s))}
                    y2={y}
                    stroke="#94a3b8"
                    strokeWidth="2"
                  />
                  <polygon
                    points={octaPoints(x, y, wwPx, wrPx * 2, 2.2)}
                    fill="#111d30"
                    stroke={w.rimHex || '#fbbf24'}
                    strokeWidth="1.2"
                  />
                </g>
              );
            })
          : [
              [tcx - wx, tcy - wz, -1],
              [tcx + wx, tcy - wz, 1],
              [tcx - wx, tcy + wz, -1],
              [tcx + wx, tcy + wz, 1],
            ].map(([x, y, side], i) => (
              <g key={i}>
                {/* Hex drive axle */}
                <line
                  x1={x - side * (ww / 2)}
                  y1={y}
                  x2={tcx + side * (cw * 0.44)}
                  y2={y}
                  stroke="#94a3b8"
                  strokeWidth="2.4"
                />
                {/* Chamfered octagon wheel envelope */}
                <polygon
                  points={octaPoints(x, y, ww, wr * 2, 2.5)}
                  fill="#111d30"
                  stroke="#fbbf24"
                  strokeWidth="1.2"
                />
                {/* Chevron V-tread grooves */}
                {[-0.6, -0.2, 0.2, 0.6].map((t, k) => (
                  <polyline
                    key={k}
                    points={`${x - ww * 0.45},${y + t * wr - 1.5} ${x},${y + t * wr + 1.5} ${x + ww * 0.45},${y + t * wr - 1.5}`}
                    fill="none"
                    stroke="#f59e0b"
                    strokeWidth="0.65"
                    opacity="0.75"
                  />
                ))}
              </g>
            ))}

        {/* ===== CHASSIS-SPECIFIC MULTI-SHAPE TOP GEOMETRY ===== */}
        {isVisionFreeform && freeform && (
          <g>
            {freeform.chassisBlocks.map((b, i) =>
              renderParametricBlock2D(
                b,
                [0, 0, 0],
                'top',
                tcx,
                tcy,
                s,
                b.partGroup === 'accent' || b.isEmissive ? '#22d3ee' : '#38bdf8',
                b.partGroup === 'accent' || b.isEmissive
                  ? 'rgba(34,211,238,0.22)'
                  : 'rgba(56,189,248,0.16)',
                `vf-top-c-${i}`
              )
            )}
          </g>
        )}

        {!isVisionFreeform && blueprint.chassisStyle === 'photo-scratch' && blueprint.scratchProfile && (
          <g>
            {/* Actual Top Contour Polygon synthesized from user photo slices! */}
            <polygon
              points={[
                ...blueprint.scratchProfile.sliceZ.map(
                  (z, i) => `${(tcx - blueprint.scratchProfile!.halfW[i] * s).toFixed(1)},${(tcy + z * s).toFixed(1)}`
                ),
                ...[...blueprint.scratchProfile.sliceZ]
                  .reverse()
                  .map((z, ri) => {
                    const i = blueprint.scratchProfile!.sliceZ.length - 1 - ri;
                    return `${(tcx + blueprint.scratchProfile!.halfW[i] * s).toFixed(1)},${(tcy + z * s).toFixed(1)}`;
                  }),
              ].join(' ')}
              fill="rgba(56,189,248,0.2)"
              stroke="#38bdf8"
              strokeWidth="1.4"
            />
            {/* Individual Cross-Section Slice Rib Lines */}
            {blueprint.scratchProfile.sliceZ.map((z, i) => (
              <line
                key={i}
                x1={tcx - blueprint.scratchProfile!.halfW[i] * s * 0.92}
                y1={tcy + z * s}
                x2={tcx + blueprint.scratchProfile!.halfW[i] * s * 0.92}
                y2={tcy + z * s}
                stroke="#22d3ee"
                strokeWidth="0.7"
                opacity="0.65"
              />
            ))}
          </g>
        )}

        {blueprint.chassisStyle === 'wedge-angular' && (
          <g>
            {/* 3-Piece Trapezoidal Front Wedge */}
            {blueprint.hasFrontWedge && (
              <g>
                <polygon
                  points={`${tcx - cw * 0.25},${tcy - cl / 2} ${tcx + cw * 0.25},${tcy - cl / 2} ${tcx + cw * 0.22},${tcy - cl / 2 - wl * 0.72} ${tcx - cw * 0.22},${tcy - cl / 2 - wl * 0.72}`}
                  fill="rgba(56,189,248,0.18)"
                  stroke="#7dd3fc"
                  strokeWidth="1.1"
                />
                {[-1, 1].map((side) => (
                  <polygon
                    key={side}
                    points={`${tcx + side * cw * 0.26},${tcy - cl / 2} ${tcx + side * cw * 0.48},${tcy - cl / 2} ${tcx + side * cw * 0.41},${tcy - cl / 2 - wl * 0.72} ${tcx + side * cw * 0.23},${tcy - cl / 2 - wl * 0.72}`}
                    fill="rgba(56,189,248,0.14)"
                    stroke="#38bdf8"
                    strokeWidth="1"
                  />
                ))}
              </g>
            )}

            {/* Chamfered Octagonal Rear Engine Bay */}
            <polygon
              points={octaPoints(tcx, tcy + cl * 0.29, cw * 0.94, cl * 0.42, 6)}
              fill="rgba(148,163,184,0.22)"
              stroke="#e2e8f0"
              strokeWidth="1.3"
            />

            {/* Twin Trapezoidal Sloped Pontoons */}
            {[-1, 1].map((side) => {
              const innerX = tcx + side * cw * 0.23;
              const outerX = tcx + side * cw * 0.5;
              const frontX = tcx + side * cw * 0.44;
              return (
                <g key={side}>
                  <polygon
                    points={`${innerX},${tcy + cl * 0.1} ${outerX},${tcy + cl * 0.1} ${frontX},${tcy - cl * 0.5} ${innerX},${tcy - cl * 0.5}`}
                    fill="rgba(148,163,184,0.22)"
                    stroke="#e2e8f0"
                    strokeWidth="1.2"
                  />
                  {/* Sloped Rail Trapezoid + Neon Edge */}
                  <line
                    x1={tcx + side * cw * 0.25}
                    y1={tcy + cl * 0.08}
                    x2={tcx + side * cw * 0.25}
                    y2={tcy - cl * 0.48}
                    stroke="#22d3ee"
                    strokeWidth="1.3"
                  />
                  {/* Tapered Rear Exhaust Cone */}
                  <polygon
                    points={`${tcx + side * cw * 0.22},${tcy + cl * 0.5} ${tcx + side * cw * 0.36},${tcy + cl * 0.5} ${tcx + side * cw * 0.33},${tcy + cl * 0.5 + 6} ${tcx + side * cw * 0.25},${tcy + cl * 0.5 + 6}`}
                    fill="rgba(248,113,113,0.2)"
                    stroke="#f87171"
                    strokeWidth="0.9"
                  />
                </g>
              );
            })}

            {/* Capsule High-Pressure Nitrogen Tank + Torus Clamp Rings */}
            <rect
              x={tcx - cw * 0.2}
              y={tcy - 5}
              width={cw * 0.4}
              height={10}
              rx={5}
              fill="rgba(168,85,247,0.25)"
              stroke="#c084fc"
              strokeWidth="1"
            />
            <line x1={tcx - cw * 0.1} y1={tcy - 6} x2={tcx - cw * 0.1} y2={tcy + 6} stroke="#e2e8f0" strokeWidth="1.2" />
            <line x1={tcx + cw * 0.1} y1={tcy - 6} x2={tcx + cw * 0.1} y2={tcy + 6} stroke="#e2e8f0" strokeWidth="1.2" />

            {/* Hexagonal Valve Manifold + Curved Pneumatic Hoses */}
            <polygon points={hexPoints(tcx, tcy - 13, 4.5)} fill="rgba(56,189,248,0.25)" stroke="#7dd3fc" strokeWidth="0.9" />
            <path d={`M ${tcx - 4} ${tcy - 13} Q ${tcx - 10} ${tcy - 20} ${tcx - 7} ${tcy - 26}`} fill="none" stroke="#94a3b8" strokeWidth="0.9" />
            <path d={`M ${tcx + 4} ${tcy - 13} Q ${tcx + 10} ${tcy - 20} ${tcx + 7} ${tcy - 26}`} fill="none" stroke="#94a3b8" strokeWidth="0.9" />

            {/* Curved Tubular Rollbar Arch */}
            <path
              d={`M ${tcx - cw * 0.34} ${tcy + cl * 0.2} Q ${tcx} ${tcy + cl * 0.1} ${tcx + cw * 0.34} ${tcy + cl * 0.2}`}
              fill="none"
              stroke="#cbd5e1"
              strokeWidth="2"
            />
            {/* Rear Louver Grille Slats */}
            {[-4, 0, 4].map((dy) => (
              <line
                key={dy}
                x1={tcx - cw * 0.2}
                y1={tcy + cl * 0.34 + dy}
                x2={tcx + cw * 0.2}
                y2={tcy + cl * 0.34 + dy}
                stroke="#64748b"
                strokeWidth="1"
              />
            ))}
          </g>
        )}

        {blueprint.chassisStyle === 'low-stealth' && (
          <g>
            {/* Octagonal Stealth Main Core */}
            <polygon
              points={octaPoints(tcx, tcy, cw * 0.94, cl * 0.94, 11)}
              fill="rgba(148,163,184,0.2)"
              stroke="#e2e8f0"
              strokeWidth="1.3"
            />
            {/* Inner Octagonal Stealth Deck + Faceted Trapezoids */}
            <polygon
              points={octaPoints(tcx, tcy + 5, cw * 0.46, cl * 0.56, 6)}
              fill="rgba(51,65,85,0.45)"
              stroke="#f43f5e"
              strokeWidth="1"
            />
            {/* Facet Miter Lines */}
            <line x1={tcx - cw * 0.47} y1={tcy - 4} x2={tcx + cw * 0.47} y2={tcy - 4} stroke="#f43f5e" strokeWidth="0.9" />
            <line x1={tcx - cw * 0.47} y1={tcy + 16} x2={tcx + cw * 0.47} y2={tcy + 16} stroke="#f43f5e" strokeWidth="0.9" />

            {/* V-Triangular Double-Wishbone A-Arms + Helical Coil Springs */}
            {[-1, 1].map((sx) =>
              [-1, 1].map((sz) => {
                const wxPt = tcx + sx * (wx - ww * 0.5);
                const wyPt = tcy + sz * wz;
                const bodyX = tcx + sx * (cw * 0.45);
                return (
                  <g key={`${sx}-${sz}`}>
                    {/* Triangular V-Wishbone */}
                    <polygon
                      points={`${bodyX},${wyPt - 7} ${bodyX},${wyPt + 7} ${wxPt},${wyPt}`}
                      fill="none"
                      stroke="#38bdf8"
                      strokeWidth="0.95"
                    />
                    {/* Helical Coil Spring */}
                    <path
                      d={coilPath(bodyX, wyPt - 3, wxPt - sx * 2, wyPt, 3, 2)}
                      fill="none"
                      stroke="#fbbf24"
                      strokeWidth="0.8"
                    />
                  </g>
                );
              })
            )}

            {/* Curved Tapered Spinner Boom + Truss Cutouts */}
            <polygon
              points={`${tcx - 9},${tcy - cl * 0.16} ${tcx + 9},${tcy - cl * 0.16} ${tcx + 7},${tcy - cl * 0.5 - 16 * ws} ${tcx - 7},${tcy - cl * 0.5 - 16 * ws}`}
              fill="rgba(148,163,184,0.28)"
              stroke="#cbd5e1"
              strokeWidth="1.1"
            />
            {/* Hex Spindle Cap */}
            <polygon
              points={hexPoints(tcx, tcy - cl * 0.5 - 15 * ws, 4.5)}
              fill="#0f172a"
              stroke="#fbbf24"
              strokeWidth="1"
            />
          </g>
        )}

        {blueprint.chassisStyle === 'compact-brawler' && (
          <g>
            {/* Chamfered Octagonal Rear Core */}
            <polygon
              points={octaPoints(tcx, tcy + cl * 0.16, cw, cl * 0.64, 7)}
              fill="rgba(59,130,246,0.22)"
              stroke="#93c5fd"
              strokeWidth="1.3"
            />
            {/* Recessed Twin Trapezoidal Drum Bulkheads */}
            {[-1, 1].map((side) => (
              <g key={side}>
                <polygon
                  points={`${tcx + side * cw * 0.25},${tcy - cl * 0.15} ${tcx + side * cw * 0.5},${tcy - cl * 0.15} ${tcx + side * cw * 0.45},${tcy - cl * 0.52} ${tcx + side * cw * 0.25},${tcy - cl * 0.52}`}
                  fill="rgba(59,130,246,0.25)"
                  stroke="#93c5fd"
                  strokeWidth="1.2"
                />
                {/* Hazard Yellow Trapezoid Accent */}
                <polygon
                  points={`${tcx + side * cw * 0.28},${tcy - cl * 0.18} ${tcx + side * cw * 0.45},${tcy - cl * 0.18} ${tcx + side * cw * 0.42},${tcy - cl * 0.46} ${tcx + side * cw * 0.28},${tcy - cl * 0.46}`}
                  fill="rgba(250,204,21,0.28)"
                  stroke="#facc15"
                  strokeWidth="0.9"
                />
                {/* Tapered Ground Forks */}
                {blueprint.hasGroundForks && (
                  <polygon
                    points={`${tcx + side * cw * 0.32},${tcy - cl * 0.5} ${tcx + side * cw * 0.42},${tcy - cl * 0.5} ${tcx + side * cw * 0.39},${tcy - cl * 0.5 - 22} ${tcx + side * cw * 0.35},${tcy - cl * 0.5 - 22}`}
                    fill="rgba(226,232,240,0.25)"
                    stroke="#e2e8f0"
                    strokeWidth="1"
                  />
                )}
              </g>
            ))}
            {/* Octagonal ESC Hatch + Center Hex Power Switch */}
            <polygon
              points={octaPoints(tcx, tcy + cl * 0.16, cw * 0.38, cl * 0.3, 4)}
              fill="rgba(15,23,42,0.7)"
              stroke="#64748b"
              strokeWidth="1"
            />
            <polygon
              points={hexPoints(tcx, tcy + cl * 0.16, 4.5)}
              fill="rgba(250,204,21,0.3)"
              stroke="#facc15"
              strokeWidth="1"
            />
            {/* Curved Roll Arch */}
            <path
              d={`M ${tcx - cw * 0.32} ${tcy + cl * 0.32} Q ${tcx} ${tcy + cl * 0.22} ${tcx + cw * 0.32} ${tcy + cl * 0.32}`}
              fill="none"
              stroke="#e2e8f0"
              strokeWidth="1.7"
            />
          </g>
        )}

        {blueprint.chassisStyle === 'heavy-fortress' && (
          <g>
            <polygon
              points={octaPoints(tcx, tcy, cw * 0.96, cl * 0.92, 9)}
              fill="rgba(101,163,13,0.18)"
              stroke="#bef264"
              strokeWidth="1.3"
            />
            {/* 4 Armored Truss Wheel Fenders */}
            {[-1, 1].map((sx) =>
              [-1, 1].map((sz) => (
                <polygon
                  key={`${sx}-${sz}`}
                  points={octaPoints(tcx + sx * (cw * 0.56), tcy + sz * wz, 13, 22, 2.5)}
                  fill="rgba(251,146,60,0.2)"
                  stroke="#fb923c"
                  strokeWidth="1"
                />
              ))
            )}
            {/* Hexagonal Overhead Hammer Turret Ring */}
            <polygon
              points={hexPoints(tcx, tcy + 2, cw * 0.28)}
              fill="rgba(30,41,59,0.75)"
              stroke="#fb923c"
              strokeWidth="1.2"
            />
            <circle cx={tcx} cy={tcy + 2} r={cw * 0.22} fill="none" stroke="#e2e8f0" strokeWidth="0.9" />
            {/* Rear Curved Rollbar */}
            <path
              d={`M ${tcx - cw * 0.35} ${tcy + cl * 0.34} Q ${tcx} ${tcy + cl * 0.24} ${tcx + cw * 0.35} ${tcy + cl * 0.34}`}
              fill="none"
              stroke="#e2e8f0"
              strokeWidth="1.8"
            />
          </g>
        )}

        {blueprint.chassisStyle === 'twin-crusher' && (
          <g>
            <polygon
              points={octaPoints(tcx, tcy + cl * 0.24, cw * 0.96, cl * 0.46, 7)}
              fill="rgba(148,163,184,0.22)"
              stroke="#e2e8f0"
              strokeWidth="1.3"
            />
            {[-1, 1].map((side) => (
              <g key={side}>
                <polygon
                  points={`${tcx + side * cw * 0.16},${tcy + cl * 0.04} ${tcx + side * cw * 0.5},${tcy + cl * 0.04} ${tcx + side * cw * 0.44},${tcy - cl * 0.52} ${tcx + side * cw * 0.16},${tcy - cl * 0.52}`}
                  fill="rgba(148,163,184,0.2)"
                  stroke="#4ade80"
                  strokeWidth="1.2"
                />
                {blueprint.hasGroundForks && (
                  <polygon
                    points={`${tcx + side * cw * 0.28},${tcy - cl * 0.5} ${tcx + side * cw * 0.38},${tcy - cl * 0.5} ${tcx + side * cw * 0.35},${tcy - cl * 0.5 - 24} ${tcx + side * cw * 0.31},${tcy - cl * 0.5 - 24}`}
                    fill="rgba(226,232,240,0.25)"
                    stroke="#e2e8f0"
                    strokeWidth="1"
                  />
                )}
              </g>
            ))}
          </g>
        )}

        {blueprint.chassisStyle === 'hex-shredder' && (
          <g>
            <polygon
              points={octaPoints(tcx, tcy, cw * 0.88, cl * 0.88, 12)}
              fill="rgba(168,85,247,0.22)"
              stroke="#c084fc"
              strokeWidth="1.3"
            />
            <polygon
              points={hexPoints(tcx, tcy, cw * 0.3)}
              fill="rgba(88,28,135,0.55)"
              stroke="#e879f9"
              strokeWidth="1.2"
            />
            <circle cx={tcx} cy={tcy} r={cw * 0.14} fill="none" stroke="#f0abfc" strokeWidth="1" />
          </g>
        )}

        {/* ===== SEPARATED ARTICULATED WEAPON (TOP VIEW) ===== */}
        {blueprint.weaponType === 'pneumatic-flipper' && (
          <g>
            {/* Trapezoidal Truss-Cutout Flipper Deck */}
            <polygon
              points={`${tcx - cw * 0.21 * ws},${tcy + cl * 0.08} ${tcx + cw * 0.21 * ws},${tcy + cl * 0.08} ${tcx + cw * 0.19 * ws},${tcy - cl * 0.52} ${tcx - cw * 0.19 * ws},${tcy - cl * 0.52}`}
              fill="rgba(34,211,238,0.2)"
              stroke="#22d3ee"
              strokeWidth="1.4"
              strokeDasharray="3 2"
            />
            {/* Triangular Truss Cutout Holes inside Flipper Deck */}
            <polygon
              points={`${tcx - 7},${tcy - 4} ${tcx + 7},${tcy - 4} ${tcx},${tcy - 17}`}
              fill="none"
              stroke="#67e8f9"
              strokeWidth="0.85"
            />
            <polygon
              points={`${tcx - 6},${tcy - 20} ${tcx + 6},${tcy - 20} ${tcx},${tcy - 31}`}
              fill="none"
              stroke="#67e8f9"
              strokeWidth="0.85"
            />
            {/* Hex Hinge Bearings */}
            <polygon points={hexPoints(tcx - cw * 0.22, tcy + cl * 0.08, 3.2)} fill="#f97316" />
            <polygon points={hexPoints(tcx + cw * 0.22, tcy + cl * 0.08, 3.2)} fill="#f97316" />
          </g>
        )}
        {blueprint.weaponType === 'horizontal-spinner' && (
          <g>
            {/* Swept Rotation Envelope Circle */}
            <circle
              cx={tcx}
              cy={tcy - cl * 0.5 - 15 * ws}
              r={38 * ws}
              fill="none"
              stroke="#ef4444"
              strokeWidth="0.7"
              strokeDasharray="2 3"
              opacity="0.65"
            />
            {/* Diamond-Chamfered Horizontal Blade Polygon */}
            <polygon
              points={`${tcx - 38 * ws},${tcy - cl * 0.5 - 15 * ws} ${tcx - 31 * ws},${tcy - cl * 0.5 - 20 * ws} ${tcx + 31 * ws},${tcy - cl * 0.5 - 20 * ws} ${tcx + 38 * ws},${tcy - cl * 0.5 - 15 * ws} ${tcx + 31 * ws},${tcy - cl * 0.5 - 10 * ws} ${tcx - 31 * ws},${tcy - cl * 0.5 - 10 * ws}`}
              fill="rgba(239,68,68,0.32)"
              stroke="#ef4444"
              strokeWidth="1.4"
            />
            <circle cx={tcx} cy={tcy - cl * 0.5 - 15 * ws} r="4.5" fill="#fde047" stroke="#ef4444" strokeWidth="1" />
          </g>
        )}
        {blueprint.weaponType === 'vertical-drum' && (
          <g>
            <polygon
              points={octaPoints(tcx, tcy - cl * 0.37, cw * 0.46 * ws, 22 * ws, 3)}
              fill="rgba(234,179,8,0.28)"
              stroke="#facc15"
              strokeWidth="1.4"
              strokeDasharray="3 2"
            />
            {/* Staggered Drum Teeth Notches */}
            {[-0.3, -0.1, 0.1, 0.3].map((tx, idx) => (
              <polygon
                key={idx}
                points={`${tcx + tx * cw * 0.46 * ws - 2.5},${tcy - cl * 0.37 - 11 * ws} ${tcx + tx * cw * 0.46 * ws + 2.5},${tcy - cl * 0.37 - 11 * ws} ${tcx + tx * cw * 0.46 * ws},${tcy - cl * 0.37 - 15 * ws}`}
                fill="#fde047"
              />
            ))}
          </g>
        )}
        {blueprint.weaponType === 'vertical-saw' && (
          <g>
            <rect
              x={tcx - 3}
              y={tcy - cl * 0.5 - 10 * ws}
              width={6}
              height={24 * ws}
              rx={2}
              fill="rgba(74,222,128,0.4)"
              stroke="#4ade80"
              strokeWidth="1.4"
              strokeDasharray="3 2"
            />
            <line x1={tcx - 10} y1={tcy - cl * 0.44} x2={tcx + 10} y2={tcy - cl * 0.44} stroke="#cbd5e1" strokeWidth="1.6" />
          </g>
        )}
        {blueprint.weaponType === 'fullbody-spinner' && (
          <g>
            <circle
              cx={tcx}
              cy={tcy}
              r={Math.max(cw, cl) * 0.58 * ws + 5}
              fill="none"
              stroke="#e879f9"
              strokeWidth="2.4"
              strokeDasharray="6 3"
            />
            {Array.from({ length: 8 }, (_, k) => {
              const a = (k * Math.PI) / 4;
              const r = Math.max(cw, cl) * 0.58 * ws + 8;
              return (
                <circle
                  key={k}
                  cx={tcx + Math.cos(a) * r}
                  cy={tcy + Math.sin(a) * r}
                  r="2.4"
                  fill="#fde047"
                />
              );
            })}
          </g>
        )}
        {blueprint.weaponType === 'overhead-hammer' && (
          <g>
            <path
              d={`M ${tcx} ${tcy + 6} L ${tcx} ${tcy - cl * 0.5 - 18 * ws}`}
              stroke="#f97316"
              strokeWidth="3"
              strokeDasharray="3 2"
            />
            <polygon
              points={octaPoints(tcx, tcy - cl * 0.5 - 20 * ws, 14 * ws, 10 * ws, 3)}
              fill="rgba(249,115,22,0.35)"
              stroke="#fb923c"
              strokeWidth="1.3"
            />
          </g>
        )}
        {blueprint.weaponType === 'photo-custom-weapon' && blueprint.freeformAssembly ? (
          <g>
            {blueprint.freeformAssembly.weaponJoints.map((j, ji) => {
              const worldPivot = resolveJointWorldPivot(j, blueprint.freeformAssembly!.weaponJoints);
              return (
                <g key={j.id}>
                  <circle
                    cx={tcx + worldPivot[0] * s}
                    cy={tcy + worldPivot[2] * s}
                    r="3.2"
                    fill={ji === 0 ? '#f43f5e' : '#22d3ee'}
                  />
                  {j.parts.map((p, pi) =>
                    renderParametricBlock2D(
                      p,
                      worldPivot,
                      'top',
                      tcx,
                      tcy,
                      s,
                      '#4ade80',
                      'rgba(74,222,128,0.28)',
                      `vf-top-w-${ji}-${pi}`
                    )
                  )}
                </g>
              );
            })}
          </g>
        ) : (blueprint.weaponType === 'hammersaw' || blueprint.weaponType === 'photo-custom-weapon') && (
          <g>
            <path
              d={`M ${tcx} ${tcy + 10} L ${tcx} ${tcy - cl * 0.5 - 16 * ws}`}
              stroke="#4ade80"
              strokeWidth="3.6"
              strokeDasharray="4 2"
            />
            <rect
              x={tcx - 3.5}
              y={tcy - cl * 0.5 - 26 * ws}
              width={7}
              height={24 * ws}
              rx={2}
              fill="rgba(74,222,128,0.45)"
              stroke="#22c55e"
              strokeWidth="1.4"
            />
          </g>
        )}
        {blueprint.weaponType === 'articulated-spinner' && (
          <g>
            {[-1, 1].map((side) => (
              <line
                key={side}
                x1={tcx + side * cw * 0.22}
                y1={tcy - cl * 0.16}
                x2={tcx + side * cw * 0.22}
                y2={tcy - cl * 0.5 - 16 * ws}
                stroke="#38bdf8"
                strokeWidth="2.4"
              />
            ))}
            <rect
              x={tcx - 3.5}
              y={tcy - cl * 0.5 - 26 * ws}
              width={7}
              height={22 * ws}
              rx={2}
              fill="rgba(56,189,248,0.45)"
              stroke="#22d3ee"
              strokeWidth="1.4"
            />
          </g>
        )}
        {blueprint.weaponType === 'hydraulic-crusher' && (
          <g>
            <path
              d={`M ${tcx} ${tcy + 10} L ${tcx} ${tcy - cl * 0.5 - 14 * ws}`}
              stroke="#fb7185"
              strokeWidth="4.2"
              strokeLinecap="round"
            />
            <polygon
              points={`${tcx - 6},${tcy - cl * 0.5 - 10 * ws} ${tcx + 6},${tcy - cl * 0.5 - 10 * ws} ${tcx},${tcy - cl * 0.5 - 22 * ws}`}
              fill="#f43f5e"
              stroke="#fecdd3"
              strokeWidth="1"
            />
          </g>
        )}
        {blueprint.weaponType === 'lifter-arm' && (
          <g>
            {[-1, 1].map((side) => (
              <g key={side}>
                <line
                  x1={tcx + side * cw * 0.24}
                  y1={tcy - cl * 0.18}
                  x2={tcx + side * cw * 0.24}
                  y2={tcy - cl * 0.5 - 24 * ws}
                  stroke="#38bdf8"
                  strokeWidth="2.8"
                />
                <polygon
                  points={`${tcx + side * cw * 0.24 - 2.5},${tcy - cl * 0.5 - 22 * ws} ${tcx + side * cw * 0.24 + 2.5},${tcy - cl * 0.5 - 22 * ws} ${tcx + side * cw * 0.24},${tcy - cl * 0.5 - 30 * ws}`}
                  fill="#7dd3fc"
                />
              </g>
            ))}
            <line
              x1={tcx - cw * 0.32}
              y1={tcy - cl * 0.5 - 10 * ws}
              x2={tcx + cw * 0.32}
              y2={tcy - cl * 0.5 - 10 * ws}
              stroke="#e2e8f0"
              strokeWidth="2.4"
            />
          </g>
        )}
        {blueprint.weaponType === 'flamethrower-wedge' && (
          <g>
            {[-1, 1].map((side) => (
              <polygon
                key={side}
                points={`${tcx + side * cw * 0.24 - 4},${tcy - cl * 0.5 - 4} ${tcx + side * cw * 0.24 + 4},${tcy - cl * 0.5 - 4} ${tcx + side * cw * 0.24},${tcy - cl * 0.5 - 28 * ws}`}
                fill="rgba(251,146,60,0.55)"
                stroke="#fde047"
                strokeWidth="1.2"
              />
            ))}
          </g>
        )}
        {blueprint.weaponType === 'twin-vertical-disc' && (
          <g>
            {[-1, 1].map((side) => (
              <rect
                key={side}
                x={tcx + side * cw * 0.24 - 2.8}
                y={tcy - cl * 0.5 - 10 * ws}
                width={5.6}
                height={22 * ws}
                rx={2}
                fill="rgba(34,211,238,0.4)"
                stroke="#22d3ee"
                strokeWidth="1.3"
              />
            ))}
            <line x1={tcx - cw * 0.3} y1={tcy - cl * 0.48} x2={tcx + cw * 0.3} y2={tcy - cl * 0.48} stroke="#cbd5e1" strokeWidth="1.8" />
          </g>
        )}
        {blueprint.weaponType === 'ramming-spike' && (
          <g>
            <polygon
              points={`${tcx - 4},${tcy - cl * 0.5 - 4} ${tcx + 4},${tcy - cl * 0.5 - 4} ${tcx},${tcy - cl * 0.5 - 30 * ws}`}
              fill="rgba(226,232,240,0.45)"
              stroke="#38bdf8"
              strokeWidth="1.3"
            />
            {[-1, 1].map((side) => (
              <polygon
                key={side}
                points={`${tcx + side * cw * 0.2 - 2.5},${tcy - cl * 0.5} ${tcx + side * cw * 0.2 + 2.5},${tcy - cl * 0.5} ${tcx + side * cw * 0.2},${tcy - cl * 0.5 - 18 * ws}`}
                fill="rgba(248,113,113,0.45)"
                stroke="#f87171"
                strokeWidth="1"
              />
            ))}
          </g>
        )}

        {/* ===== DIVIDER ===== */}
        <line x1="6" y1="168" x2="230" y2="168" stroke="#1e3a5f" strokeWidth="1" />
        <text x="7" y="179" fill="#38bdf8" fontSize="8" fontFamily="monospace">
          SIDE ELEVATION (y=0 GROUND)
        </text>

        {/* ===== SIDE ELEVATION VIEW (Lower Half, Left = Front -Z) ===== */}
        {/* Exact Ground Line y = 0 */}
        <line x1="12" y1={groundY} x2="224" y2={groundY} stroke="#22c55e" strokeWidth="1.5" />

        {/* Polygonal Sloped Side Silhouette (Not a plain rectangle!) */}
        {isVisionFreeform && freeform ? (
          <g>
            {freeform.chassisBlocks.map((b, i) =>
              renderParametricBlock2D(
                b,
                [0, 0, 0],
                'side',
                scx,
                hullCy,
                s,
                b.partGroup === 'accent' || b.isEmissive ? '#22d3ee' : '#38bdf8',
                b.partGroup === 'accent' || b.isEmissive
                  ? 'rgba(34,211,238,0.24)'
                  : 'rgba(56,189,248,0.18)',
                `vf-side-c-${i}`
              )
            )}
          </g>
        ) : blueprint.chassisStyle === 'photo-scratch' && blueprint.scratchProfile ? (
          <g>
            {/* True Side Elevation Silhouette (top + bottom overhang contour) synthesized directly from user photo! */}
            <polygon
              points={[
                ...blueprint.scratchProfile.sliceZ.map(
                  (z, i) => `${(scx + z * s).toFixed(1)},${(hullCy - blueprint.scratchProfile!.topY[i] * s).toFixed(1)}`
                ),
                ...[...blueprint.scratchProfile.sliceZ]
                  .reverse()
                  .map((z, ri) => {
                    const i = blueprint.scratchProfile!.sliceZ.length - 1 - ri;
                    const botY = blueprint.scratchProfile!.bottomY
                      ? hullCy - blueprint.scratchProfile!.bottomY[i] * s
                      : groundY - 2.5;
                    return `${(scx + z * s).toFixed(1)},${Math.min(groundY - 2, botY).toFixed(1)}`;
                  }),
              ].join(' ')}
              fill="rgba(56,189,248,0.22)"
              stroke="#38bdf8"
              strokeWidth="1.4"
            />
            {blueprint.scratchProfile.sliceZ.map((z, i) => (
              <line
                key={i}
                x1={scx + z * s}
                y1={
                  blueprint.scratchProfile!.bottomY
                    ? Math.min(groundY - 2.5, hullCy - blueprint.scratchProfile!.bottomY[i] * s)
                    : groundY - 3
                }
                x2={scx + z * s}
                y2={hullCy - blueprint.scratchProfile!.topY[i] * s}
                stroke="#0ea5e9"
                strokeWidth="0.6"
                opacity="0.55"
              />
            ))}
          </g>
        ) : blueprint.chassisStyle === 'wedge-angular' ? (
          <g>
            {/* Sloped Pontoon + Rear Engine Profile */}
            <polygon
              points={`${scx - cl / 2},${hullCy + ch * 0.2} ${scx - cl / 2},${hullCy + ch * 0.46} ${scx + cl / 2},${hullCy + ch * 0.46} ${scx + cl / 2},${hullCy - ch * 0.32} ${scx + cl * 0.1},${hullCy - ch * 0.5} ${scx - cl * 0.08},${hullCy - ch * 0.42}`}
              fill="rgba(148,163,184,0.22)"
              stroke="#e2e8f0"
              strokeWidth="1.3"
            />
            {/* Curved Rollbar Arc */}
            <path
              d={`M ${scx + cl * 0.06} ${hullCy - ch * 0.48} Q ${scx + cl * 0.16} ${hullCy - ch * 0.78} ${scx + cl * 0.28} ${hullCy - ch * 0.48}`}
              fill="none"
              stroke="#cbd5e1"
              strokeWidth="1.6"
            />
            {/* Capsule Tank Circle Cross-section */}
            <circle cx={scx + 2} cy={hullCy + 2} r="4.8" fill="rgba(168,85,247,0.3)" stroke="#c084fc" strokeWidth="1" />
            {/* Pin-to-Pin Angled Hydraulic Piston */}
            <line
              x1={scx - cl * 0.3}
              y1={hullCy + ch * 0.3}
              x2={scx - cl * 0.2}
              y2={hullCy - ch * 0.12}
              stroke="#38bdf8"
              strokeWidth="2"
            />
            {/* Open Flipper Stroke Arc (0° -> 64°) */}
            <path
              d={`M ${scx - cl * 0.5} ${hullCy + ch * 0.18} A ${cl * 0.58} ${cl * 0.58} 0 0 1 ${scx - cl * 0.3} ${hullCy - ch * 1.1}`}
              fill="none"
              stroke="#22d3ee"
              strokeWidth="0.9"
              strokeDasharray="2 2"
            />
            {/* Open Flipper Arm Reference Line */}
            <line
              x1={scx + cl * 0.08}
              y1={hullCy - ch * 0.42}
              x2={scx - cl * 0.32}
              y2={hullCy - ch * 1.05}
              stroke="#22d3ee"
              strokeWidth="1.3"
              strokeDasharray="3 2"
            />
          </g>
        ) : blueprint.chassisStyle === 'low-stealth' ? (
          <g>
            {/* Low Faceted Stealth Wedge Profile */}
            <polygon
              points={`${scx - cl * 0.48},${hullCy + ch * 0.36} ${scx + cl * 0.48},${hullCy + ch * 0.36} ${scx + cl * 0.5},${hullCy - ch * 0.1} ${scx + cl * 0.22},${hullCy - ch * 0.48} ${scx - cl * 0.22},${hullCy - ch * 0.48} ${scx - cl * 0.48},${hullCy - ch * 0.1}`}
              fill="rgba(148,163,184,0.22)"
              stroke="#e2e8f0"
              strokeWidth="1.3"
            />
            {/* Curved Overhang Spinner Boom */}
            <path
              d={`M ${scx - cl * 0.18} ${hullCy - ch * 0.46} Q ${scx - cl * 0.48} ${hullCy - ch * 0.55} ${scx - cl * 0.5 - 16 * ws} ${hullCy - 2}`}
              fill="none"
              stroke="#cbd5e1"
              strokeWidth="3.2"
            />
            {/* Horizontal Blade Edge */}
            <line
              x1={scx - cl * 0.5 - 32 * ws}
              y1={hullCy + 3}
              x2={scx - cl * 0.5}
              y2={hullCy + 3}
              stroke="#ef4444"
              strokeWidth="2.5"
            />
          </g>
        ) : (
          <g>
            {/* Compact Brawler Chamfered Profile + Exposed Cog Drum */}
            <polygon
              points={`${scx - cl * 0.48},${hullCy + ch * 0.42} ${scx + cl * 0.48},${hullCy + ch * 0.42} ${scx + cl * 0.5},${hullCy - ch * 0.22} ${scx + cl * 0.36},${hullCy - ch * 0.5} ${scx - cl * 0.25},${hullCy - ch * 0.5} ${scx - cl * 0.48},${hullCy - ch * 0.22}`}
              fill="rgba(59,130,246,0.24)"
              stroke="#93c5fd"
              strokeWidth="1.3"
            />
            {/* Curved Roll Arch */}
            <path
              d={`M ${scx + 4} ${hullCy - ch * 0.5} Q ${scx + 14} ${hullCy - ch * 0.78} ${scx + 24} ${hullCy - ch * 0.5}`}
              fill="none"
              stroke="#e2e8f0"
              strokeWidth="1.5"
            />
            {/* Cogged Vertical Drum / Saw Circle */}
            {(blueprint.weaponType === 'vertical-drum' || blueprint.weaponType === 'vertical-saw') && (
              <circle
                cx={scx - cl * 0.44}
                cy={hullCy - 3}
                r={(blueprint.weaponType === 'vertical-saw' ? 14 : 11) * ws}
                fill={blueprint.weaponType === 'vertical-saw' ? 'rgba(74,222,128,0.25)' : 'rgba(234,179,8,0.25)'}
                stroke={blueprint.weaponType === 'vertical-saw' ? '#4ade80' : '#facc15'}
                strokeWidth="1.4"
                strokeDasharray="3 2"
              />
            )}
            {/* 360° Full-Body Outer Ring Bar */}
            {blueprint.weaponType === 'fullbody-spinner' && (
              <rect
                x={scx - cl * 0.65 * ws}
                y={hullCy - 5}
                width={cl * 1.3 * ws}
                height={7}
                rx={3}
                fill="rgba(232,121,249,0.25)"
                stroke="#e879f9"
                strokeWidth="1.4"
              />
            )}
            {/* Overhead Hammer Swing Arc */}
            {blueprint.weaponType === 'overhead-hammer' && (
              <g>
                <path
                  d={`M ${scx + 6} ${hullCy - ch * 0.5} L ${scx - cl * 0.52} ${hullCy - ch * 0.85}`}
                  stroke="#fb923c"
                  strokeWidth="2.4"
                  strokeDasharray="3 2"
                />
                <polygon
                  points={octaPoints(scx - cl * 0.54, hullCy - ch * 0.85, 10, 12, 2.5)}
                  fill="rgba(249,115,22,0.4)"
                  stroke="#fb923c"
                  strokeWidth="1.2"
                />
              </g>
            )}
            {/* Tapered Ground Fork */}
            {blueprint.hasGroundForks && (
              <polygon
                points={`${scx - cl * 0.48},${groundY - 5} ${scx - cl * 0.48},${groundY - 1} ${scx - cl * 0.48 - 22},${groundY - 1}`}
                fill="rgba(226,232,240,0.35)"
                stroke="#e2e8f0"
                strokeWidth="1"
              />
            )}
          </g>
        )}

        {/* Side Elevation Weapon Overlay for New Weapons (works on ALL chassis styles including photo-scratch!) */}
        {blueprint.weaponType === 'photo-custom-weapon' && blueprint.freeformAssembly ? (
          <g>
            {blueprint.freeformAssembly.weaponJoints.map((j, ji) => {
              const worldPivot = resolveJointWorldPivot(j, blueprint.freeformAssembly!.weaponJoints);
              return (
                <g key={j.id}>
                  <circle
                    cx={scx + worldPivot[2] * s}
                    cy={hullCy - worldPivot[1] * s}
                    r="3.2"
                    fill={ji === 0 ? '#f43f5e' : '#22d3ee'}
                  />
                  {j.parts.map((p, pi) =>
                    renderParametricBlock2D(
                      p,
                      worldPivot,
                      'side',
                      scx,
                      hullCy,
                      s,
                      '#4ade80',
                      'rgba(74,222,128,0.28)',
                      `vf-side-w-${ji}-${pi}`
                    )
                  )}
                </g>
              );
            })}
          </g>
        ) : (blueprint.weaponType === 'hammersaw' || blueprint.weaponType === 'photo-custom-weapon') && (
          <g>
            <path
              d={`M ${scx + cl * 0.12} ${hullCy - ch * 0.5} Q ${scx - cl * 0.22} ${hullCy - ch * 1.18} ${scx - cl * 0.58} ${hullCy - ch * 0.45}`}
              fill="none"
              stroke="#4ade80"
              strokeWidth="2.8"
            />
            <circle
              cx={scx - cl * 0.58}
              cy={hullCy - ch * 0.45}
              r={13 * ws}
              fill="rgba(74,222,128,0.28)"
              stroke="#22c55e"
              strokeWidth="1.5"
              strokeDasharray="3 2"
            />
          </g>
        )}
        {blueprint.weaponType === 'articulated-spinner' && (
          <g>
            <line
              x1={scx - cl * 0.16}
              y1={hullCy - ch * 0.28}
              x2={scx - cl * 0.58}
              y2={hullCy - 4}
              stroke="#38bdf8"
              strokeWidth="2.6"
            />
            <circle
              cx={scx - cl * 0.58}
              cy={hullCy - 4}
              r={12 * ws}
              fill="rgba(56,189,248,0.28)"
              stroke="#22d3ee"
              strokeWidth="1.5"
              strokeDasharray="3 2"
            />
          </g>
        )}
        {blueprint.weaponType === 'hydraulic-crusher' && (
          <g>
            <path
              d={`M ${scx + cl * 0.12} ${hullCy - ch * 0.5} Q ${scx - cl * 0.25} ${hullCy - ch * 1.15} ${scx - cl * 0.56} ${hullCy - ch * 0.35}`}
              fill="none"
              stroke="#fb7185"
              strokeWidth="2.8"
            />
            <polygon
              points={`${scx - cl * 0.56 - 3},${hullCy - ch * 0.38} ${scx - cl * 0.56 + 3},${hullCy - ch * 0.38} ${scx - cl * 0.56},${hullCy + 2}`}
              fill="#f43f5e"
            />
          </g>
        )}
        {blueprint.weaponType === 'lifter-arm' && (
          <g>
            <path
              d={`M ${scx - cl * 0.22} ${hullCy - ch * 0.2} L ${scx - cl * 0.55} ${groundY - 5} L ${scx - cl * 0.55 - 18 * ws} ${groundY - 3}`}
              fill="none"
              stroke="#38bdf8"
              strokeWidth="2.2"
            />
          </g>
        )}
        {blueprint.weaponType === 'flamethrower-wedge' && (
          <polygon
            points={`${scx - cl * 0.52},${hullCy - 4} ${scx - cl * 0.52},${hullCy + 6} ${scx - cl * 0.52 - 26 * ws},${hullCy + 1}`}
            fill="rgba(251,146,60,0.55)"
            stroke="#fde047"
            strokeWidth="1.2"
          />
        )}
        {blueprint.weaponType === 'twin-vertical-disc' && (
          <circle
            cx={scx - cl * 0.46}
            cy={hullCy - 4}
            r={13 * ws}
            fill="rgba(34,211,238,0.22)"
            stroke="#22d3ee"
            strokeWidth="1.6"
            strokeDasharray="3 2"
          />
        )}
        {blueprint.weaponType === 'ramming-spike' && (
          <polygon
            points={`${scx - cl * 0.5},${hullCy - 4} ${scx - cl * 0.5},${hullCy + 4} ${scx - cl * 0.5 - 26 * ws},${hullCy}`}
            fill="rgba(226,232,240,0.45)"
            stroke="#38bdf8"
            strokeWidth="1.3"
          />
        )}

        {/* Front Wedge Triangle */}
        {blueprint.hasFrontWedge && (
          <polygon
            points={`${scx - cl / 2},${hullCy + ch * 0.08} ${scx - cl / 2},${groundY - 1.5} ${scx - cl / 2 - wl * 0.72},${groundY - 1.5}`}
            fill="rgba(56,189,248,0.24)"
            stroke="#38bdf8"
            strokeWidth="1.2"
          />
        )}

        {/* Side Wheels (Torus Rim + Hex Center Nut resting EXACTLY on groundY) */}
        {isVisionFreeform && freeform
          ? freeform.wheels
              .filter((w) => w.x >= 0 || freeform.wheels.length <= 2)
              .map((w, i) => {
                const wxSide = scx + w.z * s;
                const wrPx = Math.max(5, w.radius * s);
                return (
                  <g key={w.id || i}>
                    <circle cx={wxSide} cy={groundY - wrPx} r={wrPx} fill="#0b1526" stroke={w.rimHex || '#fbbf24'} strokeWidth="1.5" />
                    <circle cx={wxSide} cy={groundY - wrPx} r={wrPx * 0.58} fill="none" stroke="#22d3ee" strokeWidth="1.1" />
                    <polygon points={hexPoints(wxSide, groundY - wrPx, wrPx * 0.24)} fill="#cbd5e1" />
                  </g>
                );
              })
          : [scx - wz, scx + wz].map((wxSide, i) => (
              <g key={i}>
                <circle cx={wxSide} cy={groundY - wr} r={wr} fill="#0b1526" stroke="#fbbf24" strokeWidth="1.5" />
                <circle cx={wxSide} cy={groundY - wr} r={wr * 0.58} fill="none" stroke="#22d3ee" strokeWidth="1.1" />
                <polygon points={hexPoints(wxSide, groundY - wr, wr * 0.24)} fill="#cbd5e1" />
              </g>
            ))}

        {/* Hinge Pivot Marker */}
        <circle cx={scx + cl * 0.08} cy={hullCy - ch * 0.42} r="2.6" fill="#ef4444" />

        {/* Bottom Shape Primitive Legend */}
        <text x="8" y="267" fill="#67e8f9" fontSize="6.8" fontFamily="monospace">
          ⬡8각/6각 · ⏢사다리꼴 · △트러스 · ⌒곡관/코일 · ◎토러스/캡슐
        </text>
      </svg>
    </div>
  );
};
