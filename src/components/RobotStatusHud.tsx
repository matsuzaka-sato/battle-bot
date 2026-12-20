import React from 'react';
import { Shield, Swords, CircleDot, AlertTriangle } from 'lucide-react';
import { RobotDamageSummary } from '../cad/cadMeshBuilder';
import { ImmobilizationState } from '../cad/combatDamage';

interface RobotStatusHudProps {
  robotName: string;
  damage: RobotDamageSummary | null;
  immob: ImmobilizationState | null;
}

function getBarColor(pct: number, destroyed = false): string {
  if (destroyed || pct <= 0) return 'bg-rose-600';
  if (pct <= 30) return 'bg-rose-500';
  if (pct <= 60) return 'bg-amber-400';
  return 'bg-emerald-400';
}

function getTextColor(pct: number, destroyed = false): string {
  if (destroyed || pct <= 0) return 'text-rose-400';
  if (pct <= 30) return 'text-rose-300';
  if (pct <= 60) return 'text-amber-300';
  return 'text-emerald-300';
}

export const RobotStatusHud: React.FC<RobotStatusHudProps> = ({
  robotName,
  damage,
  immob,
}) => {
  const weaponStat = damage?.byCategory['drive-actuator'];
  const wheelStat = damage?.byCategory['suspension-wheel'];
  const coreStat = damage?.byCategory['frame-chassis'];
  const armorStat = damage?.byCategory['steel-armor'];

  const weaponDestroyed = damage?.weaponDestroyed ?? false;
  const weaponPct = weaponDestroyed ? 0 : (weaponStat?.hpPct ?? 100);
  const wheelPct = wheelStat?.hpPct ?? 100;
  const corePct = coreStat?.hpPct ?? 100;
  const armorPct = armorStat?.hpPct ?? 100;

  const wheelsIntact: [boolean, boolean, boolean, boolean] =
    damage?.wheelsIntact ?? [true, true, true, true];
  const intactWheelCount = wheelsIntact.filter(Boolean).length;

  const wheelLabels = [
    { idx: 0, label: 'FL', title: '전방 좌측' },
    { idx: 1, label: 'FR', title: '전방 우측' },
    { idx: 2, label: 'RL', title: '후방 좌측' },
    { idx: 3, label: 'RR', title: '후방 우측' },
  ];

  return (
    <div className="pointer-events-none select-none w-64 bg-slate-950/90 border border-slate-700/80 rounded-xl p-2.5 backdrop-blur-md shadow-2xl space-y-2">
      {/* Header */}
      <div className="flex items-center justify-between border-b border-slate-800 pb-1.5">
        <div className="flex items-center gap-1.5 min-w-0">
          <span className="w-2 h-2 rounded-full bg-cyan-400 shrink-0" />
          <span className="text-[11px] font-black text-slate-100 truncate">
            내 로봇 상태 · {robotName}
          </span>
        </div>
        {immob?.immobilized ? (
          <span className="text-[9px] font-black px-1.5 py-0.5 rounded bg-rose-950 border border-rose-500 text-rose-300 animate-pulse shrink-0">
            이동 불가
          </span>
        ) : (
          <span className="text-[9px] font-mono text-slate-400 shrink-0">
            잔존 {Math.max(0, 100 - (damage?.destructionPct ?? 0)).toFixed(0)}%
          </span>
        )}
      </div>

      {/* 1. Weapon Durability */}
      <div className="space-y-1">
        <div className="flex items-center justify-between text-[10px]">
          <span className="flex items-center gap-1 font-bold text-slate-200">
            <Swords className={`w-3 h-3 ${weaponDestroyed ? 'text-rose-400' : 'text-amber-400'}`} />
            무기 내구도
          </span>
          <span className={`font-mono font-bold ${getTextColor(weaponPct, weaponDestroyed)}`}>
            {weaponDestroyed
              ? '파괴됨 (0%)'
              : `${weaponPct}%${weaponStat ? ` (${weaponStat.intact}/${weaponStat.total})` : ''}`}
          </span>
        </div>
        <div className="w-full h-1.5 bg-slate-800 rounded-full overflow-hidden">
          <div
            className={`h-full transition-all duration-150 ${getBarColor(weaponPct, weaponDestroyed)}`}
            style={{ width: `${Math.max(0, Math.min(100, weaponPct))}%` }}
          />
        </div>
      </div>

      {/* 2. Wheels & Suspension Status (4-Wheel Visual Grid + Suspension HP) */}
      <div className="space-y-1">
        <div className="flex items-center justify-between text-[10px]">
          <span className="flex items-center gap-1 font-bold text-slate-200">
            <CircleDot
              className={`w-3 h-3 ${intactWheelCount <= 1 ? 'text-rose-400' : 'text-sky-400'}`}
            />
            바퀴 상태
          </span>
          <span
            className={`font-mono font-bold ${
              intactWheelCount <= 1
                ? 'text-rose-400 animate-pulse'
                : intactWheelCount <= 2
                ? 'text-amber-300'
                : 'text-emerald-300'
            }`}
          >
            {intactWheelCount}/4 정상 · {wheelPct}%
          </span>
        </div>
        <div className="grid grid-cols-4 gap-1">
          {wheelLabels.map((wl) => {
            const ok = wheelsIntact[wl.idx];
            return (
              <div
                key={wl.label}
                title={wl.title}
                className={`py-0.5 rounded text-center text-[9px] font-mono font-bold border transition ${
                  ok
                    ? 'bg-emerald-950/70 border-emerald-500/60 text-emerald-300'
                    : 'bg-rose-950/80 border-rose-500/80 text-rose-300 line-through'
                }`}
              >
                {wl.label} {ok ? '●' : '✕'}
              </div>
            );
          })}
        </div>
      </div>

      {/* 3. Main Body (Core Frame + Steel Armor) Durability */}
      <div className="space-y-1.5 pt-0.5 border-t border-slate-800/80">
        <div className="space-y-0.5">
          <div className="flex items-center justify-between text-[10px]">
            <span className="flex items-center gap-1 font-bold text-slate-200">
              <Shield className={`w-3 h-3 ${corePct <= 30 ? 'text-rose-400' : 'text-cyan-400'}`} />
              주요 몸체 (코어)
            </span>
            <span className={`font-mono font-bold ${getTextColor(corePct)}`}>
              {corePct}%{coreStat ? ` (${coreStat.intact}/${coreStat.total})` : ''}
            </span>
          </div>
          <div className="w-full h-1.5 bg-slate-800 rounded-full overflow-hidden">
            <div
              className={`h-full transition-all duration-150 ${getBarColor(corePct)}`}
              style={{ width: `${Math.max(0, Math.min(100, corePct))}%` }}
            />
          </div>
        </div>

        <div className="space-y-0.5">
          <div className="flex items-center justify-between text-[10px]">
            <span className="text-slate-400 font-semibold pl-4">강철 외장갑</span>
            <span className={`font-mono font-bold ${getTextColor(armorPct)}`}>
              {armorPct}%{armorStat ? ` (${armorStat.intact}/${armorStat.total})` : ''}
            </span>
          </div>
          <div className="w-full h-1.5 bg-slate-800 rounded-full overflow-hidden">
            <div
              className={`h-full transition-all duration-150 ${getBarColor(armorPct)}`}
              style={{ width: `${Math.max(0, Math.min(100, armorPct))}%` }}
            />
          </div>
        </div>
      </div>

      {/* Critical warning line when weapon is destroyed or only 1 wheel remains */}
      {(weaponDestroyed || intactWheelCount <= 1 || corePct <= 25) && (
        <div className="flex items-center gap-1.5 px-2 py-1 rounded-lg bg-rose-950/80 border border-rose-500/60 text-[10px] font-bold text-rose-200">
          <AlertTriangle className="w-3.5 h-3.5 text-rose-400 shrink-0" />
          <span className="truncate">
            {corePct <= 25
              ? '코어 위험! 몸체 보호 필요'
              : intactWheelCount <= 1
              ? '바퀴 상실! 이동 불가 K.O. 임박'
              : '무기 파괴됨! 상대 무기도 파괴 시 무승부'}
          </span>
        </div>
      )}
    </div>
  );
};
