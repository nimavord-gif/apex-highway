import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';

export const LANE_WIDTH = 3.7;
export const LANE_COUNT = 4;
export const CARRIAGEWAY_WIDTH = LANE_WIDTH * LANE_COUNT; // 14.8m
export const SHOULDER_WIDTH = 2.4;
export const ROAD_TOTAL_WIDTH = CARRIAGEWAY_WIDTH + SHOULDER_WIDTH * 2; // 19.6m
export const GUARDRAIL_HALF_X = ROAD_TOTAL_WIDTH / 2 - 0.15; // 9.65m
export const PLAYER_MAX_X = GUARDRAIL_HALF_X - 1.25; // keeps car clear of rail mesh

export const LANE_CENTERS: number[] = [
  -1.5 * LANE_WIDTH, // -5.55
  -0.5 * LANE_WIDTH, // -1.85
  0.5 * LANE_WIDTH,  // +1.85
  1.5 * LANE_WIDTH,  // +5.55
];

const CHUNK_LENGTH = 80;
const CHUNK_COUNT = 5; // 400m visible highway loop (ultra-light CPU/GPU)

export interface HighwayWorld {
  group: THREE.Group;
  skyMesh: THREE.Mesh;
  distantGroup: THREE.Group;
  update(playerZ: number): void;
  dispose(): void;
}

