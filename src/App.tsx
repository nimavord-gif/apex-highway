import { useCallback, useEffect, useRef, useState } from 'react';
import { GarageOverlay } from './components/GarageOverlay';
import { RacingHud } from './components/RacingHud';
import { SpeedLines } from './components/SpeedLines';
import { RacingEngine } from './game/engine';
import type { CarModelId, HudSnapshot } from './game/types';
import { CAR_SPECS, PAINT_COLORS } from './game/types';

const INITIAL_HUD: HudSnapshot = {
  phase: 'garage',
  speedKmh: 0,
  maxSpeedKmh: CAR_SPECS.car_sport_1.maxSpeedKmh,
  gear: 1,
  nitro: 100,
  isBoosting: false,
  isDrifting: false,
  score: 0,
  bestScore: 0,
  distanceKm: 0,
  topSpeedKmh: 0,
  nearMissCount: 0,
  nearMissCombo: 0,
  nearMissTimer: 0,
  lastNearMiss: null,
  cameraMode: 'chase',
  garageOrbitActive: true,
  highBeams: false,
  muted: false,
  crashReason: null,
  isNewBest: false,
};

export default function App() {
  const mountRef = useRef<HTMLDivElement | null>(null);
  const engineRef = useRef<RacingEngine | null>(null);

  const [selectedCar, setSelectedCar] = useState<CarModelId>('car_sport_1');
  const [selectedPaint, setSelectedPaint] = useState<string>(PAINT_COLORS[0].hex);
  const [hud, setHud] = useState<HudSnapshot>(INITIAL_HUD);
  const [webglError, setWebglError] = useState<string | null>(null);

  useEffect(() => {
    const container = mountRef.current;
    if (!container) return;

    try {
      const engine = new RacingEngine(
        container,
        'car_sport_1',
        PAINT_COLORS[0].hex,
        (snapshot) => setHud(snapshot),
      );
      engineRef.current = engine;
    } catch {
      setWebglError('WebGL is unavailable in this browser. Enable hardware acceleration to play.');
    }

    return () => {
      engineRef.current?.dispose();
      engineRef.current = null;
    };
  }, []);

  const handleSelectCar = useCallback(
    (id: CarModelId) => {
      setSelectedCar(id);
      void engineRef.current?.swapPlayerCar(id, selectedPaint);
    },
    [selectedPaint],
  );

  const handleSelectPaint = useCallback((hex: string) => {
    setSelectedPaint(hex);
    engineRef.current?.setPaintColor(hex);
  }, []);

  const handlePlay = useCallback(() => {
    engineRef.current?.startGame();
  }, []);

  const handleToggleOrbit = useCallback(() => {
    engineRef.current?.toggleGarageOrbit();
  }, []);

  const handleToggleMute = useCallback(() => {
    engineRef.current?.toggleMute();
  }, []);

  const handleCycleCamera = useCallback(() => {
    engineRef.current?.cycleCamera();
  }, []);

  const handleTogglePause = useCallback(() => {
    engineRef.current?.togglePause();
  }, []);

  const handleOpenGarage = useCallback(() => {
    engineRef.current?.returnToGarage();
  }, []);

  const handleTouchControl = useCallback(
    (key: 'left' | 'right' | 'up' | 'down' | 'brake' | 'nitro', active: boolean) => {
      engineRef.current?.setTouchInput(key, active);
    },
    [],
  );

  const handleToggleHighBeams = useCallback(() => {
    engineRef.current?.toggleHighBeams();
  }, []);

  const handleHorn = useCallback(() => {
    engineRef.current?.triggerHorn();
  }, []);

  const speedLineIntensity =
    hud.phase === 'playing'
      ? hud.isBoosting
        ? 1
        : Math.max(0, (hud.speedKmh - 205) / 110)
      : 0;

  return (
    <main className="relative h-full w-full overflow-hidden bg-[#0d1015]">
      {/* Isolated WebGL canvas mount — sibling React HUD updates never tear down Three.js */}
      <div ref={mountRef} className="absolute inset-0 h-full w-full" />

      {webglError && (
        <div className="fixed inset-0 z-30 flex items-center justify-center bg-[#0d1015] p-6">
          <div className="max-w-sm rounded-lg border border-white/15 bg-[#151a22] p-6 text-center">
            <h1 className="font-display text-xl font-bold text-white">Apex Highway</h1>
            <p className="mt-2 text-sm text-white/75">{webglError}</p>
          </div>
        </div>
      )}

      {!webglError && (
        <>
          <SpeedLines intensity={speedLineIntensity} boosting={hud.isBoosting} />

          {hud.phase === 'garage' ? (
            <GarageOverlay
              selectedCar={selectedCar}
              selectedPaint={selectedPaint}
              bestScore={hud.bestScore}
              orbitActive={hud.garageOrbitActive}
              muted={hud.muted}
              onSelectCar={handleSelectCar}
              onSelectPaint={handleSelectPaint}
              onToggleOrbit={handleToggleOrbit}
              onToggleMute={handleToggleMute}
              onPlay={handlePlay}
            />
          ) : (
            <RacingHud
              hud={hud}
              onCycleCamera={handleCycleCamera}
              onTogglePause={handleTogglePause}
              onToggleMute={handleToggleMute}
              onRestart={handlePlay}
              onOpenGarage={handleOpenGarage}
              onTouchControl={handleTouchControl}
              onToggleHighBeams={handleToggleHighBeams}
              onHorn={handleHorn}
            />
          )}
        </>
      )}
    </main>
  );
}
