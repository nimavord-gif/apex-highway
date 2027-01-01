import { Camera, Car, ChevronLeft, ChevronRight, Flame, Lightbulb, Megaphone, Pause, Play, RotateCcw, Volume2, VolumeX } from 'lucide-react';
import { useState, type PointerEvent } from 'react';
import type { HudSnapshot } from '../game/types';

type TouchKey = 'left' | 'right' | 'up' | 'down' | 'brake' | 'nitro';

interface RacingHudProps {
  hud: HudSnapshot;
  onCycleCamera: () => void;
  onTogglePause: () => void;
  onToggleMute: () => void;
  onRestart: () => void;
  onOpenGarage: () => void;
  onTouchControl: (key: TouchKey, active: boolean) => void;
  onToggleHighBeams: () => void;
  onHorn: () => void;
}

const CAMERA_LABELS = {
  chase: 'Chase',
  far: 'Far',
  hood: 'Hood',
} as const;

export function RacingHud({
  hud,
  onCycleCamera,
  onTogglePause,
  onToggleMute,
  onRestart,
  onOpenGarage,
  onTouchControl,
  onToggleHighBeams,
  onHorn,
}: RacingHudProps) {
  const [pressed, setPressed] = useState<Partial<Record<TouchKey, boolean>>>({});

  const bindTouch = (key: TouchKey) => ({
    onPointerDown: (e: PointerEvent<HTMLButtonElement>) => {
      e.preventDefault();
      e.currentTarget.setPointerCapture(e.pointerId);
      setPressed((p) => ({ ...p, [key]: true }));
      onTouchControl(key, true);
    },
    onPointerUp: (e: PointerEvent<HTMLButtonElement>) => {
      e.preventDefault();
      if (e.currentTarget.hasPointerCapture(e.pointerId)) {
        e.currentTarget.releasePointerCapture(e.pointerId);
      }
      setPressed((p) => ({ ...p, [key]: false }));
      onTouchControl(key, false);
    },
    onPointerCancel: () => {
      setPressed((p) => ({ ...p, [key]: false }));
      onTouchControl(key, false);
    },
    onLostPointerCapture: () => {
      setPressed((p) => ({ ...p, [key]: false }));
      onTouchControl(key, false);
    },
  });

  const showNearMiss =
    hud.nearMissCombo > 0 && hud.nearMissTimer > 0 && hud.lastNearMiss !== null;
  const gaugeMax = 320;
  const clampedSpeed = Math.min(gaugeMax, Math.max(0, hud.speedKmh));
  const speedAngle = -135 + (clampedSpeed / gaugeMax) * 270; // -135° to +135°
  const cx = 86;
  const cy = 86;
  const rTicksOuter = 74;
  const rArc = 67;
  const toRad = (deg: number) => ((deg - 90) * Math.PI) / 180;
  const polar = (r: number, deg: number) => ({
    x: cx + r * Math.cos(toRad(deg)),
    y: cy + r * Math.sin(toRad(deg)),
  });
  const arcPath = (r: number, startDeg: number, endDeg: number) => {
    const s = polar(r, startDeg);
    const e = polar(r, endDeg);
    const largeArc = Math.abs(endDeg - startDeg) > 180 ? 1 : 0;
    return `M ${s.x.toFixed(1)} ${s.y.toFixed(1)} A ${r} ${r} 0 ${largeArc} 1 ${e.x.toFixed(1)} ${e.y.toFixed(1)}`;
  };
  const speedTicks = [0, 20, 40, 60, 80, 100, 120, 140, 160, 180, 200, 220, 240, 260, 280, 300, 320];
  const nitroStart = 148;
  const nitroEnd = 212; // Bottom arc symmetric around 180°
  const nitroFillEnd = nitroEnd - ((nitroEnd - nitroStart) * Math.min(100, Math.max(0, hud.nitro))) / 100;

  return (
    <div className="pointer-events-none fixed inset-0 z-20 flex flex-col justify-between p-5 sm:p-6">
      {/* Top Row: Telemetry Left · Near Miss Center · Controls Right */}
      <div className="flex items-start justify-between gap-4">
        {/* Score & Distance */}
        <div className="flex items-baseline gap-5 rounded-md border border-white/12 bg-[#0d1117]/74 px-4 py-2.5">
          <div>
            <div className="text-[11px] font-medium text-white/55">Score</div>
            <div className="font-display text-2xl font-bold leading-none text-white tabular-nums">
              {hud.score.toLocaleString()}
            </div>
          </div>
          <div className="h-7 w-px bg-white/12" aria-hidden="true" />
          <div>
            <div className="text-[11px] font-medium text-white/55">Distance</div>
            <div className="font-display text-lg font-semibold leading-none text-white/95 tabular-nums">
              {hud.distanceKm.toFixed(2)} <span className="text-xs font-medium text-white/55">km</span>
            </div>
          </div>
          {hud.bestScore > 0 && (
            <>
              <div className="hidden sm:block h-7 w-px bg-white/12" aria-hidden="true" />
              <div className="hidden sm:block">
                <div className="text-[11px] font-medium text-white/55">Best</div>
                <div className="font-display text-base font-semibold leading-none text-amber-300 tabular-nums">
                  {hud.bestScore.toLocaleString()}
                </div>
              </div>
            </>
          )}
        </div>

        {/* Near-Miss Combo Badge (only visible when active) */}
        <div className="flex flex-col items-center">
          {showNearMiss && hud.lastNearMiss && (
            <div className="rounded-md border border-amber-400/55 bg-[#0d1117]/84 px-4 py-2 text-center shadow-[0_8px_24px_rgba(0,0,0,0.4)]">
              <div className="flex items-center justify-center gap-2 font-display text-sm font-bold tracking-[0.08em] text-amber-300">
                <span>Near Miss</span>
                <span className="text-white tabular-nums">×{hud.nearMissCombo}</span>
              </div>
              <div className="mt-0.5 text-[11px] font-medium text-white/75 tabular-nums">
                +{hud.lastNearMiss.bonus.toLocaleString()} · Nitro +18%
              </div>
              <div className="mt-1.5 h-0.5 w-full overflow-hidden rounded-full bg-white/15">
                <div
                  className="h-full bg-amber-400 transition-[width] duration-75"
                  style={{ width: `${Math.round(hud.nearMissTimer * 100)}%` }}
                />
              </div>
            </div>
          )}
        </div>

        {/* Top-right Action Buttons */}
        <div className="pointer-events-auto flex items-center gap-2">
          <button
            type="button"
            onClick={onToggleHighBeams}
            title="High Beams (L)"
            aria-label="Toggle High Beams"
            className={`flex h-10 w-10 items-center justify-center rounded-md border transition-colors cursor-pointer ${
              hud.highBeams
                ? 'border-amber-400 bg-amber-500/35 text-amber-200'
                : 'border-white/14 bg-[#0d1117]/74 text-white/85 hover:border-white/30 hover:text-white'
            }`}
          >
            <Lightbulb className="h-4 w-4" />
          </button>
          <button
            type="button"
            onPointerDown={(e) => { e.preventDefault(); onHorn(); }}
            title="Horn (H)"
            aria-label="Car Horn"
            className="flex h-10 w-10 items-center justify-center rounded-md border border-white/14 bg-[#0d1117]/74 text-white/85 transition-colors hover:border-white/30 hover:text-white active:scale-95 active:border-amber-400 active:text-amber-200 cursor-pointer"
          >
            <Megaphone className="h-4 w-4" />
          </button>
          <button
            type="button"
            onClick={onCycleCamera}
            title="Switch Camera (C)"
            className="flex h-10 items-center gap-1.5 rounded-md border border-white/14 bg-[#0d1117]/74 px-3 text-xs font-semibold text-white/85 transition-colors hover:border-white/30 hover:text-white cursor-pointer whitespace-nowrap"
          >
            <Camera className="h-3.5 w-3.5" />
            <span className="hidden sm:inline">{CAMERA_LABELS[hud.cameraMode]}</span>
          </button>
          <button
            type="button"
            onClick={onToggleMute}
            title={hud.muted ? 'Unmute Audio (M)' : 'Mute Audio (M)'}
            aria-label={hud.muted ? 'Unmute Audio' : 'Mute Audio'}
            className="flex h-10 w-10 items-center justify-center rounded-md border border-white/14 bg-[#0d1117]/74 text-white/85 transition-colors hover:border-white/30 hover:text-white cursor-pointer"
          >
            {hud.muted ? <VolumeX className="h-4 w-4" /> : <Volume2 className="h-4 w-4" />}
          </button>
          <button
            type="button"
            onClick={onOpenGarage}
            title="Return to Garage"
            className="flex h-10 items-center gap-1.5 rounded-md border border-white/14 bg-[#0d1117]/74 px-3 text-xs font-semibold text-white/85 transition-colors hover:border-white/30 hover:text-white cursor-pointer whitespace-nowrap"
          >
            <Car className="h-3.5 w-3.5" />
            <span className="hidden sm:inline">Garage</span>
          </button>
          <button
            type="button"
            onClick={onTogglePause}
            title={hud.phase === 'paused' ? 'Resume (Esc)' : 'Pause (Esc)'}
            aria-label={hud.phase === 'paused' ? 'Resume' : 'Pause'}
            className="flex h-10 w-10 items-center justify-center rounded-md border border-white/14 bg-[#0d1117]/74 text-white/85 transition-colors hover:border-white/30 hover:text-white cursor-pointer"
          >
            {hud.phase === 'paused' ? <Play className="h-4 w-4" /> : <Pause className="h-4 w-4" />}
          </button>
        </div>
      </div>

      {/* Center Overlays: Paused or Crashed / Game Over */}
      {hud.phase === 'paused' && (
        <div className="pointer-events-auto mx-auto w-full max-w-sm rounded-lg border border-white/16 bg-[#0d1117]/90 p-6 text-center shadow-[0_20px_50px_rgba(0,0,0,0.55)]">
          <h2 className="font-display text-2xl font-bold tracking-[0.06em] text-white">Paused</h2>
          <p className="mt-1.5 text-xs text-white/65 tabular-nums">
            Score {hud.score.toLocaleString()} · {hud.distanceKm.toFixed(2)} km
          </p>
          <div className="mt-5 flex flex-col gap-2.5">
            <button
              type="button"
              onClick={onTogglePause}
              className="flex w-full items-center justify-center gap-2 rounded-md bg-amber-500 px-4 py-2.5 font-display text-sm font-bold tracking-[0.06em] text-[#0d1117] transition-colors hover:bg-amber-400 cursor-pointer"
            >
              <Play className="h-4 w-4 fill-current" />
              Resume
            </button>
            <div className="grid grid-cols-2 gap-2.5">
              <button
                type="button"
                onClick={onRestart}
                className="flex items-center justify-center gap-1.5 rounded-md border border-white/15 bg-white/8 px-3 py-2 text-xs font-semibold text-white transition-colors hover:bg-white/14 cursor-pointer"
              >
                <RotateCcw className="h-3.5 w-3.5" />
                Restart
              </button>
              <button
                type="button"
                onClick={onOpenGarage}
                className="flex items-center justify-center gap-1.5 rounded-md border border-white/15 bg-white/8 px-3 py-2 text-xs font-semibold text-white transition-colors hover:bg-white/14 cursor-pointer"
              >
                <Car className="h-3.5 w-3.5" />
                Garage
              </button>
            </div>
          </div>
        </div>
      )}

      {hud.phase === 'gameover' && (
        <div className="pointer-events-auto mx-auto w-full max-w-md rounded-lg border border-white/16 bg-[#0d1117]/92 p-6 text-center shadow-[0_24px_60px_rgba(0,0,0,0.62)]">
          <div className="text-xs font-semibold text-red-400">
            {hud.crashReason ?? 'Run Ended'}
          </div>
          <h2 className="mt-1 font-display text-3xl font-bold tracking-[0.06em] text-white tabular-nums">
            {hud.score.toLocaleString()}
          </h2>
          <p className="mt-1 text-xs font-medium text-white/65 tabular-nums">
            {hud.isNewBest ? 'New Best Score' : `Best ${hud.bestScore.toLocaleString()}`}
          </p>

          <div className="mt-5 grid grid-cols-3 divide-x divide-white/12 border-y border-white/12 py-3">
            <div>
              <div className="text-[11px] text-white/50">Distance</div>
              <div className="font-display text-base font-semibold text-white tabular-nums">
                {hud.distanceKm.toFixed(2)} km
              </div>
            </div>
            <div>
              <div className="text-[11px] text-white/50">Top Speed</div>
              <div className="font-display text-base font-semibold text-white tabular-nums">
                {hud.topSpeedKmh} km/h
              </div>
            </div>
            <div>
              <div className="text-[11px] text-white/50">Near Misses</div>
              <div className="font-display text-base font-semibold text-amber-300 tabular-nums">
                {hud.nearMissCount}
              </div>
            </div>
          </div>

          <div className="mt-5 flex items-center gap-2.5">
            <button
              type="button"
              onClick={onRestart}
              className="flex flex-1 items-center justify-center gap-2 rounded-md bg-amber-500 px-5 py-2.5 font-display text-sm font-bold tracking-[0.06em] text-[#0d1117] transition-colors hover:bg-amber-400 cursor-pointer"
            >
              <RotateCcw className="h-4 w-4" />
              Restart (R)
            </button>
            <button
              type="button"
              onClick={onOpenGarage}
              className="flex items-center justify-center gap-1.5 rounded-md border border-white/18 bg-white/8 px-4 py-2.5 text-xs font-semibold text-white transition-colors hover:bg-white/14 cursor-pointer"
            >
              <Car className="h-4 w-4" />
              Garage
            </button>
          </div>
        </div>
      )}

      {/* Bottom Row: Mobile Steering Left · Speedometer Center · Gas/Brake/Nitro Pedals Right */}
      <div className="flex items-end justify-between gap-3">
        {/* Left Thumb: Precision Steering Buttons */}
        {hud.phase === 'playing' ? (
          <div className="pointer-events-auto flex items-center gap-2.5 select-none">
            <button
              type="button"
              aria-label="Steer Left"
              {...bindTouch('left')}
              className={`flex h-16 w-16 sm:h-[72px] sm:w-[72px] items-center justify-center rounded-xl border backdrop-blur-md touch-none transition-transform cursor-pointer ${
                pressed.left
                  ? 'scale-95 border-amber-400 bg-amber-500/35 text-white'
                  : 'border-white/22 bg-[#0d1117]/65 text-white/90 hover:bg-[#0d1117]/80'
              }`}
            >
              <ChevronLeft className="h-9 w-9" />
            </button>
            <button
              type="button"
              aria-label="Steer Right"
              {...bindTouch('right')}
              className={`flex h-16 w-16 sm:h-[72px] sm:w-[72px] items-center justify-center rounded-xl border backdrop-blur-md touch-none transition-transform cursor-pointer ${
                pressed.right
                  ? 'scale-95 border-amber-400 bg-amber-500/35 text-white'
                  : 'border-white/22 bg-[#0d1117]/65 text-white/90 hover:bg-[#0d1117]/80'
              }`}
            >
              <ChevronRight className="h-9 w-9" />
            </button>
          </div>
        ) : (
          <p className="hidden md:block text-[11px] font-medium text-white/68 drop-shadow-[0_1px_5px_rgba(0,0,0,0.65)]">
            WASD / Arrows Drive · Space Drift · Shift Nitro · C Camera · Esc Pause
          </p>
        )}

        {/* Authentic Circular Automotive Speedometer Gauge */}
        <div
          className={`relative flex items-center justify-center select-none ${
            hud.phase === 'playing' ? 'mx-auto hidden sm:flex' : 'ml-auto'
          }`}
        >
          <svg
            viewBox="0 0 172 172"
            className="h-[148px] w-[148px] sm:h-[168px] sm:w-[168px] drop-shadow-[0_10px_24px_rgba(0,0,0,0.65)]"
            aria-label={`Speed ${hud.speedKmh} km/h, Gear ${hud.gear}, Nitro ${hud.nitro}%`}
          >
            {/* Outer brushed metallic bezel & dark cockpit dial face */}
            <circle cx={cx} cy={cy} r="83" fill="#090c12" fillOpacity="0.86" stroke="rgba(255,255,255,0.22)" strokeWidth="2.5" />
            <circle cx={cx} cy={cy} r="79" fill="none" stroke="rgba(255,255,255,0.08)" strokeWidth="1" />

            {/* Background sweep track */}
            <path d={arcPath(rArc, -135, 135)} fill="none" stroke="rgba(255,255,255,0.12)" strokeWidth="5" strokeLinecap="round" />

            {/* Redline accent zone (240 - 320 km/h) */}
            <path d={arcPath(rArc, -135 + (240 / gaugeMax) * 270, 135)} fill="none" stroke="rgba(239,68,68,0.42)" strokeWidth="5" strokeLinecap="round" />

            {/* Active glowing speed sweep */}
            {clampedSpeed > 2 && (
              <path
                d={arcPath(rArc, -135, speedAngle)}
                fill="none"
                stroke={hud.isBoosting ? '#38bdf8' : clampedSpeed >= 240 ? '#ef4444' : '#f59e0b'}
                strokeWidth="5"
                strokeLinecap="round"
              />
            )}

            {/* Tick marks & major speed numbers */}
            {speedTicks.map((val) => {
              const deg = -135 + (val / gaugeMax) * 270;
              const isMajor = val % 40 === 0;
              const isRed = val >= 240;
              const p1 = polar(rTicksOuter, deg);
              const p2 = polar(isMajor ? rTicksOuter - 9 : rTicksOuter - 5, deg);
              const pt = polar(rTicksOuter - 19, deg);
              return (
                <g key={val}>
                  <line
                    x1={p1.x}
                    y1={p1.y}
                    x2={p2.x}
                    y2={p2.y}
                    stroke={isRed ? '#f87171' : isMajor ? 'rgba(255,255,255,0.9)' : 'rgba(255,255,255,0.4)'}
                    strokeWidth={isMajor ? 2 : 1.1}
                    strokeLinecap="round"
                  />
                  {isMajor && (
                    <text
                      x={pt.x}
                      y={pt.y + 3}
                      textAnchor="middle"
                      fontSize="8.5"
                      fontWeight="700"
                      fill={isRed ? '#fca5a5' : 'rgba(255,255,255,0.78)'}
                      className="font-display"
                    >
                      {val}
                    </text>
                  )}
                </g>
              );
            })}

            {/* Bottom Nitro mini-gauge arc */}
            <path d={arcPath(72, nitroStart, nitroEnd)} fill="none" stroke="rgba(255,255,255,0.14)" strokeWidth="4" strokeLinecap="round" />
            {hud.nitro > 1 && (
              <path
                d={arcPath(72, nitroFillEnd, nitroEnd)}
                fill="none"
                stroke={hud.isBoosting ? '#38bdf8' : '#fbbf24'}
                strokeWidth="4"
                strokeLinecap="round"
              />
            )}

            {/* Digital speed & gear readout inside the dial */}
            <text
              x={cx}
              y={cy + 29}
              textAnchor="middle"
              fontSize="24"
              fontWeight="800"
              fill="#ffffff"
              className="font-display tabular-nums"
            >
              {hud.speedKmh}
            </text>
            <text
              x={cx}
              y={cy + 40}
              textAnchor="middle"
              fontSize="7.5"
              fontWeight="700"
              letterSpacing="1.2"
              fill="rgba(255,255,255,0.52)"
            >
              KM/H
            </text>

            {/* Gear badge */}
            <rect x={cx - 15} y={cy - 34} width="30" height="16" rx="4" fill="rgba(245,158,11,0.18)" stroke="rgba(251,191,36,0.55)" strokeWidth="1" />
            <text
              x={cx}
              y={cy - 22.5}
              textAnchor="middle"
              fontSize="9.5"
              fontWeight="800"
              fill={hud.isDrifting ? '#f87171' : '#fcd34d'}
              className="font-display"
            >
              {hud.isDrifting ? 'DRF' : `D${hud.gear}`}
            </text>

            {/* Real rotating speedometer needle */}
            <g transform={`rotate(${speedAngle} ${cx} ${cy})`}>
              <polygon
                points={`${cx - 2.6},${cy + 14} ${cx + 2.6},${cy + 14} ${cx + 0.7},${cy - 62} ${cx - 0.7},${cy - 62}`}
                fill={hud.isBoosting ? '#38bdf8' : '#ef4444'}
              />
              <circle cx={cx} cy={cy} r="7.5" fill="#1e2430" stroke="rgba(255,255,255,0.45)" strokeWidth="1.5" />
              <circle cx={cx} cy={cy} r="2.8" fill={hud.isBoosting ? '#7dd3fc' : '#f87171'} />
            </g>

            {/* Nitro label tucked under center arc */}
            <text
              x={cx}
              y="165"
              textAnchor="middle"
              fontSize="7.5"
              fontWeight="700"
              letterSpacing="0.8"
              fill={hud.isBoosting ? '#7dd3fc' : '#fcd34d'}
            >
              N2O {hud.nitro}%
            </text>
          </svg>
        </div>

        {/* Right Thumb: Nitro + Brake + Tall Gas Pedal */}
        {hud.phase === 'playing' && (
          <div className="pointer-events-auto flex items-end gap-2.5 select-none">
            <div className="flex flex-col gap-2">
              <button
                type="button"
                aria-label="Nitro Boost"
                {...bindTouch('nitro')}
                className={`flex h-12 w-16 flex-col items-center justify-center rounded-xl border backdrop-blur-md touch-none transition-transform cursor-pointer ${
                  pressed.nitro || hud.isBoosting
                    ? 'scale-95 border-sky-400 bg-sky-500/40 text-sky-100'
                    : 'border-amber-400/40 bg-[#0d1117]/68 text-amber-300 hover:bg-[#0d1117]/85'
                }`}
              >
                <Flame className="h-4 w-4" />
                <span className="text-[10px] font-bold tabular-nums">{hud.nitro}%</span>
              </button>
              <button
                type="button"
                aria-label="Brake / Drift"
                {...bindTouch('brake')}
                className={`flex h-16 w-16 flex-col items-center justify-center rounded-xl border backdrop-blur-md touch-none transition-transform cursor-pointer ${
                  pressed.brake
                    ? 'scale-95 border-red-400 bg-red-600/45 text-white'
                    : 'border-white/22 bg-[#0d1117]/68 text-red-300 hover:bg-[#0d1117]/85'
                }`}
              >
                <span className="text-[11px] font-bold tracking-wider">BRAKE</span>
              </button>
            </div>
            <button
              type="button"
              aria-label="Gas Pedal"
              {...bindTouch('up')}
              className={`flex h-28 w-16 sm:w-[70px] flex-col items-center justify-between rounded-xl border py-3 backdrop-blur-md touch-none transition-transform cursor-pointer ${
                pressed.up
                  ? 'scale-95 border-emerald-400 bg-emerald-500/40 text-white'
                  : 'border-white/25 bg-[#0d1117]/72 text-emerald-300 hover:bg-[#0d1117]/88'
              }`}
            >
              <div className="flex flex-col gap-1.5 w-8">
                <span className="h-1 rounded-full bg-current opacity-80" />
                <span className="h-1 rounded-full bg-current opacity-65" />
                <span className="h-1 rounded-full bg-current opacity-50" />
              </div>
              <span className="text-xs font-bold tracking-widest">GAS</span>
            </button>
          </div>
        )}
      </div>
    </div>
  );
}