function createAsphaltTextures(maxAnisotropy: number): { albedo: THREE.CanvasTexture; roughness: THREE.CanvasTexture } {
  const width = 1024;
  const height = 1024;

  // 1. Albedo Canvas (color + lane markings + rumble strips + tire wear)
  const colorCanvas = document.createElement('canvas');
  colorCanvas.width = width;
  colorCanvas.height = height;
  const ctx = colorCanvas.getContext('2d')!;

  // Base dark mineral asphalt
  ctx.fillStyle = '#2d3036';
  ctx.fillRect(0, 0, width, height);

  // Subtle aggregate grain noise
  const img = ctx.getImageData(0, 0, width, height);
  const data = img.data;
  for (let i = 0; i < data.length; i += 4) {
    const n = (Math.random() - 0.5) * 20;
    const fine = Math.random() > 0.985 ? 16 : 0;
    data[i] = Math.min(255, Math.max(0, data[i] + n + fine));
    data[i + 1] = Math.min(255, Math.max(0, data[i + 1] + n + fine));
    data[i + 2] = Math.min(255, Math.max(0, data[i + 2] + n + fine));
  }
  ctx.putImageData(img, 0, 0);

  // Helper converting world X (-ROAD_TOTAL_WIDTH/2..+ROAD_TOTAL_WIDTH/2) to pixel X
  const xToPx = (wx: number) => ((wx + ROAD_TOTAL_WIDTH / 2) / ROAD_TOTAL_WIDTH) * width;

  // Slightly warmer weathered shoulders
  const shoulderPx = (SHOULDER_WIDTH / ROAD_TOTAL_WIDTH) * width;
  ctx.fillStyle = 'rgba(42, 39, 36, 0.38)';
  ctx.fillRect(0, 0, shoulderPx, height);
  ctx.fillRect(width - shoulderPx, 0, shoulderPx, height);

  // Subtle darkened tire wear bands along each lane center
  for (const laneX of LANE_CENTERS) {
    for (const trackOffset of [-0.78, 0.78]) {
      const px = xToPx(laneX + trackOffset);
      const grad = ctx.createLinearGradient(px - 26, 0, px + 26, 0);
      grad.addColorStop(0, 'rgba(18, 20, 24, 0)');
      grad.addColorStop(0.5, 'rgba(16, 18, 22, 0.34)');
      grad.addColorStop(1, 'rgba(18, 20, 24, 0)');
      ctx.fillStyle = grad;
      ctx.fillRect(px - 26, 0, 52, height);
    }
  }

  // Rumble strips along outer edges of shoulders
  const rumbleStripeCount = 16;
  const rumbleH = height / rumbleStripeCount;
  for (let i = 0; i < rumbleStripeCount; i++) {
    ctx.fillStyle = i % 2 === 0 ? '#a82924' : '#dedcd6';
    ctx.fillRect(xToPx(-ROAD_TOTAL_WIDTH / 2 + 0.15), i * rumbleH, 24, rumbleH);
    ctx.fillRect(xToPx(ROAD_TOTAL_WIDTH / 2 - 0.15) - 24, i * rumbleH, 24, rumbleH);
  }

  // Solid edge lines (amber left shoulder edge, crisp white right edge)
  ctx.fillStyle = '#e5a93b';
  ctx.fillRect(xToPx(-CARRIAGEWAY_WIDTH / 2 - 0.12), 0, 9, height);
  ctx.fillStyle = '#e8e6e0';
  ctx.fillRect(xToPx(CARRIAGEWAY_WIDTH / 2 - 0.04), 0, 9, height);

  // Dashed lane dividers between the 4 lanes
  ctx.fillStyle = '#e4e2dc';
  const dashes = 4;
  const dashSpacing = height / dashes;
  const dashLen = dashSpacing * 0.42;
  for (const dividerX of [-LANE_WIDTH, 0, LANE_WIDTH]) {
    const px = xToPx(dividerX) - 4;
    for (let d = 0; d < dashes; d++) {
      ctx.fillRect(px, d * dashSpacing + dashSpacing * 0.18, 8, dashLen);
    }
  }

  // Subtle asphalt expansion seam lines for visual speed cues
  ctx.fillStyle = 'rgba(18, 20, 24, 0.28)';
  ctx.fillRect(0, height * 0.5, width, 3);

  const albedo = new THREE.CanvasTexture(colorCanvas);
  albedo.colorSpace = THREE.SRGBColorSpace;
  albedo.wrapS = THREE.ClampToEdgeWrapping;
  albedo.wrapT = THREE.RepeatWrapping;
  albedo.repeat.set(1, CHUNK_LENGTH / 26);
  albedo.anisotropy = maxAnisotropy;

  // 2. Roughness map (linear space) — tire tracks slightly glossier in golden sun
  const roughCanvas = document.createElement('canvas');
  roughCanvas.width = 512;
  roughCanvas.height = 512;
  const rctx = roughCanvas.getContext('2d')!;
  rctx.fillStyle = '#d4d4d4'; // rough ~0.83 asphalt
  rctx.fillRect(0, 0, 512, 512);
  for (const laneX of LANE_CENTERS) {
    for (const trackOffset of [-0.78, 0.78]) {
      const px = ((laneX + trackOffset + ROAD_TOTAL_WIDTH / 2) / ROAD_TOTAL_WIDTH) * 512;
      const grad = rctx.createLinearGradient(px - 14, 0, px + 14, 0);
      grad.addColorStop(0, 'rgba(145, 145, 145, 0)');
      grad.addColorStop(0.5, 'rgba(130, 130, 130, 0.65)');
      grad.addColorStop(1, 'rgba(145, 145, 145, 0)');
      rctx.fillStyle = grad;
      rctx.fillRect(px - 14, 0, 28, 512);
    }
  }
  const roughness = new THREE.CanvasTexture(roughCanvas);
  roughness.wrapS = THREE.ClampToEdgeWrapping;
  roughness.wrapT = THREE.RepeatWrapping;
  roughness.repeat.set(1, CHUNK_LENGTH / 26);
  roughness.anisotropy = maxAnisotropy;

  return { albedo, roughness };
}

function createRoadSignTexture(primary: string, secondary: string): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = 1024;
  canvas.height = 256;
  const ctx = canvas.getContext('2d')!;

  ctx.fillStyle = '#0f4c36';
  ctx.fillRect(0, 0, 1024, 256);

  ctx.strokeStyle = '#eef2f5';
  ctx.lineWidth = 10;
  ctx.strokeRect(18, 18, 988, 220);

  ctx.fillStyle = '#f4f6f8';
  ctx.font = '700 84px "Plus Jakarta Sans", system-ui, sans-serif';
  ctx.textBaseline = 'middle';
  ctx.fillText(primary, 62, 108);

  ctx.fillStyle = '#d7e3dd';
  ctx.font = '600 44px "Plus Jakarta Sans", system-ui, sans-serif';
  ctx.fillText(secondary, 62, 184);

  // Subtle right-side exit arrow
  ctx.fillStyle = '#f4f6f8';
  ctx.font = '700 92px system-ui, sans-serif';
  ctx.textAlign = 'right';
  ctx.fillText('↑', 950, 130);

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

