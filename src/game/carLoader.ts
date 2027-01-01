import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import type { CarModelId, ModelConfig } from './types';
import { PAINT_COLORS } from './types';

/**
 * Per-model configuration for swapping in custom GLB files later.
 * Place your GLB files at `/public/models/<modelId>.glb` so Vite serves them
 * at `/models/<modelId>.glb`.
 *
 * Adjust `yawOffset` (radians) if a custom GLB faces +Z, +X, or -X instead of -Z.
 * Adjust `targetLength` (meters) to match real-world proportions automatically.
 */
export const MODEL_CONFIG: Record<string, ModelConfig> = {
  car_kia: {
    yawOffset: -Math.PI / 2,
    targetLength: 4.53,
    paintColor: '#b51a24',
  },
  car_lada: {
    yawOffset: -Math.PI / 2,
    targetLength: 4.41,
    paintColor: '#c87316',
  },
  car_evoque: {
    yawOffset: 0,
    targetLength: 4.65,
    paintColor: '#9e1c24',
  },
  car_sport_1: {
    yawOffset: -Math.PI / 2,
    targetLength: 4.52,
    paintColor: '#b51a24',
  },
  car_sedan_1: {
    yawOffset: -Math.PI / 2,
    targetLength: 4.72,
    paintColor: '#a8b0ba',
  },
  car_suv_1: {
    yawOffset: -Math.PI / 2,
    targetLength: 4.82,
    paintColor: '#14488a',
  },
  lp_sport: {
    yawOffset: Math.PI,
    targetLength: 4.81,
    paintColor: '#c87316',
  },
  lp_sedan: {
    yawOffset: Math.PI,
    targetLength: 4.98,
    paintColor: '#14488a',
  },
  lp_hatch: {
    yawOffset: Math.PI,
    targetLength: 4.71,
    paintColor: '#b51a24',
  },
  lp_van: {
    yawOffset: Math.PI,
    targetLength: 5.37,
    paintColor: '#e6e8ec',
  },
};

const DEFAULT_CONFIG: ModelConfig = {
  yawOffset: 0,
  targetLength: 4.55,
  paintColor: '#b51a24',
};

const gltfLoader = new GLTFLoader();
const missingModels = new Set<string>();
const glbCache = new Map<string, THREE.Group>();

let cachedShadowTexture: THREE.CanvasTexture | null = null;
let cachedFlameTexture: THREE.CanvasTexture | null = null;

function getContactShadowTexture(): THREE.CanvasTexture {
  if (cachedShadowTexture) return cachedShadowTexture;
  const canvas = document.createElement('canvas');
  canvas.width = 256;
  canvas.height = 512;
  const ctx = canvas.getContext('2d')!;
  ctx.clearRect(0, 0, canvas.width, canvas.height);

  // Soft elongated elliptical ground occlusion shadow beneath the chassis
  const grad = ctx.createRadialGradient(128, 256, 18, 128, 256, 122);
  grad.addColorStop(0, 'rgba(6, 7, 10, 0.72)');
  grad.addColorStop(0.55, 'rgba(6, 7, 10, 0.42)');
  grad.addColorStop(0.82, 'rgba(6, 7, 10, 0.14)');
  grad.addColorStop(1, 'rgba(6, 7, 10, 0)');

  ctx.save();
  ctx.scale(1, 2);
  ctx.fillStyle = grad;
  ctx.beginPath();
  ctx.arc(128, 128, 122, 0, Math.PI * 2);
  ctx.fill();
  ctx.restore();

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  cachedShadowTexture = tex;
  return tex;
}

function getFlameTexture(): THREE.CanvasTexture {
  if (cachedFlameTexture) return cachedFlameTexture;
  const canvas = document.createElement('canvas');
  canvas.width = 128;
  canvas.height = 256;
  const ctx = canvas.getContext('2d')!;
  const grad = ctx.createLinearGradient(0, 0, 0, 256);
  grad.addColorStop(0, 'rgba(220, 245, 255, 0.98)');
  grad.addColorStop(0.25, 'rgba(85, 195, 255, 0.88)');
  grad.addColorStop(0.65, 'rgba(35, 120, 255, 0.42)');
  grad.addColorStop(1, 'rgba(15, 60, 220, 0)');
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, 128, 256);

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  cachedFlameTexture = tex;
  return tex;
}

function createPaintMaterial(paintHex: string): THREE.MeshStandardMaterial {
  const preset = PAINT_COLORS.find((p) => p.hex.toLowerCase() === paintHex.toLowerCase());
  const isSilverOrWhite =
    paintHex.toLowerCase() === '#a8b0ba' || paintHex.toLowerCase() === '#e6e8ec';
  return new THREE.MeshStandardMaterial({
    color: new THREE.Color(paintHex),
    metalness: isSilverOrWhite ? 0.5 : preset ? Math.min(preset.metalness, 0.55) : 0.48,
    roughness: preset ? Math.max(preset.roughness, 0.26) : 0.28,
    envMapIntensity: 0.72,
  });
}

function isLikelyBodyMesh(mesh: THREE.Mesh): boolean {
  const mat = Array.isArray(mesh.material) ? mesh.material[0] : mesh.material;
  const combined = `${mesh.name} ${mat?.name ?? ''}`.toLowerCase();

  // Explicit exclusions for trim, tires, glass, lights, and interior parts
  const excluded = [
    'wheel', 'tire', 'tyre', 'rim', 'alloy', 'brake', 'caliper', 'disc', 'rotor',
    'glass', 'window', 'windshield', 'windscreen', 'mirror_glass',
    'light', 'lamp', 'headlight', 'taillight', 'indicator', 'emissive', 'glow',
    'grille', 'grill', 'exhaust', 'chrome', 'trim', 'plastic', 'rubber',
    'interior', 'seat', 'dash', 'steering', 'plate', 'shadow', 'underbody', 'chassis',
  ];
  if (excluded.some((token) => combined.includes(token))) {
    return false;
  }

  const included = ['body', 'paint', 'chassis_paint', 'hull', 'shell', 'door', 'hood', 'bonnet', 'fender', 'roof', 'bumper', 'spoiler', 'car_paint', 'kyzov'];
  if (included.some((token) => combined.includes(token))) {
    return true;
  }
  return false;
}

