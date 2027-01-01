import { Play, RotateCw, Volume2, VolumeX } from 'lucide-react';
import type { CarModelId } from '../game/types';
import { CAR_OPTIONS, CAR_SPECS, PAINT_COLORS } from '../game/types';

interface GarageOverlayProps {
  selectedCar: CarModelId;
  selectedPaint: string;
  bestScore: number;
  orbitActive: boolean;
  muted: boolean;
  onSelectCar: (id: CarModelId) => void;
  onSelectPaint: (hex: string) => void;
  onToggleOrbit: () => void;
  onToggleMute: () => void;
  onPlay: () => void;
}

export function GarageOverlay({
  selectedCar,
  selectedPaint,
  bestScore,
  orbitActive,
  muted,
  onSelectCar,
  onSelectPaint,
  onToggleOrbit,
  onToggleMute,
  onPlay,
}: GarageOverlayProps) {
  const activeSpec = CAR_SPECS[selectedCar];
  const activePaint = PAINT_COLORS.find((p) => p.hex.toLowerCase() === selectedPaint.toLowerCase());

  return (
    <div className="pointer-events-none fixed inset-0 z-20 flex flex-col justify-between p-5 sm:p-7">
      {/* Top Bar: Minimal single wordmark + best score */}
      <div className="flex items-start justify-between gap-4">
        <div className="pointer-events-auto">
          <h1 className="font-display text-2xl sm:text-3xl font-bold tracking-[0.06em] text-white drop-shadow-[0_2px_10px_rgba(0,0,0,0.45)] whitespace-nowrap">
            Apex Highway
          </h1>
          <p className="mt-1 text-xs font-medium text-white/80 drop-shadow-[0_1px_6px_rgba(0,0,0,0.5)] tabular-nums">
            {activeSpec.bodyStyle}
            <span className="mx-2 text-white/45" aria-hidden="true">·</span>
            Top {activeSpec.maxSpeedKmh} km/h
            {bestScore > 0 && (
              <>
                <span className="mx-2 text-white/45" aria-hidden="true">·</span>
                Best {bestScore.toLocaleString()}
              </>
            )}
          </p>
        </div>

        {/* Quiet utility icons */}
        <div className="pointer-events-auto flex items-center gap-2">
          <button
            type="button"
            onClick={onToggleOrbit}
            title={orbitActive ? 'Pause Orbit Camera' : 'Resume Orbit Camera'}
            aria-label={orbitActive ? 'Pause Orbit Camera' : 'Resume Orbit Camera'}
            className={`flex h-10 w-10 items-center justify-center rounded-md border transition-colors cursor-pointer ${
              orbitActive
                ? 'bg-[#0d1117]/80 border-amber-400/60 text-amber-300'
                : 'bg-[#0d1117]/70 border-white/15 text-white/80 hover:text-white hover:border-white/30'
            }`}
          >
            <RotateCw className="h-4 w-4" />
          </button>
          <button
            type="button"
            onClick={onToggleMute}
            title={muted ? 'Unmute Audio' : 'Mute Audio'}
            aria-label={muted ? 'Unmute Audio' : 'Mute Audio'}
            className="flex h-10 w-10 items-center justify-center rounded-md border border-white/15 bg-[#0d1117]/70 text-white/80 transition-colors hover:border-white/30 hover:text-white cursor-pointer"
          >
            {muted ? <VolumeX className="h-4 w-4" /> : <Volume2 className="h-4 w-4" />}
          </button>
        </div>
      </div>

      {/* Bottom Compact Garage Dock — keeps center 3D car 100% unobstructed */}
      <div className="flex flex-col items-center gap-2.5">
        <div className="pointer-events-auto flex w-full max-w-[920px] flex-wrap items-center justify-between gap-4 rounded-lg border border-white/14 bg-[#0d1117]/82 px-4 py-3 shadow-[0_14px_38px_rgba(0,0,0,0.42)]">
          {/* Vehicle Class Selector */}
          <div className="flex flex-wrap items-center gap-1 rounded-md bg-white/6 p-1" role="group" aria-label="Select vehicle">
            {CAR_OPTIONS.map((car) => {
              const active = car.id === selectedCar;
              return (
                <button
                  key={car.id}
                  type="button"
                  onClick={() => onSelectCar(car.id)}
                  className={`px-3.5 py-2 text-xs font-semibold tracking-wide rounded transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                    active
                      ? 'bg-white text-[#0d1117]'
                      : 'text-white/75 hover:text-white hover:bg-white/8'
                  }`}
                >
                  {car.label}
                </button>
              );
            })}
          </div>

          {/* Paint Swatch Selector */}
          <div className="flex items-center gap-2.5" role="group" aria-label="Select paint finish">
            <span className="hidden md:inline text-xs font-medium text-white/65 whitespace-nowrap">
              {activePaint?.label ?? 'Paint'}
            </span>
            <div className="flex items-center gap-2">
              {PAINT_COLORS.map((swatch) => {
                const active = swatch.hex.toLowerCase() === selectedPaint.toLowerCase();
                return (
                  <button
                    key={swatch.id}
                    type="button"
                    onClick={() => onSelectPaint(swatch.hex)}
                    title={swatch.label}
                    aria-label={swatch.label}
                    aria-pressed={active}
                    className={`h-7 w-7 rounded-full border transition-transform cursor-pointer ${
                      active
                        ? 'scale-110 border-white ring-2 ring-amber-400/80 ring-offset-2 ring-offset-[#0d1117]'
                        : 'border-white/25 hover:scale-105'
                    }`}
                    style={{
                      background: `radial-gradient(circle at 32% 30%, rgba(255,255,255,0.45) 0%, ${swatch.hex} 48%, rgba(0,0,0,0.45) 100%)`,
                    }}
                  />
                );
              })}
            </div>
          </div>

          {/* Primary Play Action */}
          <button
            type="button"
            onClick={onPlay}
            className="flex items-center gap-2 rounded-md bg-amber-500 px-6 py-2.5 font-display text-sm font-bold tracking-[0.08em] text-[#0d1117] transition-colors hover:bg-amber-400 whitespace-nowrap shrink-0 cursor-pointer"
          >
            <Play className="h-4 w-4 fill-current" />
            Drive
          </button>
        </div>

        <p className="text-[11px] font-medium text-white/70 drop-shadow-[0_1px_4px_rgba(0,0,0,0.65)]">
          Drag to inspect vehicle · WASD / Arrows Drive · Space Drift · Shift Nitro · C Camera
        </p>
      </div>
    </div>
  );
}