function createGroundTexture(): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = 256;
  canvas.height = 256;
  const ctx = canvas.getContext('2d')!;
  ctx.fillStyle = '#736552';
  ctx.fillRect(0, 0, 256, 256);
  const img = ctx.getImageData(0, 0, 256, 256);
  const d = img.data;
  for (let i = 0; i < d.length; i += 4) {
    const n = (Math.random() - 0.5) * 24;
    d[i] = Math.min(255, Math.max(0, d[i] + n));
    d[i + 1] = Math.min(255, Math.max(0, d[i + 1] + n * 0.9));
    d[i + 2] = Math.min(255, Math.max(0, d[i + 2] + n * 0.72));
  }
  ctx.putImageData(img, 0, 0);
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(4, 3);
  return tex;
}

function createGoldenHourSky(): THREE.Mesh {
  const skyGeo = new THREE.SphereGeometry(620, 32, 24);
  const skyMat = new THREE.ShaderMaterial({
    side: THREE.BackSide,
    depthWrite: false,
    uniforms: {
      uTopColor: { value: new THREE.Color('#274870') },
      uMidColor: { value: new THREE.Color('#7f93a8') },
      uHorizonColor: { value: new THREE.Color('#e6b78d') },
      uSunGlowColor: { value: new THREE.Color('#ffe8c4') },
      uSunDir: { value: new THREE.Vector3(-0.42, 0.16, -0.89).normalize() },
    },
    vertexShader: `
      varying vec3 vWorldDir;
      void main() {
        vec4 worldPos = modelMatrix * vec4(position, 1.0);
        vWorldDir = normalize(position);
        gl_Position = projectionMatrix * viewMatrix * worldPos;
      }
    `,
    fragmentShader: `
      uniform vec3 uTopColor;
      uniform vec3 uMidColor;
      uniform vec3 uHorizonColor;
      uniform vec3 uSunGlowColor;
      uniform vec3 uSunDir;
      varying vec3 vWorldDir;
      void main() {
        vec3 dir = normalize(vWorldDir);
        float h = clamp(dir.y, 0.0, 1.0);
        vec3 col = mix(uHorizonColor, uMidColor, smoothstep(0.0, 0.28, h));
        col = mix(col, uTopColor, smoothstep(0.22, 0.85, h));

        // Soft low golden-hour sun disc & atmospheric scattering halo
        float sunDot = max(dot(dir, normalize(uSunDir)), 0.0);
        col += uSunGlowColor * pow(sunDot, 10.0) * 0.42;
        col += vec3(1.0, 0.96, 0.88) * smoothstep(0.9965, 0.9992, sunDot) * 1.45;

        // Slightly muted warm ground hemisphere below horizon
        if (dir.y < 0.0) {
          col = mix(uHorizonColor * 0.78, vec3(0.30, 0.26, 0.22), clamp(-dir.y * 4.0, 0.0, 1.0));
        }
        gl_FragColor = vec4(col, 1.0);
      }
    `,
  });
  const mesh = new THREE.Mesh(skyGeo, skyMat);
  mesh.frustumCulled = false;
  return mesh;
}