function normalizeAndGround(group: THREE.Group, targetLength: number, yawOffset: number, yOffset = 0): { width: number; height: number; length: number } {
  const inner = new THREE.Group();
  while (group.children.length > 0) {
    inner.add(group.children[0]);
  }
  inner.rotation.y = yawOffset;
  group.add(inner);

  inner.updateMatrixWorld(true);
  const rawBox = new THREE.Box3().setFromObject(inner);
  const rawSize = new THREE.Vector3();
  rawBox.getSize(rawSize);

  const maxHoriz = Math.max(rawSize.z, rawSize.x, 0.001);
  const scaleFactor = targetLength / maxHoriz;
  inner.scale.setScalar(scaleFactor);

  inner.updateMatrixWorld(true);
  const scaledBox = new THREE.Box3().setFromObject(inner);
  const center = new THREE.Vector3();
  scaledBox.getCenter(center);

  // Center X/Z at origin and rest bottom flush at Y = 0
  inner.position.x -= center.x;
  inner.position.z -= center.z;
  inner.position.y -= scaledBox.min.y - yOffset;

  inner.updateMatrixWorld(true);
  const finalBox = new THREE.Box3().setFromObject(inner);
  const finalSize = new THREE.Vector3();
  finalBox.getSize(finalSize);

  return { width: finalSize.x, height: finalSize.y, length: finalSize.z };
}

function attachContactShadow(group: THREE.Group, width: number, length: number): void {
  const shadowMat = new THREE.MeshBasicMaterial({
    map: getContactShadowTexture(),
    transparent: true,
    depthWrite: false,
    opacity: 0.9,
  });
  const shadowGeo = new THREE.PlaneGeometry(width * 1.38, length * 1.24);
  shadowGeo.rotateX(-Math.PI / 2);
  const shadowMesh = new THREE.Mesh(shadowGeo, shadowMat);
  shadowMesh.position.y = 0.025;
  shadowMesh.name = '__contact_shadow';
  shadowMesh.renderOrder = 1;
  group.add(shadowMesh);
}

/**
 * Updates paint color and clearcoat PBR finish on an already-loaded car group.
 */
export function applyPaintToCar(car: THREE.Group, paintHex: string): void {
  const preset = PAINT_COLORS.find((p) => p.hex.toLowerCase() === paintHex.toLowerCase());
  const color = new THREE.Color(paintHex);
  const metalness = preset ? preset.metalness : 0.72;
  const roughness = preset ? preset.roughness : 0.22;

  const paintMeshes = car.userData.paintMeshes as THREE.Mesh[] | undefined;
  if (paintMeshes && paintMeshes.length > 0) {
    for (const mesh of paintMeshes) {
      const mat = mesh.material;
      if (mat instanceof THREE.MeshPhysicalMaterial) {
        mat.color.copy(color);
        mat.metalness = metalness;
        mat.roughness = roughness;
        mat.clearcoat = 1.0;
        mat.clearcoatRoughness = 0.06;
        mat.needsUpdate = true;
      } else if (mat instanceof THREE.MeshStandardMaterial) {
        mesh.material = createPaintMaterial(paintHex);
      }
    }
    return;
  }

  // Fallback traversal for custom GLB models where paintMeshes weren't pre-tagged
  car.traverse((child) => {
    if (!(child instanceof THREE.Mesh)) return;
    if (child.name.startsWith('__')) return;
    if (isLikelyBodyMesh(child)) {
      child.material = createPaintMaterial(paintHex);
    }
  });
}

export function setBrakeLights(car: THREE.Group, intensity: number, lightsOn = false): void {
  const brakeMeshes = car.userData.brakeLightMeshes as THREE.Mesh[] | undefined;
  if (brakeMeshes) {
    const isBraking = intensity > 1.5;
    for (const mesh of brakeMeshes) {
      const mat = mesh.material;
      if (mat instanceof THREE.MeshStandardMaterial) {
        if (isBraking) {
          // Deep saturated pure crimson red when braking (avoid ACES highlight desaturation)
          mat.color.setHex(0xd60000);
          mat.emissive.setHex(0xff0000);
          mat.emissiveIntensity = 1.55;
        } else if (lightsOn) {
          // Soft rose-pink running tail-light synced with headlights
          mat.color.setHex(0xb8506e);
          mat.emissive.setHex(0xc94266);
          mat.emissiveIntensity = 0.55;
        } else {
          // Unlit dark ruby lens when headlights are off
          mat.color.setHex(0x45121c);
          mat.emissive.setHex(0x000000);
          mat.emissiveIntensity = 0;
        }
      }
    }
  }
}

let cachedBeamTexture: THREE.CanvasTexture | null = null;

