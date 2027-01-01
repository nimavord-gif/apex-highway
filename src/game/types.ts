export type GamePhase = 'garage' | 'playing' | 'paused' | 'gameover';

export type CameraMode = 'chase' | 'far' | 'hood';

export type CarModelId =
  | 'car_kia'
  | 'car_lada'
  | 'car_evoque'
  | 'car_sport_1'
  | 'car_sedan_1'
  | 'car_suv_1'
  | 'lp_sport'
  | 'lp_sedan'
  | 'lp_hatch'
  | 'lp_van';

export interface PaintOption {
  id: string;
  label: string;
  hex: string;
  metalness: number;
  roughness: number;
}

export interface CarSpec {
  id: CarModelId;
  label: string;
  bodyStyle: string;
  maxSpeedKmh: number;
  acceleration: number;
  handling: number;
  nitroPower: number;
  length: number;
  width: number;
  height: number;
}

export interface ModelConfig {
  /** Rotation around Y axis in radians to align the GLB forward axis with -Z. */
  yawOffset: number;
  /** Target bumper-to-bumper length in meters used to normalize GLB scale. */
  targetLength: number;
  /** Default metallic body paint hex color. */
  paintColor: string;
  /** Extra vertical offset in meters after grounding bottom to Y=0 (rarely needed). */
  yOffset?: number;
}

export interface NearMissEvent {
  combo: number;
  bonus: number;
  timestamp: number;
}

export interface HudSnapshot {
  phase: GamePhase;
  speedKmh: number;
  maxSpeedKmh: number;
  gear: number;
  nitro: number; // 0..100
  isBoosting: boolean;
  isDrifting: boolean;
  score: number;
  bestScore: number;
  distanceKm: number;
  topSpeedKmh: number;
  nearMissCount: number;
  nearMissCombo: number;
  nearMissTimer: number; // 0..1
  lastNearMiss: NearMissEvent | null;
  cameraMode: CameraMode;
  garageOrbitActive: boolean;
  highBeams: boolean;
  muted: boolean;
  crashReason: string | null;
  isNewBest: boolean;
}

export const PAINT_COLORS: PaintOption[] = [
  { id: 'crimson', label: 'Crimson Red', hex: '#b51a24', metalness: 0.72, roughness: 0.22 },
  { id: 'sapphire', label: 'Sapphire Blue', hex: '#14488a', metalness: 0.78, roughness: 0.2 },
  { id: 'pearl', label: 'Pearl White', hex: '#e6e8ec', metalness: 0.35, roughness: 0.24 },
  { id: 'silver', label: 'Liquid Silver', hex: '#a8b0ba', metalness: 0.88, roughness: 0.18 },
  { id: 'amber', label: 'Solar Amber', hex: '#c87316', metalness: 0.76, roughness: 0.21 },
  { id: 'obsidian', label: 'Obsidian Black', hex: '#14171c', metalness: 0.82, roughness: 0.17 },
];

export const CAR_SPECS: Record<CarModelId, CarSpec> = {
  car_kia: {
    id: 'car_kia',
    label: 'Kia Koup',
    bodyStyle: 'Sport Coupe',
    maxSpeedKmh: 288,
    acceleration: 1.15,
    handling: 1.16,
    nitroPower: 1.22,
    length: 4.53,
    width: 1.98,
    height: 1.4,
  },
  car_lada: {
    id: 'car_lada',
    label: 'Lada Vesta',
    bodyStyle: 'Street Sedan',
    maxSpeedKmh: 256,
    acceleration: 1.02,
    handling: 1.06,
    nitroPower: 1.14,
    length: 4.41,
    width: 1.95,
    height: 1.5,
  },
  car_evoque: {
    id: 'car_evoque',
    label: 'Evoque',
    bodyStyle: 'Luxury SUV',
    maxSpeedKmh: 250,
    acceleration: 0.96,
    handling: 0.96,
    nitroPower: 1.14,
    length: 4.65,
    width: 2.08,
    height: 1.66,
  },
  car_sport_1: {
    id: 'car_sport_1',
    label: 'Sport',
    bodyStyle: 'GT Coupe',
    maxSpeedKmh: 295,
    acceleration: 1.18,
    handling: 1.16,
    nitroPower: 1.24,
    length: 4.52,
    width: 2.02,
    height: 1.26,
  },
  car_sedan_1: {
    id: 'car_sedan_1',
    label: 'Sedan',
    bodyStyle: 'Executive',
    maxSpeedKmh: 262,
    acceleration: 1.0,
    handling: 1.02,
    nitroPower: 1.12,
    length: 4.72,
    width: 1.94,
    height: 1.44,
  },
  car_suv_1: {
    id: 'car_suv_1',
    label: 'SUV',
    bodyStyle: 'Performance',
    maxSpeedKmh: 242,
    acceleration: 0.9,
    handling: 0.92,
    nitroPower: 1.1,
    length: 4.82,
    width: 2.08,
    height: 1.76,
  },
  lp_sport: {
    id: 'lp_sport',
    label: 'LP Coupe',
    bodyStyle: 'LowPoly GT',
    maxSpeedKmh: 282,
    acceleration: 1.12,
    handling: 1.14,
    nitroPower: 1.2,
    length: 4.81,
    width: 1.79,
    height: 1.38,
  },
  lp_sedan: {
    id: 'lp_sedan',
    label: 'LP Sedan',
    bodyStyle: 'LowPoly Street',
    maxSpeedKmh: 254,
    acceleration: 0.98,
    handling: 1.0,
    nitroPower: 1.1,
    length: 4.98,
    width: 1.9,
    height: 1.42,
  },
  lp_hatch: {
    id: 'lp_hatch',
    label: 'LP Hatch',
    bodyStyle: 'LowPoly Compact',
    maxSpeedKmh: 238,
    acceleration: 1.02,
    handling: 1.08,
    nitroPower: 1.12,
    length: 4.71,
    width: 2.0,
    height: 1.54,
  },
  lp_van: {
    id: 'lp_van',
    label: 'LP Van',
    bodyStyle: 'LowPoly Utility',
    maxSpeedKmh: 205,
    acceleration: 0.82,
    handling: 0.84,
    nitroPower: 1.08,
    length: 5.37,
    width: 2.27,
    height: 2.11,
  },
};

export const CAR_OPTIONS: CarSpec[] = [
  CAR_SPECS.car_kia,
  CAR_SPECS.car_lada,
  CAR_SPECS.car_evoque,
  CAR_SPECS.car_sport_1,
  CAR_SPECS.car_sedan_1,
  CAR_SPECS.car_suv_1,
];