function buildDistantHorizon(): THREE.Group {
  const distant = new THREE.Group();

  // Layered distant coastal mountain range silhouettes
  const mountainMatFar = new THREE.MeshStandardMaterial({
    color: 0x6f7380,
    roughness: 0.95,
    metalness: 0.02,
    fog: true,
  });
  const mountainMatNear = new THREE.MeshStandardMaterial({
    color: 0x5c5b59,
    roughness: 0.94,
    metalness: 0.02,
    fog: true,
  });

  const peaks: Array<[number, number, number, number, number, boolean]> = [
    [-220, 48, -370, 145, 96, false],
    [-95, 62, -410, 165, 124, false],
    [45, 52, -420, 155, 104, false],
    [195, 66, -390, 175, 132, false],
    [-310, 38, -260, 125, 76, true],
    [-235, 32, -165, 110, 64, true],
    [255, 36, -210, 130, 72, true],
    [285, 30, -90, 115, 60, true],
    [-255, 28, 120, 120, 56, true],
    [255, 30, 110, 120, 60, true],
  ];

  for (const [x, y, z, radius, height, isNear] of peaks) {
    const geo = new THREE.ConeGeometry(radius, height, 7);
    const mesh = new THREE.Mesh(geo, isNear ? mountainMatNear : mountainMatFar);
    mesh.position.set(x, y - 8, z);
    mesh.rotation.y = x * 0.03;
    mesh.scale.set(1.25, 1, 0.72);
    distant.add(mesh);
  }

  // Distant golden-lit city skyline towers on the far right/left horizon
  const towerMat = new THREE.MeshStandardMaterial({
    color: 0x4b5563,
    roughness: 0.42,
    metalness: 0.58,
    fog: true,
  });
  const towerMatWarm = new THREE.MeshStandardMaterial({
    color: 0x625a52,
    roughness: 0.36,
    metalness: 0.5,
    fog: true,
  });

  const skylineCount = 34;
  for (let i = 0; i < skylineCount; i++) {
    const side = i % 2 === 0 ? -1 : 1;
    const tx = side * (62 + ((i * 29) % 135));
    const tz = -335 - ((i * 19) % 55);
    const tw = 12 + ((i * 7) % 14);
    const td = 12 + ((i * 11) % 12);
    const th = 28 + ((i * 37) % 72);
    const mesh = new THREE.Mesh(
      new THREE.BoxGeometry(tw, th, td),
      i % 3 === 0 ? towerMatWarm : towerMat,
    );
    mesh.position.set(tx, th / 2 - 4, tz);
    distant.add(mesh);
  }

  return distant;
}