function getHeadlightBeamTexture(): THREE.CanvasTexture {
  if (cachedBeamTexture) return cachedBeamTexture;
  const canvas = document.createElement('canvas');
  canvas.width = 256;
  canvas.height = 256;
  const ctx = canvas.getContext('2d')!;
  ctx.clearRect(0, 0, 256, 256);

  // Two soft overlapping feathered headlight pools projecting forward clearly past the bumper
  const drawBeam = (cx: number) => {
    ctx.save();
    ctx.translate(cx, 250);
    ctx.scale(0.68, 1.0);
    const grad = ctx.createRadialGradient(0, -10, 6, 0, -110, 145);
    grad.addColorStop(0.0, 'rgba(255, 250, 228, 0.85)');
    grad.addColorStop(0.24, 'rgba(255, 242, 200, 0.52)');
    grad.addColorStop(0.54, 'rgba(255, 232, 178, 0.22)');
    grad.addColorStop(0.82, 'rgba(255, 225, 165, 0.05)');
    grad.addColorStop(1.0, 'rgba(255, 225, 165, 0.0)');
    ctx.fillStyle = grad;
    ctx.beginPath();
    ctx.arc(0, -110, 145, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();
  };

  drawBeam(84);
  drawBeam(172);

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  cachedBeamTexture = tex;
  return tex;
}

export function setHighBeams(car: THREE.Group, on: boolean): void {
  const beams = car.userData.highBeams as THREE.Group | undefined;
  if (beams) {
    beams.visible = on;
  }
  const headMeshes = car.userData.headLightMeshes as THREE.Mesh[] | undefined;
  if (headMeshes) {
    for (const mesh of headMeshes) {
      const mat = mesh.material;
      if (mat instanceof THREE.MeshStandardMaterial) {
        if (on) {
          mat.color.setHex(0xffffff);
          mat.emissive.setHex(0xfff0cc);
          mat.emissiveIntensity = 1.9;
        } else {
          mat.color.setHex(0xd0d8e4);
          mat.emissive.setHex(0x000000);
          mat.emissiveIntensity = 0;
        }
      }
    }
  }
}

function tagRealTaillightMeshes(car: THREE.Group, modelId: string): void {
  const brakeMeshes = (car.userData.brakeLightMeshes as THREE.Mesh[] | undefined) ?? [];
  const headMeshes = (car.userData.headLightMeshes as THREE.Mesh[] | undefined) ?? [];
  car.traverse((child) => {
    if (!(child instanceof THREE.Mesh)) return;
    if (child.name.startsWith('__')) return;
    const mat = Array.isArray(child.material) ? child.material[0] : child.material;
    const matName = (mat?.name ?? '').toLowerCase();
    const meshName = `${child.name} ${child.parent?.name ?? ''}`.toLowerCase();
    const name = `${meshName} ${matName}`;

    let isRealTaillight = false;
    let isRealHeadlight = false;

    if (modelId === 'car_kia') {
      // Kia Forte Koup: Mesh.020 is rear (+X), Mesh.019 is front (-X)
      const isRear = meshName.includes('020');
      const isFront = meshName.includes('019');
      if (
        matName.includes('zadfara') ||
        matName.includes('katofot') ||
        (matName.includes('kotofot') && isRear)
      ) {
        isRealTaillight = true;
      } else if (matName.includes('kotofot') && isFront) {
        isRealHeadlight = true;
      }
    } else if (modelId === 'car_lada') {
      // Lada Vesta: Mesh.097 & Mesh.073 are rear (+Y); Mesh.060 & Mesh.066 are front (-Y)
      if (matName.includes('glass_lampochka1') || (meshName.includes('073') && matName.includes('glass'))) {
        isRealTaillight = true;
      } else if (matName === 'glass_lampochka' || meshName.includes('060') && matName.includes('lampochka') || meshName.includes('066') && matName.includes('lampochka')) {
        isRealHeadlight = true;
      }
    } else if (modelId === 'car_evoque') {
      // Range Rover Evoque: Point Light 10W is at REAR (+Z)! IES Spot Light is at FRONT (-Z)!
      if (
        (matName.includes('glass') && matName.includes('red')) ||
        matName.includes('point light')
      ) {
        isRealTaillight = true;
      } else if (matName.includes('spot light')) {
        isRealHeadlight = true;
      }
    } else {
      // Fallback generic matcher for any other GLB
      isRealTaillight =
        (name.includes('glass') && name.includes('red')) ||
        name.includes('zadfara') ||
        name.includes('katofot') ||
        name.includes('taillight') ||
        name.includes('brake');
      isRealHeadlight =
        !isRealTaillight &&
        (name.includes('headlight') ||
          name.includes('spot light') ||
          (name.includes('fara') && !name.includes('zadfara')));
    }

    if (isRealTaillight && mat instanceof THREE.MeshStandardMaterial && !brakeMeshes.includes(child)) {
      const cloned = mat.clone();
      cloned.color.setHex(0x45121c);
      cloned.emissive.setHex(0x000000);
      cloned.emissiveIntensity = 0;
      cloned.roughness = 0.14;
      child.material = cloned;
      brakeMeshes.push(child);
    } else if (isRealHeadlight && mat instanceof THREE.MeshStandardMaterial && !headMeshes.includes(child)) {
      const cloned = mat.clone();
      cloned.color.setHex(0xd0d8e4);
      cloned.emissive.setHex(0x000000);
      cloned.emissiveIntensity = 0;
      cloned.roughness = 0.12;
      child.material = cloned;
      headMeshes.push(child);
    }
  });
  car.userData.brakeLightMeshes = brakeMeshes;
  car.userData.headLightMeshes = headMeshes;
}

function attachVehicleLights(
  group: THREE.Group,
  dims: { width: number; height: number; length: number },
  isPlayer: boolean,
  modelId: string,
): void {
  const frontZ = -dims.length * 0.49;

  // Bind directly to real GLB taillight & headlight lenses (ZERO dynamic light shader cost!)
  tagRealTaillightMeshes(group, modelId);

  // Only attach projected road headlight pool to the PLAYER car (0 dynamic lights!)
  if (!isPlayer) return;

  const beamGroup = new THREE.Group();
  beamGroup.name = '__high_beams';
  beamGroup.visible = false;

  // Soft feathered road-projected headlight pool proportional to the car, clearly visible ahead from Chase cam
  const poolWidth = dims.width * 2.6;
  const poolLength = dims.length * 4.5;
  const poolGeo = new THREE.PlaneGeometry(poolWidth, poolLength);
  poolGeo.rotateX(-Math.PI / 2);
  const poolMat = new THREE.MeshBasicMaterial({
    map: getHeadlightBeamTexture(),
    transparent: true,
    opacity: 0.85,
    blending: THREE.AdditiveBlending,
    depthWrite: false,
  });
  const pool = new THREE.Mesh(poolGeo, poolMat);
  pool.position.set(0, 0.04, frontZ - poolLength * 0.5 + 0.25);
  beamGroup.add(pool);

  group.add(beamGroup);
  group.userData.highBeams = beamGroup;
}

export function setNitroFlames(car: THREE.Group, intensity: number): void {
  const flames = car.userData.nitroFlames as THREE.Mesh[] | undefined;
  if (!flames) return;
  const visible = intensity > 0.02;
  for (const flame of flames) {
    flame.visible = visible;
    if (visible) {
      const jitter = 0.85 + Math.random() * 0.35;
      flame.scale.set(0.75 + intensity * 0.3, intensity * jitter * 1.45, 0.75 + intensity * 0.3);
      const mat = flame.material as THREE.MeshBasicMaterial;
      mat.opacity = Math.min(0.92, intensity * 0.85);
    }
  }
}

export function spinCarWheels(car: THREE.Group, angleDelta: number, steerAngle = 0): void {
  const wheels = car.userData.wheels as Array<{ spin: THREE.Object3D; steer?: THREE.Object3D }> | undefined;
  if (!wheels) return;
  for (const w of wheels) {
    w.spin.rotation.x += angleDelta;
    if (w.steer) {
      w.steer.rotation.y = steerAngle;
    }
  }
}

async function tryLoadGlb(modelId: string): Promise<THREE.Group | null> {
  if (missingModels.has(modelId)) return null;
  if (glbCache.has(modelId)) {
    return glbCache.get(modelId)!.clone(true);
  }

  const url = `/models/${modelId}.glb`;
  try {
    // Check with fetch first so Vite SPA's index.html fallback doesn't trigger confusing parse errors
    const res = await fetch(url, { method: 'GET' });
    const contentType = res.headers.get('content-type') ?? '';
    if (!res.ok || contentType.includes('text/html')) {
      missingModels.add(modelId);
      return null;
    }
    const buffer = await res.arrayBuffer();
    if (buffer.byteLength < 12) {
      missingModels.add(modelId);
      return null;
    }
    // Check glTF binary magic header "glTF" (0x46546C67)
    const magic = new DataView(buffer).getUint32(0, true);
    if (magic !== 0x46546c67) {
      missingModels.add(modelId);
      return null;
    }

    const gltf = await new Promise<{ scene: THREE.Group }>((resolve, reject) => {
      gltfLoader.parse(buffer, '/models/', resolve, reject);
    });

    glbCache.set(modelId, gltf.scene);
    return gltf.scene.clone(true);
  } catch {
    missingModels.add(modelId);
    return null;
  }
}

// ============================================================================
// High-detail procedural composite fallback vehicles (12+ parts per vehicle)
// Facing -Z (forward), centered on X/Z, bottom resting flush at Y = 0
// ============================================================================

interface ProfileConfig {
  width: number;
  length: number;
  wheelRadius: number;
  wheelWidth: number;
  wheelBase: number;
  trackWidth: number;
  groundClearance: number;
  sidePoints: Array<[number, number]>; // [z_forward_negative, y]
  cabinPoints: Array<[number, number]>;
  hasWing: boolean;
  hasRoofRails: boolean;
  hasChromeTrim: boolean;
  quadExhaust: boolean;
  archCladding: boolean;
}

const VEHICLE_PROFILES: Partial<Record<CarModelId, ProfileConfig>> & { car_sport_1: ProfileConfig } = {
  car_sport_1: {
    width: 1.98,
    length: 4.52,
    wheelRadius: 0.34,
    wheelWidth: 0.28,
    wheelBase: 2.74,
    trackWidth: 1.72,
    groundClearance: 0.14,
    // z: negative = front bumper, positive = rear bumper
    sidePoints: [
      [-2.24, 0.20],
      [-2.26, 0.44],
      [-2.10, 0.64],
      [-1.50, 0.78],
      [-0.88, 0.84],
      [1.15, 0.88],
      [1.92, 0.86],
      [2.20, 0.72],
      [2.24, 0.42],
      [2.16, 0.20],
    ],
    cabinPoints: [
      [-0.86, 0.80],
      [-0.22, 1.24],
      [0.52, 1.26],
      [1.46, 0.88],
      [1.42, 0.80],
    ],
    hasWing: true,
    hasRoofRails: false,
    hasChromeTrim: false,
    quadExhaust: true,
    archCladding: false,
  },
  car_sedan_1: {
    width: 1.92,
    length: 4.72,
    wheelRadius: 0.35,
    wheelWidth: 0.24,
    wheelBase: 2.86,
    trackWidth: 1.66,
    groundClearance: 0.17,
    sidePoints: [
      [-2.34, 0.24],
      [-2.36, 0.54],
      [-2.18, 0.78],
      [-1.45, 0.88],
      [-0.85, 0.92],
      [1.30, 0.95],
      [2.10, 0.90],
      [2.32, 0.78],
      [2.34, 0.44],
      [2.24, 0.24],
    ],
    cabinPoints: [
      [-0.92, 0.88],
      [-0.36, 1.42],
      [0.86, 1.42],
      [1.50, 0.94],
      [1.45, 0.86],
    ],
    hasWing: false,
    hasRoofRails: false,
    hasChromeTrim: true,
    quadExhaust: false,
    archCladding: false,
  },
  car_suv_1: {
    width: 2.04,
    length: 4.82,
    wheelRadius: 0.42,
    wheelWidth: 0.28,
    wheelBase: 2.94,
    trackWidth: 1.76,
    groundClearance: 0.26,
    sidePoints: [
      [-2.38, 0.34],
      [-2.40, 0.72],
      [-2.24, 1.02],
      [-1.50, 1.12],
      [-0.92, 1.14],
      [2.10, 1.14],
      [2.36, 1.04],
      [2.40, 0.56],
      [2.26, 0.32],
    ],
    cabinPoints: [
      [-0.98, 1.09],
      [-0.42, 1.72],
      [1.76, 1.72],
      [2.22, 1.12],
      [2.18, 1.06],
    ],
    hasWing: false,
    hasRoofRails: true,
    hasChromeTrim: false,
    quadExhaust: false,
    archCladding: true,
  },
};

function createExtrudedProfile(points: Array<[number, number]>, width: number, bevel = 0.08): THREE.ExtrudeGeometry {
  const shape = new THREE.Shape();
  // We draw in 2D (x = -z so after rotating Y by Math.PI/2, local +X aligns to -Z or +Z cleanly)
  shape.moveTo(points[0][0], points[0][1]);
  for (let i = 1; i < points.length; i++) {
    shape.lineTo(points[i][0], points[i][1]);
  }
  shape.closePath();

  const innerDepth = Math.max(0.1, width - bevel * 2);
  const geo = new THREE.ExtrudeGeometry(shape, {
    depth: innerDepth,
    bevelEnabled: true,
    bevelThickness: bevel,
    bevelSize: bevel * 0.72,
    bevelSegments: 4,
    curveSegments: 8,
  });

  // Center depth along Z then rotate Y so shape's X axis aligns with world +Z
  geo.translate(0, 0, -innerDepth / 2);
  geo.rotateY(-Math.PI / 2);
  geo.computeVertexNormals();
  return geo;
}

function buildWheelAssembly(radius: number, width: number, spokeCount: number, isFront: boolean, isLeft: boolean): { root: THREE.Group; spin: THREE.Group; steer?: THREE.Group } {
  const root = new THREE.Group();
  const steer = isFront ? new THREE.Group() : undefined;
  const spin = new THREE.Group();

  const tireMat = new THREE.MeshStandardMaterial({
    color: 0x16181c,
    roughness: 0.88,
    metalness: 0.05,
  });
  const alloyMat = new THREE.MeshStandardMaterial({
    color: 0xc2c8d2,
    roughness: 0.22,
    metalness: 0.92,
  });
  const darkAlloyMat = new THREE.MeshStandardMaterial({
    color: 0x262a31,
    roughness: 0.34,
    metalness: 0.82,
  });
  const rotorMat = new THREE.MeshStandardMaterial({
    color: 0x8b9098,
    roughness: 0.42,
    metalness: 0.88,
  });
  const caliperMat = new THREE.MeshStandardMaterial({
    color: 0xb92226,
    roughness: 0.35,
    metalness: 0.45,
  });

  // Outer rubber tire
  const tireGeo = new THREE.CylinderGeometry(radius, radius, width, 28);
  tireGeo.rotateZ(Math.PI / 2);
  const tire = new THREE.Mesh(tireGeo, tireMat);
  tire.castShadow = true;
  tire.receiveShadow = true;
  spin.add(tire);

  // Recessed rim barrel
  const rimRadius = radius * 0.68;
  const barrelGeo = new THREE.CylinderGeometry(rimRadius, rimRadius, width * 0.86, 24);
  barrelGeo.rotateZ(Math.PI / 2);
  const barrel = new THREE.Mesh(barrelGeo, darkAlloyMat);
  spin.add(barrel);

  // Outer lip ring
  const sideSign = isLeft ? -1 : 1;
  const lipGeo = new THREE.TorusGeometry(rimRadius * 0.96, radius * 0.04, 10, 28);
  lipGeo.rotateY(Math.PI / 2);
  const lip = new THREE.Mesh(lipGeo, alloyMat);
  lip.position.x = sideSign * (width * 0.44);
  spin.add(lip);

  // Hub cap
  const hubGeo = new THREE.CylinderGeometry(rimRadius * 0.25, rimRadius * 0.25, width * 0.96, 16);
  hubGeo.rotateZ(Math.PI / 2);
  const hub = new THREE.Mesh(hubGeo, alloyMat);
  spin.add(hub);

  // Metallic spokes
  const spokeGeo = new THREE.BoxGeometry(width * 0.12, rimRadius * 0.92, rimRadius * 0.13);
  for (let i = 0; i < spokeCount; i++) {
    const angle = (i / spokeCount) * Math.PI * 2;
    const spoke = new THREE.Mesh(spokeGeo, alloyMat);
    spoke.position.set(
      sideSign * (width * 0.40),
      Math.cos(angle) * rimRadius * 0.48,
      Math.sin(angle) * rimRadius * 0.48,
    );
    spoke.rotation.x = -angle;
    spin.add(spoke);
  }

  // Brake disc rotor (spins with wheel)
  const rotorGeo = new THREE.CylinderGeometry(rimRadius * 0.72, rimRadius * 0.72, 0.03, 20);
  rotorGeo.rotateZ(Math.PI / 2);
  const rotor = new THREE.Mesh(rotorGeo, rotorMat);
  rotor.position.x = sideSign * (width * 0.08);
  spin.add(rotor);

  // Fixed red brake caliper inside the rim
  const caliperGeo = new THREE.BoxGeometry(0.08, rimRadius * 0.42, rimRadius * 0.22);
  const caliper = new THREE.Mesh(caliperGeo, caliperMat);
  caliper.position.set(sideSign * (width * 0.12), rimRadius * 0.24, -rimRadius * 0.42);

  if (steer) {
    steer.add(spin);
    steer.add(caliper);
    root.add(steer);
  } else {
    root.add(spin);
    root.add(caliper);
  }

  return { root, spin, steer };
}

function buildProceduralCar(modelId: CarModelId, paintHex: string): THREE.Group {
  const spec = VEHICLE_PROFILES[modelId] ?? VEHICLE_PROFILES.car_sport_1;
  const car = new THREE.Group();
  const paintMeshes: THREE.Mesh[] = [];
  const brakeLightMeshes: THREE.Mesh[] = [];
  const nitroFlames: THREE.Mesh[] = [];
  const wheels: Array<{ spin: THREE.Object3D; steer?: THREE.Object3D }> = [];

  const paintMat = createPaintMaterial(paintHex);
  const glassMat = new THREE.MeshPhysicalMaterial({
    color: 0x101824,
    metalness: 0.15,
    roughness: 0.06,
    clearcoat: 1.0,
    clearcoatRoughness: 0.04,
    reflectivity: 1.0,
    envMapIntensity: 1.6,
  });
  const trimMat = new THREE.MeshStandardMaterial({
    color: 0x14171c,
    roughness: 0.62,
    metalness: 0.25,
  });
  const carbonMat = new THREE.MeshStandardMaterial({
    color: 0x1c1f24,
    roughness: 0.36,
    metalness: 0.52,
  });
  const chromeMat = new THREE.MeshStandardMaterial({
    color: 0xd8dee6,
    roughness: 0.12,
    metalness: 0.96,
  });
  const headlightMat = new THREE.MeshStandardMaterial({
    color: 0xf4f8ff,
    emissive: 0xdceeff,
    emissiveIntensity: 2.2,
    roughness: 0.1,
    metalness: 0.1,
  });
  const taillightMat = new THREE.MeshStandardMaterial({
    color: 0x8f0d14,
    emissive: 0xff1e24,
    emissiveIntensity: 1.35,
    roughness: 0.14,
    metalness: 0.12,
  });

  // 1. Primary sculpted lower hull (ExtrudeGeometry with smooth bevels)
  const hullGeo = createExtrudedProfile(spec.sidePoints, spec.width, 0.11);
  const hull = new THREE.Mesh(hullGeo, paintMat);
  hull.castShadow = true;
  hull.receiveShadow = true;
  car.add(hull);
  paintMeshes.push(hull);

  // 2. Sculpted cabin greenhouse (tinted glass inner shell + painted roof cap)
  const cabinGeo = createExtrudedProfile(spec.cabinPoints, spec.width * 0.80, 0.06);
  const cabin = new THREE.Mesh(cabinGeo, glassMat);
  cabin.castShadow = true;
  cabin.receiveShadow = true;
  car.add(cabin);

  // Roof cap panel matching paint
  const roofStart = spec.cabinPoints[1][0];
  const roofEnd = spec.cabinPoints[2][0];
  const roofY = spec.cabinPoints[1][1];
  const roofLen = Math.max(0.5, roofEnd - roofStart + 0.12);
  const roofGeo = new THREE.BoxGeometry(spec.width * 0.68, 0.07, roofLen);
  const roof = new THREE.Mesh(roofGeo, paintMat);
  roof.position.set(0, roofY + 0.025, (roofStart + roofEnd) / 2);
  roof.castShadow = true;
  car.add(roof);
  paintMeshes.push(roof);

  // 3. Dark underbody sill & front splitter
  const frontZ = spec.sidePoints[0][0];
  const rearZ = spec.sidePoints[spec.sidePoints.length - 2][0];
  const sillGeo = new THREE.BoxGeometry(spec.width * 0.94, 0.09, spec.length * 0.94);
  const sill = new THREE.Mesh(sillGeo, trimMat);
  sill.position.set(0, spec.groundClearance + 0.05, 0);
  car.add(sill);

  const splitterGeo = new THREE.BoxGeometry(spec.width * 0.98, 0.06, 0.34);
  const splitter = new THREE.Mesh(splitterGeo, carbonMat);
  splitter.position.set(0, spec.groundClearance + 0.04, frontZ - 0.02);
  car.add(splitter);

  // 4. Front grille & air intakes
  const grilleY = spec.groundClearance + (modelId === 'car_suv_1' ? 0.38 : 0.24);
  const grilleH = modelId === 'car_suv_1' ? 0.32 : 0.19;
  const grilleGeo = new THREE.BoxGeometry(spec.width * 0.56, grilleH, 0.10);
  const grille = new THREE.Mesh(grilleGeo, trimMat);
  grille.position.set(0, grilleY, frontZ - 0.03);
  car.add(grille);

  // Subtle metallic horizontal grille bar
  const barGeo = new THREE.BoxGeometry(spec.width * 0.54, 0.025, 0.11);
  const grilleBar = new THREE.Mesh(barGeo, chromeMat);
  grilleBar.position.set(0, grilleY + 0.02, frontZ - 0.035);
  car.add(grilleBar);

  // 5. Recessed LED Headlights (left & right)
  const headY = spec.groundClearance + (modelId === 'car_suv_1' ? 0.56 : 0.38);
  const headGeo = new THREE.BoxGeometry(0.42, 0.09, 0.14);
  for (const side of [-1, 1]) {
    const hl = new THREE.Mesh(headGeo, headlightMat);
    hl.position.set(side * (spec.width * 0.36), headY, frontZ + 0.03);
    hl.rotation.y = side * -0.18;
    car.add(hl);
  }

  // 6. Full-width LED taillight bar & side brake lamps
  const tailY = spec.sidePoints[spec.sidePoints.length - 3][1] - 0.10;
  const tailBarGeo = new THREE.BoxGeometry(spec.width * 0.84, 0.055, 0.08);
  const tailBar = new THREE.Mesh(tailBarGeo, taillightMat.clone());
  tailBar.position.set(0, tailY, rearZ + 0.01);
  car.add(tailBar);
  brakeLightMeshes.push(tailBar);

  const sideTailGeo = new THREE.BoxGeometry(0.32, 0.095, 0.09);
  for (const side of [-1, 1]) {
    const tl = new THREE.Mesh(sideTailGeo, taillightMat.clone());
    tl.position.set(side * (spec.width * 0.34), tailY, rearZ + 0.02);
    car.add(tl);
    brakeLightMeshes.push(tl);
  }

  // 7. Rear diffuser & exhaust tips (+ optional nitro flame cones)
  const diffGeo = new THREE.BoxGeometry(spec.width * 0.86, 0.16, 0.16);
  const diffuser = new THREE.Mesh(diffGeo, carbonMat);
  diffuser.position.set(0, spec.groundClearance + 0.12, rearZ - 0.02);
  car.add(diffuser);

  const exhaustOffsets = spec.quadExhaust ? [-0.62, -0.46, 0.46, 0.62] : [-0.56, 0.56];
  const tipGeo = new THREE.CylinderGeometry(0.048, 0.052, 0.18, 16);
  tipGeo.rotateX(Math.PI / 2);
  const flameGeo = new THREE.ConeGeometry(0.085, 0.95, 14, 1, true);
  flameGeo.rotateX(Math.PI / 2);
  flameGeo.translate(0, 0, 0.46);
  const flameMat = new THREE.MeshBasicMaterial({
    map: getFlameTexture(),
    transparent: true,
    opacity: 0.85,
    blending: THREE.AdditiveBlending,
    depthWrite: false,
    side: THREE.DoubleSide,
  });

  for (const ex of exhaustOffsets) {
    const tip = new THREE.Mesh(tipGeo, chromeMat);
    tip.position.set(ex, spec.groundClearance + 0.12, rearZ + 0.06);
    car.add(tip);

    // Attach nitro flame cones to outer pipes
    if (Math.abs(ex) > 0.5) {
      const flame = new THREE.Mesh(flameGeo, flameMat.clone());
      flame.position.set(ex, spec.groundClearance + 0.12, rearZ + 0.12);
      flame.visible = false;
      flame.name = '__nitro_flame';
      car.add(flame);
      nitroFlames.push(flame);
    }
  }

  // 8. Rear wing spoiler (Sport Coupe)
  if (spec.hasWing) {
    const wingY = spec.sidePoints[6][1] + 0.22;
    const wingZ = rearZ - 0.26;
    const bladeGeo = new THREE.BoxGeometry(spec.width * 0.88, 0.045, 0.26);
    const blade = new THREE.Mesh(bladeGeo, carbonMat);
    blade.position.set(0, wingY, wingZ);
    blade.rotation.x = 0.12;
    blade.castShadow = true;
    car.add(blade);

    const strutGeo = new THREE.BoxGeometry(0.055, 0.24, 0.16);
    for (const side of [-1, 1]) {
      const strut = new THREE.Mesh(strutGeo, carbonMat);
      strut.position.set(side * 0.52, wingY - 0.11, wingZ - 0.02);
      car.add(strut);

      const endplateGeo = new THREE.BoxGeometry(0.03, 0.14, 0.30);
      const endplate = new THREE.Mesh(endplateGeo, paintMat);
      endplate.position.set(side * (spec.width * 0.44), wingY + 0.01, wingZ);
      car.add(endplate);
      paintMeshes.push(endplate);
    }
  }

  // 9. Roof rails (SUV) or chrome window beltline (Sedan)
  if (spec.hasRoofRails) {
    const railGeo = new THREE.BoxGeometry(0.055, 0.06, 2.05);
    for (const side of [-1, 1]) {
      const rail = new THREE.Mesh(railGeo, chromeMat);
      rail.position.set(side * (spec.width * 0.30), roofY + 0.08, 0.58);
      car.add(rail);
    }
  }

  if (spec.hasChromeTrim) {
    const beltGeo = new THREE.BoxGeometry(0.03, 0.03, 2.45);
    for (const side of [-1, 1]) {
      const belt = new THREE.Mesh(beltGeo, chromeMat);
      belt.position.set(side * (spec.width * 0.42), 0.90, 0.24);
      car.add(belt);
    }
  }

  // 10. Sculpted side mirrors
  const mirrorY = spec.cabinPoints[0][1] + 0.09;
  const mirrorZ = spec.cabinPoints[0][0] + 0.22;
  const mirrorGeo = new THREE.BoxGeometry(0.24, 0.095, 0.16);
  for (const side of [-1, 1]) {
    const mirror = new THREE.Mesh(mirrorGeo, paintMat);
    mirror.position.set(side * (spec.width * 0.51), mirrorY, mirrorZ);
    mirror.rotation.y = side * 0.25;
    mirror.castShadow = true;
    car.add(mirror);
    paintMeshes.push(mirror);
  }

  // 11. Four multi-part wheels with spokes, brake rotors, and calipers
  const halfWB = spec.wheelBase / 2;
  const halfTrack = spec.trackWidth / 2;
  const spokeCount = modelId === 'car_sedan_1' ? 7 : 5;
  const wheelPositions: Array<[number, number, boolean, boolean]> = [
    [-halfTrack, -halfWB, true, true],
    [halfTrack, -halfWB, true, false],
    [-halfTrack, halfWB, false, true],
    [halfTrack, halfWB, false, false],
  ];

  // Dark wheel well cavities so you don't see sky through the arches
  const wellGeo = new THREE.CylinderGeometry(spec.wheelRadius * 1.12, spec.wheelRadius * 1.12, spec.wheelWidth * 1.15, 20);
  wellGeo.rotateZ(Math.PI / 2);
  for (const [wx, wz, isFront, isLeft] of wheelPositions) {
    const well = new THREE.Mesh(wellGeo, trimMat);
    well.position.set(wx * 0.94, spec.wheelRadius + 0.02, wz);
    car.add(well);

    if (spec.archCladding) {
      const archGeo = new THREE.TorusGeometry(spec.wheelRadius * 1.14, 0.045, 8, 18, Math.PI);
      archGeo.rotateY(Math.PI / 2);
      const arch = new THREE.Mesh(archGeo, trimMat);
      arch.position.set(wx + (isLeft ? -0.10 : 0.10), spec.wheelRadius, wz);
      car.add(arch);
    }

    const wheel = buildWheelAssembly(spec.wheelRadius, spec.wheelWidth, spokeCount, isFront, isLeft);
    wheel.root.position.set(wx, spec.wheelRadius, wz);
    car.add(wheel.root);
    wheels.push({ spin: wheel.spin, steer: wheel.steer });
  }

  // 12. Subtle license plate frame
  const plateGeo = new THREE.BoxGeometry(0.50, 0.12, 0.04);
  const plateMat = new THREE.MeshStandardMaterial({ color: 0xe6e8ec, roughness: 0.45, metalness: 0.2 });
  const rearPlate = new THREE.Mesh(plateGeo, plateMat);
  rearPlate.position.set(0, tailY - 0.19, rearZ + 0.03);
  car.add(rearPlate);

  // Subtle hood crease accent line
  const creaseGeo = new THREE.BoxGeometry(spec.width * 0.48, 0.02, 1.05);
  const crease = new THREE.Mesh(creaseGeo, paintMat);
  crease.position.set(0, spec.sidePoints[3][1] + 0.04, -1.42);
  crease.rotation.x = 0.08;
  car.add(crease);
  paintMeshes.push(crease);

  car.userData.paintMeshes = paintMeshes;
  car.userData.brakeLightMeshes = brakeLightMeshes;
  car.userData.nitroFlames = nitroFlames;
  car.userData.wheels = wheels;

  return car;
}

/**
 * Loads a car model by ID.
 * 1. First attempts to load `/models/${modelId}.glb` with GLTFLoader.
 * 2. If missing (404 or SPA HTML fallback) or invalid, gracefully falls back to
 *    a detailed multi-part procedural car mesh with matching real-world dimensions.
 * 3. Applies `MODEL_CONFIG[modelId]` (`yawOffset`, `targetLength`, `paintColor`)
 *    and ensures the car is centered on X/Z with bottom resting flush at Y=0.
 */
export async function loadCarModel(
  modelId: string,
  paintHex?: string,
  isPlayer = false,
): Promise<THREE.Group> {
  const config = MODEL_CONFIG[modelId] ?? DEFAULT_CONFIG;
  const resolvedPaint = paintHex ?? config.paintColor;

  let car = await tryLoadGlb(modelId);
  let isCustomGlb = false;

  if (car) {
    isCustomGlb = true;
    const meshes: Array<{ mesh: THREE.Mesh; tris: number }> = [];
    car.traverse((child) => {
      if (child instanceof THREE.Mesh) {
        // Only the player car casts real sun shadows; traffic uses lightweight contact shadows!
        child.castShadow = isPlayer;
        child.receiveShadow = isPlayer;
        if (child.geometry) {
          const count = child.geometry.index
            ? child.geometry.index.count / 3
            : child.geometry.attributes.position.count / 3;
          meshes.push({ mesh: child, tris: count });
        }
      }
    });

    // Check if the GLB has only pitch-black/untitled or uniform untextured default-gray FBX exports
    const hasOnlyDarkOrUntextured = meshes.every(({ mesh }) => {
      const mats = Array.isArray(mesh.material) ? mesh.material : [mesh.material];
      return mats.every((mat) => {
        if (mat instanceof THREE.MeshStandardMaterial) {
          if (mat.map) return false;
          const lum = mat.color.r + mat.color.g + mat.color.b;
          const isDefaultGray =
            Math.abs(mat.color.r - 0.8) < 0.04 &&
            Math.abs(mat.color.g - 0.8) < 0.04 &&
            Math.abs(mat.color.b - 0.8) < 0.04;
          return lum < 0.08 || isDefaultGray || mat.name.toLowerCase().includes('carmaterial');
        }
        return true;
      });
    });

    if ((hasOnlyDarkOrUntextured) && meshes.length > 0) {
      meshes.sort((a, b) => b.tris - a.tris);
      const paintMat = createPaintMaterial(resolvedPaint);
      const tireMat = new THREE.MeshStandardMaterial({
        color: 0x15171b,
        metalness: 0.04,
        roughness: 0.9,
        envMapIntensity: 0.22,
      });
      const trimMat = new THREE.MeshStandardMaterial({
        color: 0x1e232c,
        metalness: 0.18,
        roughness: 0.62,
        envMapIntensity: 0.45,
      });
      const alloyMat = new THREE.MeshStandardMaterial({
        color: 0xaab2bf,
        metalness: 0.78,
        roughness: 0.28,
        envMapIntensity: 0.85,
      });
      const gunmetalAlloyMat = new THREE.MeshStandardMaterial({
        color: 0x3b4250,
        metalness: 0.78,
        roughness: 0.26,
        envMapIntensity: 0.88,
      });
      const chromeMat = new THREE.MeshStandardMaterial({
        color: 0xd0d8e4,
        metalness: 0.92,
        roughness: 0.16,
        envMapIntensity: 1.0,
      });
      const brakeDiscMat = new THREE.MeshStandardMaterial({
        color: 0x7b8390,
        metalness: 0.82,
        roughness: 0.36,
        envMapIntensity: 0.72,
      });
      const evoqueRoofMat = new THREE.MeshStandardMaterial({
        color: 0x10141c,
        metalness: 0.36,
        roughness: 0.14,
        envMapIntensity: 0.95,
      });
      const interiorMat = new THREE.MeshStandardMaterial({
        color: 0x181b22,
        metalness: 0.04,
        roughness: 0.82,
        envMapIntensity: 0.22,
      });
      const glassMat = new THREE.MeshStandardMaterial({
        color: 0x09101a,
        metalness: 0.22,
        roughness: 0.06,
        envMapIntensity: 1.0,
      });
      const tailMat = new THREE.MeshStandardMaterial({
        color: 0x8a1016,
        emissive: 0x52060a,
        emissiveIntensity: 0.95,
        metalness: 0.15,
        roughness: 0.18,
        envMapIntensity: 0.6,
      });
      const headMat = new THREE.MeshStandardMaterial({
        color: 0xdce4ef,
        emissive: 0xfff0cc,
        emissiveIntensity: 0.45,
        metalness: 0.1,
        roughness: 0.15,
        envMapIntensity: 0.7,
      });
      const caliperMat = new THREE.MeshStandardMaterial({
        color: 0x991b1b,
        metalness: 0.35,
        roughness: 0.4,
      });

      const paintMeshes: THREE.Mesh[] = [];
      const brakeMeshes = (car.userData.brakeLightMeshes as THREE.Mesh[] | undefined) ?? [];
      const headMeshes = (car.userData.headLightMeshes as THREE.Mesh[] | undefined) ?? [];
      meshes.forEach(({ mesh, tris }, idx) => {
        const mat = Array.isArray(mesh.material) ? mesh.material[0] : mesh.material;
        const rawMatName = (mat?.name ?? '').toLowerCase();
        const name = `${mesh.name} ${rawMatName}`.toLowerCase();

        // Exact verified taillight & headlight mapping for VW Beetle, Sedan, SUV & Evoque
        if (
          rawMatName.includes('57646867') ||
          rawMatName.includes('57646868') ||
          rawMatName.includes('57646869') ||
          rawMatName.includes('57646870') ||
          rawMatName.includes('57646823') ||
          rawMatName.includes('57646826') ||
          rawMatName.includes('57646827') ||
          rawMatName.includes('57646851') ||
          rawMatName.includes('57646852') ||
          rawMatName.includes('point light')
        ) {
          const tailClone = tailMat.clone();
          tailClone.color.setHex(0x45121c);
          tailClone.emissive.setHex(0x000000);
          tailClone.emissiveIntensity = 0;
          mesh.material = tailClone;
          brakeMeshes.push(mesh);
        } else if (
          rawMatName.includes('57646865') ||
          rawMatName.includes('57646866') ||
          rawMatName.includes('57646814') ||
          rawMatName.includes('57646843')
        ) {
          const headClone = headMat.clone();
          headClone.color.setHex(0xd0d8e4);
          headClone.emissive.setHex(0x000000);
          headClone.emissiveIntensity = 0;
          mesh.material = headClone;
          headMeshes.push(mesh);
        } else if (rawMatName.includes('57646828') || name.includes('tire') || name.includes('tyre') || name.includes('rubber')) {
          mesh.material = tireMat;
        } else if (rawMatName.includes('57646824')) {
          // Mercedes-Benz Sedan: 4 metallic silver alloy wheels
          mesh.material = alloyMat;
        } else if (rawMatName.includes('57646829')) {
          // Mercedes-Benz Sedan: brushed steel brake rotors
          mesh.material = brakeDiscMat;
        } else if (rawMatName.includes('57646817') || rawMatName.includes('57646861')) {
          // Mercedes-Benz Sedan & VW Beetle: glossy tinted glass windows
          mesh.material = glassMat;
        } else if (rawMatName.includes('57646808') || rawMatName.includes('57646813') || rawMatName.includes('57646822')) {
          // Mercedes-Benz Sedan: real metallic chrome grille, window trim & trunk bar
          mesh.material = chromeMat;
        } else if (rawMatName.includes('57646809') || rawMatName.includes('57646820') || rawMatName.includes('57646818') || rawMatName.includes('57646819')) {
          // Mercedes-Benz Sedan: metallic painted body & mirror caps
          mesh.material = paintMat;
          paintMeshes.push(mesh);
        } else if (
          rawMatName.includes('57646875') ||
          rawMatName.includes('57646876') ||
          rawMatName.includes('57646877')
        ) {
          mesh.material = alloyMat;
        } else if (name.includes('red paint') || name.includes('caliper')) {
          mesh.material = caliperMat;
        } else if (rawMatName.includes('cast iron')) {
          // Range Rover Evoque: steel brake discs
          mesh.material = brakeDiscMat;
        } else if (rawMatName.includes('zinc blue')) {
          // Range Rover Evoque: exact full-length sculpted body shell
          mesh.material = paintMat;
          paintMeshes.push(mesh);
        } else if (rawMatName.includes('silva_745532')) {
          // Range Rover Evoque: sleek gloss-black panoramic contrast roof
          mesh.material = evoqueRoofMat;
        } else if (rawMatName.includes('01___default')) {
          // Range Rover Evoque: rear hatch/pillar dark trim
          mesh.material = trimMat;
        } else if (name.includes('glass') && name.includes('red')) {
          const tailClone = tailMat.clone();
          tailClone.color.setHex(0x45121c);
          tailClone.emissive.setHex(0x000000);
          tailClone.emissiveIntensity = 0;
          mesh.material = tailClone;
          brakeMeshes.push(mesh);
        } else if (name.includes('spot light')) {
          const headClone = headMat.clone();
          headClone.color.setHex(0xd0d8e4);
          headClone.emissive.setHex(0x000000);
          headClone.emissiveIntensity = 0;
          mesh.material = headClone;
          headMeshes.push(mesh);
        } else if (name.includes('glass') || name.includes('window') || name.includes('windshield')) {
          mesh.material = glassMat;
        } else if (name.includes('chrome black')) {
          // Range Rover Evoque: sporty gunmetal metallic alloy rims
          mesh.material = gunmetalAlloyMat;
        } else if (name.includes('chrome') || name.includes('steel') || name.includes('silver')) {
          mesh.material = chromeMat;
        } else if (name.includes('leather')) {
          mesh.material = interiorMat;
        } else if (
          name.includes('black') ||
          name.includes('plastic') ||
          name.includes('anodized')
        ) {
          mesh.material = trimMat;
        } else if (isLikelyBodyMesh(mesh) || idx === 0 || tris > 3500 || name.includes('carmaterial')) {
          mesh.material = paintMat;
          paintMeshes.push(mesh);
        } else {
          mesh.material = trimMat;
        }
      });
      car.userData.paintMeshes = paintMeshes;
      car.userData.brakeLightMeshes = brakeMeshes;
      car.userData.headLightMeshes = headMeshes;
    } else {
      applyPaintToCar(car, resolvedPaint);
    }
  } else {
    const fallbackId: CarModelId =
      modelId === 'car_sedan_1' || modelId === 'car_suv_1' || modelId === 'car_sport_1'
        ? modelId
        : 'car_sport_1';
    car = buildProceduralCar(fallbackId, resolvedPaint);
  }

  const dims = normalizeAndGround(car, config.targetLength, config.yawOffset, config.yOffset ?? 0);
  attachContactShadow(car, dims.width, dims.length);
  attachVehicleLights(car, dims, isPlayer, modelId);

  car.userData.modelId = modelId;
  car.userData.isCustomGlb = isCustomGlb;
  car.userData.dimensions = dims;

  return car;
}