export function createHighwayWorld(maxAnisotropy: number): HighwayWorld {
  const group = new THREE.Group();
  const skyMesh = createGoldenHourSky();
  const distantGroup = buildDistantHorizon();

  const { albedo: roadAlbedo, roughness: roadRoughness } = createAsphaltTextures(maxAnisotropy);
  const groundTex = createGroundTexture();

  const roadMat = new THREE.MeshStandardMaterial({
    map: roadAlbedo,
    roughnessMap: roadRoughness,
    roughness: 1.0,
    metalness: 0.06,
  });

  const groundMat = new THREE.MeshStandardMaterial({
    map: groundTex,
    roughness: 0.96,
    metalness: 0.02,
  });

  const barrierConcreteMat = new THREE.MeshStandardMaterial({
    color: 0x8e8d88,
    roughness: 0.85,
    metalness: 0.05,
  });

  const railMetalMat = new THREE.MeshStandardMaterial({
    color: 0xb6bec8,
    roughness: 0.34,
    metalness: 0.82,
  });

  const poleMat = new THREE.MeshStandardMaterial({
    color: 0x565e68,
    roughness: 0.42,
    metalness: 0.78,
  });

  const lampGlowMat = new THREE.MeshStandardMaterial({
    color: 0xfff0cc,
    emissive: 0xffd280,
    emissiveIntensity: 1.4,
    roughness: 0.2,
  });

  const reflectorAmberMat = new THREE.MeshStandardMaterial({
    color: 0xf59e0b,
    emissive: 0xd97706,
    emissiveIntensity: 0.7,
    roughness: 0.3,
  });

  const trunkMat = new THREE.MeshStandardMaterial({ color: 0x564332, roughness: 0.92, metalness: 0.02 });
  const foliageMat = new THREE.MeshStandardMaterial({ color: 0x4b5d3b, roughness: 0.88, metalness: 0.02 });

  const signTextures = [
    createRoadSignTexture('BAYVIEW  HWY 101', 'DOWNTOWN  12 KM'),
    createRoadSignTexture('COASTAL EXPRESS', 'AIRPORT EXIT  3 KM'),
    createRoadSignTexture('HARBOR BRIDGE', 'NORTHBOUND  8 KM'),
  ];

  // Shared geometries across all chunks
  const roadGeo = new THREE.PlaneGeometry(ROAD_TOTAL_WIDTH, CHUNK_LENGTH);
  roadGeo.rotateX(-Math.PI / 2);

  const groundGeo = new THREE.PlaneGeometry(240, CHUNK_LENGTH);
  groundGeo.rotateX(-Math.PI / 2);

  const railBeamGeo = new THREE.BoxGeometry(0.18, 0.34, CHUNK_LENGTH);
  const barrierBaseGeo = new THREE.BoxGeometry(0.45, 0.56, CHUNK_LENGTH);
  const postGeo = new THREE.BoxGeometry(0.14, 0.88, 0.14);
  const reflectorGeo = new THREE.BoxGeometry(0.08, 0.18, 0.05);

  const lampPoleGeo = new THREE.CylinderGeometry(0.11, 0.16, 9.2, 8);
  const lampArmGeo = new THREE.BoxGeometry(2.6, 0.14, 0.16);
  const lampHeadGeo = new THREE.BoxGeometry(0.85, 0.14, 0.36);

  const gantryPillarGeo = new THREE.CylinderGeometry(0.28, 0.34, 8.6, 10);
  const gantryBeamGeo = new THREE.BoxGeometry(ROAD_TOTAL_WIDTH + 3.2, 0.55, 0.55);
  const signGeo = new THREE.PlaneGeometry(9.6, 2.4);

  const trunkGeo = new THREE.CylinderGeometry(0.22, 0.36, 3.2, 6);
  const canopyGeo = new THREE.ConeGeometry(2.1, 5.4, 7);

  const chunks: THREE.Group[] = [];

  for (let c = 0; c < CHUNK_COUNT; c++) {
    const chunk = new THREE.Group();
    const zOffset = -c * CHUNK_LENGTH + CHUNK_LENGTH;
    chunk.position.z = zOffset;

    // 1. Roadway asphalt deck (Y = 0)
    const road = new THREE.Mesh(roadGeo, roadMat);
    road.receiveShadow = true;
    chunk.add(road);

    // 2. Surrounding warm desert-coastal terrain flanks (offset slightly below road Y = -0.08)
    for (const side of [-1, 1]) {
      const flank = new THREE.Mesh(groundGeo, groundMat);
      flank.position.set(side * (ROAD_TOTAL_WIDTH / 2 + 120), -0.08, 0);
      flank.receiveShadow = true;
      chunk.add(flank);
    }

    // 3. Outer concrete jersey curb + metallic W-beam guardrail
    for (const side of [-1, 1]) {
      const railX = side * (ROAD_TOTAL_WIDTH / 2 + 0.12);
      const base = new THREE.Mesh(barrierBaseGeo, barrierConcreteMat);
      base.position.set(railX + side * 0.25, 0.28, 0);
      base.receiveShadow = true;
      chunk.add(base);

      const beam = new THREE.Mesh(railBeamGeo, railMetalMat);
      beam.position.set(railX, 0.78, 0);
      beam.castShadow = true;
      chunk.add(beam);

      // Guardrail posts & amber reflectors
      const postCount = 8;
      for (let p = 0; p < postCount; p++) {
        const pz = -CHUNK_LENGTH / 2 + (p + 0.5) * (CHUNK_LENGTH / postCount);
        const post = new THREE.Mesh(postGeo, poleMat);
        post.position.set(railX + side * 0.14, 0.44, pz);
        chunk.add(post);

        if (p % 2 === 0) {
          const refl = new THREE.Mesh(reflectorGeo, reflectorAmberMat);
          refl.position.set(railX - side * 0.10, 0.80, pz);
          chunk.add(refl);
        }
      }
    }

    // 4. Streetlights on both sides (2 pairs per 80m chunk)
    for (const lz of [-20, 20]) {
      for (const side of [-1, 1]) {
        const px = side * (ROAD_TOTAL_WIDTH / 2 + 1.05);
        const pole = new THREE.Mesh(lampPoleGeo, poleMat);
        pole.position.set(px, 4.6, lz);
        pole.castShadow = true;
        chunk.add(pole);

        const arm = new THREE.Mesh(lampArmGeo, poleMat);
        arm.position.set(px - side * 1.25, 9.1, lz);
        chunk.add(arm);

        const head = new THREE.Mesh(lampHeadGeo, lampGlowMat);
        head.position.set(px - side * 2.35, 9.0, lz);
        chunk.add(head);
      }
    }

    // 5. Overhead steel highway gantry sign every 3rd chunk
    if (c % 3 === 1) {
      const signTex = signTextures[Math.floor(c / 3) % signTextures.length];
      const signMat = new THREE.MeshStandardMaterial({
        map: signTex,
        roughness: 0.38,
        metalness: 0.15,
      });

      for (const side of [-1, 1]) {
        const pillar = new THREE.Mesh(gantryPillarGeo, poleMat);
        pillar.position.set(side * (ROAD_TOTAL_WIDTH / 2 + 1.2), 4.3, 0);
        pillar.castShadow = true;
        chunk.add(pillar);
      }
      const truss = new THREE.Mesh(gantryBeamGeo, poleMat);
      truss.position.set(0, 8.2, 0);
      truss.castShadow = true;
      chunk.add(truss);

      const board = new THREE.Mesh(signGeo, signMat);
      board.position.set(0, 8.2, 0.32);
      chunk.add(board);

      const boardBack = new THREE.Mesh(
        new THREE.BoxGeometry(9.65, 2.45, 0.12),
        poleMat,
      );
      boardBack.position.set(0, 8.2, 0.24);
      chunk.add(boardBack);
    }

    // 6. Real Japanese street buildings lining both sides (loaded asynchronously from /models/street/*.glb)
    const sidewalkMat = new THREE.MeshStandardMaterial({ color: 0x52565e, roughness: 0.88, metalness: 0.05 });
    const sidewalkGeo = new THREE.BoxGeometry(11.5, 0.22, CHUNK_LENGTH);
    for (const side of [-1, 1]) {
      const sw = new THREE.Mesh(sidewalkGeo, sidewalkMat);
      sw.position.set(side * (ROAD_TOTAL_WIDTH / 2 + 6.2), 0.03, 0);
      sw.receiveShadow = true;
      chunk.add(sw);
    }

    // Push a few subtle pines far back behind the buildings for depth
    const treeCount = 6;
    const trunks = new THREE.InstancedMesh(trunkGeo, trunkMat, treeCount);
    const canopies = new THREE.InstancedMesh(canopyGeo, foliageMat, treeCount);
    const dummy = new THREE.Object3D();
    const tint = new THREE.Color();

    for (let t = 0; t < treeCount; t++) {
      const side = t % 2 === 0 ? -1 : 1;
      const seed = (c * 31 + t * 17) % 100;
      const tx = side * (ROAD_TOTAL_WIDTH / 2 + 30 + (seed % 28));
      const tz = -CHUNK_LENGTH / 2 + (t / treeCount) * CHUNK_LENGTH + ((seed % 7) - 3.5);
      const scale = 0.95 + ((seed % 35) / 100);

      dummy.position.set(tx, 1.5 * scale, tz);
      dummy.scale.set(scale, scale, scale);
      dummy.rotation.set(0, seed * 0.1, 0);
      dummy.updateMatrix();
      trunks.setMatrixAt(t, dummy.matrix);

      dummy.position.set(tx, 4.4 * scale, tz);
      dummy.updateMatrix();
      canopies.setMatrixAt(t, dummy.matrix);

      tint.setHSL(0.24 + (seed % 10) * 0.005, 0.24, 0.22 + (seed % 12) * 0.008);
      canopies.setColorAt(t, tint);
    }
    trunks.instanceMatrix.needsUpdate = true;
    canopies.instanceMatrix.needsUpdate = true;
    if (canopies.instanceColor) canopies.instanceColor.needsUpdate = true;
    trunks.computeBoundingSphere();
    canopies.computeBoundingSphere();
    chunk.add(trunks);
    chunk.add(canopies);

    group.add(chunk);
    chunks.push(chunk);
  }

  // Load Japanese street modular building GLBs and place them neatly along both sides of every chunk
  const streetLoader = new GLTFLoader();
  const streetFiles = [
    'jp_shop_ramen.glb',
    'jp_shop_liquor.glb',
    'jp_house_1.glb',
    'jp_house_2.glb',
    'jp_house_3.glb',
    'jp_house_4.glb',
  ];

  let disposed = false;
  Promise.all(
    streetFiles.map(
      (file) =>
        new Promise<THREE.Group | null>((resolve) => {
          streetLoader.load(
            `/models/street/${file}`,
            (gltf) => {
              const scene = gltf.scene;
              scene.traverse((child) => {
                if (child instanceof THREE.Mesh) {
                  child.castShadow = false;
                  child.receiveShadow = true;
                }
              });
              // Scale up slightly (~1.45x) so buildings feel grand beside a 4-lane highway
              scene.scale.setScalar(1.45);
              scene.updateMatrixWorld(true);
              const box = new THREE.Box3().setFromObject(scene);
              scene.position.y -= box.min.y;
              resolve(scene);
            },
            undefined,
            () => resolve(null),
          );
        }),
    ),
  ).then((loaded) => {
    if (disposed) return;
    const prefabs = loaded.filter((p): p is THREE.Group => p !== null);
    if (prefabs.length === 0) return;

    const slotsPerSide = 2; // 2 evenly spaced Japanese buildings per side per chunk (20 total, smooth FPS)
    const sidewalkInnerEdge = ROAD_TOTAL_WIDTH / 2 + 1.95;
    for (let c = 0; c < chunks.length; c++) {
      const chunk = chunks[c];
      for (const side of [-1, 1]) {
        for (let s = 0; s < slotsPerSide; s++) {
          const idx = (c * 5 + s * 3 + (side === 1 ? 2 : 0)) % prefabs.length;
          const b = prefabs[idx].clone(true);
          // Slight natural variation in scale & setback while keeping building flush on sidewalk
          const scaleVar = 1.05 + ((c * 13 + s * 7 + (side === 1 ? 5 : 0)) % 16) * 0.01;
          b.scale.multiplyScalar(scaleVar);
          b.rotation.y = side === -1 ? Math.PI / 2 : -Math.PI / 2;
          b.updateMatrixWorld(true);
          const box = new THREE.Box3().setFromObject(b);
          const size = new THREE.Vector3();
          box.getSize(size);
          const setback = ((c * 11 + s * 5 + (side === 1 ? 3 : 0)) % 4) * 0.45;
          const halfDepth = size.x * 0.5;
          const bz = -CHUNK_LENGTH / 2 + (s + 0.5) * (CHUNK_LENGTH / slotsPerSide);
          const bx = side * (sidewalkInnerEdge + halfDepth + setback);
          b.position.x += bx - (box.min.x + box.max.x) * 0.5;
          b.position.y += 0.14 - box.min.y;
          b.position.z += bz - (box.min.z + box.max.z) * 0.5;
          chunk.add(b);
        }
      }
    }
  });

  return {
    group,
    skyMesh,
    distantGroup,
    update(playerZ: number) {
      // Keep sky dome & distant horizon centered with the player for endless depth
      skyMesh.position.set(0, 0, playerZ);
      distantGroup.position.set(0, 0, playerZ);

      // Recycle chunks that fall behind the camera ahead to the far horizon
      const totalLength = CHUNK_COUNT * CHUNK_LENGTH;
      const recycleBehind = playerZ + CHUNK_LENGTH * 1.4;
      for (const chunk of chunks) {
        if (chunk.position.z > recycleBehind) {
          chunk.position.z -= totalLength;
        } else if (chunk.position.z < playerZ - totalLength + CHUNK_LENGTH * 1.4) {
          chunk.position.z += totalLength;
        }
      }
    },
    dispose() {
      disposed = true;
      roadAlbedo.dispose();
      roadRoughness.dispose();
      groundTex.dispose();
      signTextures.forEach((t) => t.dispose());
      group.traverse((obj) => {
        if (obj instanceof THREE.Mesh || obj instanceof THREE.InstancedMesh) {
          obj.geometry.dispose();
          if (Array.isArray(obj.material)) obj.material.forEach((m) => m.dispose());
          else obj.material.dispose();
        }
      });
    },
  };
}
