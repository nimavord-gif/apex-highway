import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { SoundEngine } from './audio';
import {
  applyPaintToCar,
  loadCarModel,
  setBrakeLights,
  setHighBeams,
  setNitroFlames,
  spinCarWheels,
} from './carLoader';
import {
  createHighwayWorld,
  GUARDRAIL_HALF_X,
  LANE_CENTERS,
  PLAYER_MAX_X,
  type HighwayWorld,
} from './highway';
import type {
  CameraMode,
  CarModelId,
  GamePhase,
  HudSnapshot,
  NearMissEvent,
} from './types';
import { CAR_SPECS } from './types';

const BEST_SCORE_STORAGE_KEY = 'apex_highway_best_score_v1';
const TRAFFIC_POOL_SIZE = 4;

const TRAFFIC_COLORS = [
  '#e2e6eb', // white
  '#a8b0ba', // liquid silver
  '#14488a', // sapphire blue
  '#b51a24', // crimson red
  '#c87316', // solar amber
  '#2f6b4e', // emerald green
  '#8c7352', // champagne bronze
  '#4e5866', // steel slate
];

const TRAFFIC_MODELS: CarModelId[] = [
  'car_sedan_1',
  'car_suv_1',
  'car_sport_1',
];

interface TrafficCar {
  id: number;
  mesh: THREE.Group | null;
  modelId: CarModelId;
  lane: number;
  targetLane: number;
  x: number;
  z: number;
  speedMs: number; // meters/sec forward (-Z)
  width: number;
  length: number;
  nearMissAwarded: boolean;
}

interface DustParticle {
  mesh: THREE.Mesh;
  vel: THREE.Vector3;
  life: number;
  maxLife: number;
}

interface InputState {
  left: boolean;
  right: boolean;
  up: boolean;
  down: boolean;
  brake: boolean;
  nitro: boolean;
}

// Pre-allocated math helpers (zero per-frame GC allocations)
const _camTargetPos = new THREE.Vector3();
const _camLookAt = new THREE.Vector3();
const _currentLookAt = new THREE.Vector3();

function detectSoftwareGl(): boolean {
  try {
    const gl = document.createElement('canvas').getContext('webgl2');
    if (!gl) return true;
    const ext = gl.getExtension('WEBGL_debug_renderer_info');
    const param = ext ? ext.UNMASKED_RENDERER_WEBGL : gl.RENDERER;
    const gpu = String(gl.getParameter(param));
    gl.getExtension('WEBGL_lose_context')?.loseContext();
    return /SwiftShader|llvmpipe|softpipe|Software|Basic Render/i.test(gpu);
  } catch {
    return true;
  }
}

export class RacingEngine {
  private container: HTMLElement;
  private renderer: THREE.WebGLRenderer;
  private scene: THREE.Scene;
  private camera: THREE.PerspectiveCamera;
  private controls: OrbitControls;
  private sunLight: THREE.DirectionalLight;
  private highway: HighwayWorld;
  private sound = new SoundEngine();
  private isSoftwareGl: boolean;
  private frameId = 0;
  private lastTime = 0;
  private disposed = false;
  private onHudUpdate: (snapshot: HudSnapshot) => void;
  private hudEmitAccum = 0;

  // Player state
  private playerModelId: CarModelId = 'car_sport_1';
  private playerPaintHex = '#b51a24';
  private playerCar: THREE.Group | null = null;
  private playerCarLoadToken = 0;
  private playerX = 0;
  private playerZ = 0;
  private playerVelX = 0;
  private playerSpeedMs = 0; // m/s forward (along -Z)
  private playerYaw = 0;
  private playerRoll = 0;
  private playerPitch = 0;
  private steerSmooth = 0;
  private playerHeading = 0; // True chassis heading angle in radians (0 = -Z, negative = right)
  private playerYawRate = 0;
  private smoothAccel = 0;
  private playerWidth = 2.02;
  private playerLength = 4.52;
  private wheelSpinAngle = 0;

  // Game state
  private phase: GamePhase = 'garage';
  private cameraMode: CameraMode = 'chase';
  private garageOrbitActive = true;
  private garageOrbitAngle = 0.58;
  private highBeams = false;
  private nitro = 100;
  private isBoosting = false;
  private isDrifting = false;
  private score = 0;
  private bestScore = 0;
  private distanceMeters = 0;
  private topSpeedKmh = 0;
  private nearMissCount = 0;
  private nearMissCombo = 0;
  private nearMissTimer = 0; // seconds remaining
  private lastNearMiss: NearMissEvent | null = null;
  private crashReason: string | null = null;
  private isNewBest = false;
  private cameraShake = 0;
  private crashSpinVel = 0;
  private scrapeCooldown = 0;
  private activeGear = 1;

  // Traffic & particles
  private traffic: TrafficCar[] = [];
  private particles: DustParticle[] = [];
  private particleGroup = new THREE.Group();
  private smokeGeo = new THREE.SphereGeometry(0.28, 7, 7);
  private sparkGeo = new THREE.BoxGeometry(0.08, 0.08, 0.28);

  private input: InputState = {
    left: false,
    right: false,
    up: false,
    down: false,
    brake: false,
    nitro: false,
  };

  constructor(
    container: HTMLElement,
    initialCar: CarModelId,
    initialPaint: string,
    onHudUpdate: (snapshot: HudSnapshot) => void,
  ) {
    this.container = container;
    this.playerModelId = initialCar;
    this.playerPaintHex = initialPaint;
    this.onHudUpdate = onHudUpdate;
    this.bestScore = this.loadBestScore();

    this.isSoftwareGl = detectSoftwareGl();

    // Renderer configured for crisp ACESFilmic golden-hour lighting
    this.renderer = new THREE.WebGLRenderer({
      antialias: !this.isSoftwareGl,
      powerPreference: 'high-performance',
    });
    this.renderer.outputColorSpace = THREE.SRGBColorSpace;
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 0.94;
    this.renderer.setPixelRatio(1);
    this.renderer.shadowMap.enabled = false;
    this.renderer.setSize(container.clientWidth || window.innerWidth, container.clientHeight || window.innerHeight);

    const canvas = this.renderer.domElement;
    canvas.style.display = 'block';
    canvas.style.width = '100%';
    canvas.style.height = '100%';
    canvas.addEventListener('webglcontextlost', this.handleContextLost, false);
    canvas.addEventListener('webglcontextrestored', this.handleContextRestored, false);
    container.appendChild(canvas);

    // Scene + horizon-matched golden-hour fog
    this.scene = new THREE.Scene();
    this.scene.background = new THREE.Color('#d7b18e');
    this.scene.fog = new THREE.FogExp2('#d7b18e', 0.0029);

    // Realistic outdoor golden-hour sky/horizon/asphalt reflection map (replaces artificial white studio RoomEnvironment bars)
    const pmremGenerator = new THREE.PMREMGenerator(this.renderer);
    pmremGenerator.compileEquirectangularShader();
    const envCanvas = document.createElement('canvas');
    envCanvas.width = 512;
    envCanvas.height = 256;
    const ectx = envCanvas.getContext('2d')!;
    const grad = ectx.createLinearGradient(0, 0, 0, 256);
    grad.addColorStop(0.0, '#1e3a5f');   // deep sky zenith
    grad.addColorStop(0.32, '#5c7c9e');  // crisp mid sky
    grad.addColorStop(0.47, '#c7b29e');  // soft warm horizon
    grad.addColorStop(0.51, '#e8c499');  // subtle golden horizon band
    grad.addColorStop(0.55, '#464544');  // distant buildings/mountains
    grad.addColorStop(0.65, '#2b2e33');  // dark asphalt road reflection
    grad.addColorStop(1.0, '#16181c');   // deep road underside
    ectx.fillStyle = grad;
    ectx.fillRect(0, 0, 512, 256);
    // Soft low sun glow matching directional light direction
    const sunGrad = ectx.createRadialGradient(135, 118, 2, 135, 118, 70);
    sunGrad.addColorStop(0.0, 'rgba(255, 244, 214, 0.92)');
    sunGrad.addColorStop(0.35, 'rgba(245, 205, 150, 0.35)');
    sunGrad.addColorStop(1.0, 'rgba(245, 205, 150, 0)');
    ectx.fillStyle = sunGrad;
    ectx.fillRect(0, 0, 512, 256);
    const envTex = new THREE.CanvasTexture(envCanvas);
    envTex.mapping = THREE.EquirectangularReflectionMapping;
    envTex.colorSpace = THREE.SRGBColorSpace;
    this.scene.environment = pmremGenerator.fromEquirectangular(envTex).texture;
    envTex.dispose();
    pmremGenerator.dispose();

    // Camera
    const aspect = (container.clientWidth || window.innerWidth) / Math.max(1, container.clientHeight || window.innerHeight);
    this.camera = new THREE.PerspectiveCamera(56, aspect, 0.2, 850);
    this.camera.position.set(4.8, 2.35, 5.4);

    // Garage OrbitControls (disabled while driving)
    this.controls = new OrbitControls(this.camera, canvas);
    this.controls.enablePan = false;
    this.controls.enableDamping = !this.isSoftwareGl;
    this.controls.dampingFactor = 0.06;
    this.controls.minDistance = 4.2;
    this.controls.maxDistance = 12.5;
    this.controls.minPolarAngle = Math.PI * 0.22;
    this.controls.maxPolarAngle = Math.PI * 0.48;
    this.controls.target.set(0, 0.85, 0);
    this.controls.addEventListener('start', () => {
      if (this.phase === 'garage') {
        this.garageOrbitActive = false;
        this.emitHud();
      }
    });

    // Warm/Cool Golden-Hour 3-Point Lighting Rig
    const hemi = new THREE.HemisphereLight(0x9bc0eb, 0x5c4a38, 0.92);
    this.scene.add(hemi);

    const sun = new THREE.DirectionalLight(0xffd4a0, 2.85);
    sun.position.set(-42, 26, -68);
    sun.castShadow = false;
    sun.shadow.camera.near = 10;
    sun.shadow.camera.far = 180;
    const d = 34;
    sun.shadow.camera.left = -d;
    sun.shadow.camera.right = d;
    sun.shadow.camera.top = d;
    sun.shadow.camera.bottom = -d;
    sun.shadow.bias = -0.0005;
    sun.shadow.normalBias = 0.02;
    this.scene.add(sun);
    this.scene.add(sun.target);
    this.sunLight = sun;

    // Subtle cool sky rim light behind the player for metallic clearcoat highlights
    const rim = new THREE.DirectionalLight(0x9cc4ff, 0.95);
    rim.position.set(28, 16, 42);
    this.scene.add(rim);

    // Highway world
    const maxAniso = this.renderer.capabilities.getMaxAnisotropy();
    this.highway = createHighwayWorld(maxAniso);
    this.scene.add(this.highway.skyMesh);
    this.scene.add(this.highway.distantGroup);
    this.scene.add(this.highway.group);
    this.scene.add(this.particleGroup);

    // Load hero car & initial traffic pool
    void this.swapPlayerCar(initialCar, initialPaint);
    void this.initTrafficPool();

    // Events
    window.addEventListener('resize', this.handleResize);
    window.addEventListener('keydown', this.handleKeyDown, { passive: false });
    window.addEventListener('keyup', this.handleKeyUp);

    if (!this.isSoftwareGl) {
      this.renderer.compile(this.scene, this.camera);
    }

    this.lastTime = performance.now();
    this.emitHud();
    this.scheduleNextFrame();
  }

  private handleContextLost = (e: Event): void => {
    e.preventDefault();
    cancelAnimationFrame(this.frameId);
    window.clearTimeout(this.frameId);
  };

  private handleContextRestored = (): void => {
    this.lastTime = performance.now();
    this.scheduleNextFrame();
  };

  private loadBestScore(): number {
    try {
      const raw = localStorage.getItem(BEST_SCORE_STORAGE_KEY);
      const parsed = raw ? Number(raw) : 0;
      return Number.isFinite(parsed) && parsed > 0 ? Math.floor(parsed) : 0;
    } catch {
      return 0;
    }
  }

  private saveBestScore(score: number): void {
    try {
      localStorage.setItem(BEST_SCORE_STORAGE_KEY, String(Math.floor(score)));
    } catch {
      // Ignore storage quota errors
    }
  }

  public async swapPlayerCar(modelId: CarModelId, paintHex: string): Promise<void> {
    this.playerModelId = modelId;
    this.playerPaintHex = paintHex;
    const token = ++this.playerCarLoadToken;
    const loaded = await loadCarModel(modelId, paintHex, true);

    if (this.disposed || token !== this.playerCarLoadToken) {
      return;
    }

    if (this.playerCar) {
      this.scene.remove(this.playerCar);
    }

    this.playerCar = loaded;
    const dims = loaded.userData.dimensions as { width: number; length: number } | undefined;
    const spec = CAR_SPECS[modelId];
    this.playerWidth = dims?.width ?? spec.width;
    this.playerLength = dims?.length ?? spec.length;

    loaded.position.set(this.playerX, 0, this.playerZ);
    loaded.rotation.set(this.playerPitch, this.playerYaw, this.playerRoll);
    setHighBeams(loaded, this.highBeams);
    setBrakeLights(loaded, this.input.down || this.input.brake ? 2.4 : 0.35, this.highBeams);
    this.scene.add(loaded);
    this.emitHud();
  }

  public setPaintColor(paintHex: string): void {
    this.playerPaintHex = paintHex;
    if (this.playerCar) {
      applyPaintToCar(this.playerCar, paintHex);
    }
  }

  private async initTrafficPool(): Promise<void> {
    for (let i = 0; i < TRAFFIC_POOL_SIZE; i++) {
      const modelId = TRAFFIC_MODELS[i % TRAFFIC_MODELS.length];
      const paint = TRAFFIC_COLORS[i % TRAFFIC_COLORS.length];
      const lane = i % LANE_CENTERS.length;
      const car: TrafficCar = {
        id: i,
        mesh: null,
        modelId,
        lane,
        targetLane: lane,
        x: LANE_CENTERS[lane],
        z: -60 - i * 38,
        speedMs: (78 + (i % 5) * 14) / 3.6,
        width: CAR_SPECS[modelId].width,
        length: CAR_SPECS[modelId].length,
        nearMissAwarded: false,
      };
      this.traffic.push(car);

      const mesh = await loadCarModel(modelId, paint);
      if (this.disposed) return;
      const dims = mesh.userData.dimensions as { width: number; length: number } | undefined;
      if (dims) {
        car.width = dims.width;
        car.length = dims.length;
      }
      mesh.position.set(car.x, 0, car.z);
      this.scene.add(mesh);
      car.mesh = mesh;
    }
  }

  private resetTraffic(): void {
    for (let i = 0; i < this.traffic.length; i++) {
      const car = this.traffic[i];
      const lane = (i * 3 + Math.floor(Math.random() * 2)) % LANE_CENTERS.length;
      car.lane = lane;
      car.targetLane = lane;
      car.x = LANE_CENTERS[lane];
      car.z = this.playerZ - 55 - i * 34 - Math.random() * 14;
      car.speedMs = (74 + Math.random() * 54) / 3.6;
      car.nearMissAwarded = false;
      if (car.mesh) {
        car.mesh.position.set(car.x, 0, car.z);
        car.mesh.rotation.set(0, 0, 0);
        setBrakeLights(car.mesh, 1.35);
      }
    }
  }

  public startGame(): void {
    this.sound.unlock();
    this.phase = 'playing';
    this.controls.enabled = false;
    this.playerX = LANE_CENTERS[2]; // Start in clean right-center lane
    this.playerZ = 0;
    this.playerVelX = 0;
    this.playerSpeedMs = 24; // Smooth rolling launch (~86 km/h)
    this.playerYaw = 0;
    this.playerRoll = 0;
    this.playerPitch = 0;
    this.steerSmooth = 0;
    this.playerHeading = 0;
    this.playerYawRate = 0;
    this.smoothAccel = 0;
    this.nitro = 100;
    this.isBoosting = false;
    this.isDrifting = false;
    this.score = 0;
    this.distanceMeters = 0;
    this.topSpeedKmh = Math.round(this.playerSpeedMs * 3.6);
    this.nearMissCount = 0;
    this.nearMissCombo = 0;
    this.nearMissTimer = 0;
    this.lastNearMiss = null;
    this.crashReason = null;
    this.isNewBest = false;
    this.cameraShake = 0;
    this.crashSpinVel = 0;

    if (this.playerCar) {
      this.playerCar.position.set(this.playerX, 0, this.playerZ);
      this.playerCar.rotation.set(0, 0, 0);
    }

    this.resetTraffic();
    this.highway.update(this.playerZ);
    _currentLookAt.set(this.playerX, 1.1, this.playerZ - 14);
    this.emitHud();
  }

  public togglePause(): void {
    if (this.phase === 'playing') {
      this.phase = 'paused';
      this.emitHud();
    } else if (this.phase === 'paused') {
      this.phase = 'playing';
      this.lastTime = performance.now();
      this.emitHud();
    }
  }

  public returnToGarage(): void {
    this.phase = 'garage';
    this.controls.enabled = true;
    this.playerX = 0;
    this.playerZ = 0;
    this.playerVelX = 0;
    this.playerSpeedMs = 0;
    this.playerYaw = 0;
    this.playerRoll = 0;
    this.playerPitch = 0;
    this.isBoosting = false;
    this.isDrifting = false;
    this.garageOrbitActive = true;
    this.garageOrbitAngle = 0.58;

    if (this.playerCar) {
      this.playerCar.position.set(0, 0, 0);
      this.playerCar.rotation.set(0, 0, 0);
      setBrakeLights(this.playerCar, 0.35, this.highBeams);
      setHighBeams(this.playerCar, this.highBeams);
      setNitroFlames(this.playerCar, 0);
    }

    this.camera.fov = 52;
    this.camera.updateProjectionMatrix();
    this.controls.target.set(0, 0.85, 0);
    this.highway.update(0);
    this.resetTraffic();
    this.emitHud();
  }

  public cycleCamera(): void {
    const modes: CameraMode[] = ['chase', 'far', 'hood'];
    const idx = modes.indexOf(this.cameraMode);
    this.cameraMode = modes[(idx + 1) % modes.length];
    this.emitHud();
  }

  public toggleGarageOrbit(): void {
    this.garageOrbitActive = !this.garageOrbitActive;
    this.emitHud();
  }

  public toggleMute(): boolean {
    this.sound.unlock();
    const muted = this.sound.toggleMute();
    this.emitHud();
    return muted;
  }

  public setTouchInput(key: keyof InputState, active: boolean): void {
    if (active) this.sound.unlock();
    this.input[key] = active;
  }

  public toggleHighBeams(): void {
    this.highBeams = !this.highBeams;
    if (this.playerCar) {
      setHighBeams(this.playerCar, this.highBeams);
      setBrakeLights(this.playerCar, this.input.down || this.input.brake ? 2.4 : 0.35, this.highBeams);
    }
    this.emitHud();
  }

  public triggerHorn(): void {
    this.sound.unlock();
    this.sound.playHorn();
  }

  private handleResize = (): void => {
    const w = this.container.clientWidth || window.innerWidth;
    const h = Math.max(1, this.container.clientHeight || window.innerHeight);
    this.camera.aspect = w / h;
    this.camera.updateProjectionMatrix();
    this.renderer.setSize(w, h);
  };

  private handleKeyDown = (e: KeyboardEvent): void => {
    const code = e.code;
    if (
      code === 'ArrowUp' ||
      code === 'ArrowDown' ||
      code === 'ArrowLeft' ||
      code === 'ArrowRight' ||
      code === 'Space'
    ) {
      e.preventDefault();
    }

    this.sound.unlock();

    if (code === 'ArrowLeft' || code === 'KeyA') this.input.left = true;
    if (code === 'ArrowRight' || code === 'KeyD') this.input.right = true;
    if (code === 'ArrowUp' || code === 'KeyW') this.input.up = true;
    if (code === 'ArrowDown' || code === 'KeyS') this.input.down = true;
    if (code === 'Space') this.input.brake = true;
    if (code === 'ShiftLeft' || code === 'ShiftRight') this.input.nitro = true;

    if (e.repeat) return;

    if (code === 'KeyC') {
      this.cycleCamera();
    } else if (code === 'KeyL') {
      this.toggleHighBeams();
    } else if (code === 'KeyH' || code === 'KeyE' || code === 'KeyB') {
      this.triggerHorn();
    } else if (code === 'KeyR' && (this.phase === 'gameover' || this.phase === 'playing' || this.phase === 'paused')) {
      this.startGame();
    } else if ((code === 'Escape' || code === 'KeyP') && (this.phase === 'playing' || this.phase === 'paused')) {
      this.togglePause();
    } else if (code === 'KeyM') {
      this.toggleMute();
    } else if (code === 'Enter' && this.phase === 'garage') {
      this.startGame();
    }
  };

  private handleKeyUp = (e: KeyboardEvent): void => {
    const code = e.code;
    if (code === 'ArrowLeft' || code === 'KeyA') this.input.left = false;
    if (code === 'ArrowRight' || code === 'KeyD') this.input.right = false;
    if (code === 'ArrowUp' || code === 'KeyW') this.input.up = false;
    if (code === 'ArrowDown' || code === 'KeyS') this.input.down = false;
    if (code === 'Space') this.input.brake = false;
    if (code === 'ShiftLeft' || code === 'ShiftRight') this.input.nitro = false;
  };

  private spawnParticle(pos: THREE.Vector3, vel: THREE.Vector3, colorHex: number, isSpark: boolean, maxLife: number): void {
    if (this.particles.length > 65) return;
    const mat = new THREE.MeshBasicMaterial({
      color: colorHex,
      transparent: true,
      opacity: isSpark ? 0.95 : 0.42,
      depthWrite: false,
    });
    const mesh = new THREE.Mesh(isSpark ? this.sparkGeo : this.smokeGeo, mat);
    mesh.position.copy(pos);
    this.particleGroup.add(mesh);
    this.particles.push({ mesh, vel, life: 0, maxLife });
  }

  private updateParticles(dt: number): void {
    for (let i = this.particles.length - 1; i >= 0; i--) {
      const p = this.particles[i];
      p.life += dt;
      if (p.life >= p.maxLife) {
        this.particleGroup.remove(p.mesh);
        (p.mesh.material as THREE.Material).dispose();
        this.particles.splice(i, 1);
        continue;
      }
      const ratio = p.life / p.maxLife;
      p.mesh.position.addScaledVector(p.vel, dt);
      const scale = 1 + ratio * 2.1;
      p.mesh.scale.setScalar(scale);
      (p.mesh.material as THREE.MeshBasicMaterial).opacity = (1 - ratio) * 0.45;
    }
  }

  private triggerCrash(reason: string): void {
    if (this.phase === 'gameover') return;
    this.phase = 'gameover';
    this.crashReason = reason;
    this.cameraShake = 1.0;
    this.crashSpinVel = (this.playerVelX >= 0 ? -1 : 1) * 3.4;
    this.isBoosting = false;
    this.isDrifting = false;
    this.sound.playCrash();

    const finalScore = Math.floor(this.score);
    if (finalScore > this.bestScore) {
      this.bestScore = finalScore;
      this.isNewBest = true;
      this.saveBestScore(finalScore);
    }

    // Burst of impact sparks
    for (let i = 0; i < 16; i++) {
      this.spawnParticle(
        new THREE.Vector3(this.playerX + (Math.random() - 0.5) * 1.6, 0.5 + Math.random() * 0.5, this.playerZ - 1.2),
        new THREE.Vector3((Math.random() - 0.5) * 11, 2.5 + Math.random() * 5, (Math.random() - 0.5) * 12),
        i % 2 === 0 ? 0xffb347 : 0xffe8a3,
        true,
        0.55 + Math.random() * 0.35,
      );
    }

    this.emitHud();
  }

  private updateTraffic(dt: number, activePlay: boolean): void {
    const playerSpeed = this.playerSpeedMs;
    const aheadSpawnDist = 230;

    for (let i = 0; i < this.traffic.length; i++) {
      const car = this.traffic[i];
      if (!car.mesh) continue;

      // Move traffic forward along -Z
      car.z -= car.speedMs * dt;

      // Subtle lane safety spacing check so AI traffic doesn't overlap each other
      for (let j = 0; j < this.traffic.length; j++) {
        if (i === j) continue;
        const other = this.traffic[j];
        if (other.lane === car.lane && other.z < car.z && car.z - other.z < 20) {
          // Match slower car ahead
          car.speedMs = Math.min(car.speedMs, other.speedMs * 0.96);
        }
      }

      // Smoothly center within lane
      const targetX = LANE_CENTERS[car.targetLane];
      car.x = THREE.MathUtils.damp(car.x, targetX, 3.2, dt);

      car.mesh.position.set(car.x, 0, car.z);
      spinCarWheels(car.mesh, -(car.speedMs * dt) / 0.36, 0);

      // Recycle vehicles that fall behind camera back out ahead on the horizon
      if (car.z > this.playerZ + 38) {
        const nextLane = Math.floor(Math.random() * LANE_CENTERS.length);
        // Find a clear spawn z ahead of existing traffic (prevent overlapping cars & 4-lane walls)
        let spawnZ = this.playerZ - aheadSpawnDist - Math.random() * 90;
        for (let attempt = 0; attempt < 6; attempt++) {
          const blocked = this.traffic.some(
            (other) =>
              other.id !== car.id &&
              ((other.lane === nextLane && Math.abs(other.z - spawnZ) < 32) ||
                (other.lane !== nextLane && Math.abs(other.z - spawnZ) < 12)),
          );
          if (!blocked) break;
          spawnZ -= 36;
        }
        car.lane = nextLane;
        car.targetLane = nextLane;
        car.x = LANE_CENTERS[nextLane];
        car.z = spawnZ;
        car.speedMs = (74 + Math.random() * 58) / 3.6;
        car.nearMissAwarded = false;
        car.mesh.position.set(car.x, 0, car.z);
      }

      if (!activePlay) continue;

      // Collision & Near-Miss detection
      const dx = Math.abs(this.playerX - car.x);
      const dz = Math.abs(this.playerZ - car.z);

      // Tight, accurate half-extents matched to actual car body dimensions
      const hitHalfX = (this.playerWidth + car.width) * 0.45;
      const hitHalfZ = (this.playerLength + car.length) * 0.45;

      if (dx < hitHalfX && dz < hitHalfZ) {
        // Side-bump vs head-on crash differentiation
        const relativeSpeed = Math.abs(playerSpeed - car.speedMs);
        if (dx > hitHalfX * 0.70 && relativeSpeed < 28) {
          // Glancing side scrape: immediately separate cars to prevent phantom double-hit crash
          const pushDir = this.playerX >= car.x ? 1 : -1;
          this.playerX = car.x + pushDir * (hitHalfX + 0.06);
          this.playerVelX = pushDir * 6.4;
          this.playerHeading *= 0.35;
          this.playerSpeedMs *= 0.90;
          this.cameraShake = 0.30;
          if (this.scrapeCooldown <= 0) {
            this.sound.playScrape();
            this.scrapeCooldown = 0.32;
          }
          // Subtle side-scrape sparks between the two cars
          this.spawnParticle(
            new THREE.Vector3((this.playerX + car.x) * 0.5, 0.7, (this.playerZ + car.z) * 0.5),
            new THREE.Vector3(pushDir * (2 + Math.random() * 2.5), 1.8 + Math.random() * 2, 4),
            0xffd070,
            true,
            0.32,
          );
        } else {
          this.triggerCrash('Traffic collision');
          return;
        }
      }

      // Near-miss check when swooping cleanly past either side at highway speed
      if (!car.nearMissAwarded && playerSpeed > 26) {
        const closeLat = dx < hitHalfX + 1.38 && dx >= hitHalfX * 0.94;
        const passingLon = dz < (this.playerLength + car.length) * 0.65;
        if (closeLat && passingLon) {
          car.nearMissAwarded = true;
          this.nearMissCount += 1;
          this.nearMissCombo += 1;
          this.nearMissTimer = 4.2;
          const bonus = 150 * this.nearMissCombo;
          this.score += bonus;
          this.nitro = Math.min(100, this.nitro + 18);
          this.cameraShake = Math.max(this.cameraShake, 0.14);
          this.lastNearMiss = { combo: this.nearMissCombo, bonus, timestamp: performance.now() };
          this.sound.playNearMiss(this.nearMissCombo);
          this.emitHud();
        }
      }
    }
  }

  private updateSimulation(dt: number): void {
    const spec = CAR_SPECS[this.playerModelId];
    this.scrapeCooldown = Math.max(0, this.scrapeCooldown - dt);
    this.cameraShake = Math.max(0, this.cameraShake - dt * 2.4);

    if (this.phase === 'garage') {
      // Gentle showroom orbit around the hero car parked on the golden-hour highway
      if (this.garageOrbitActive) {
        this.garageOrbitAngle += dt * 0.28;
        const dist = 6.2;
        this.camera.position.set(
          Math.sin(this.garageOrbitAngle) * dist,
          2.05,
          Math.cos(this.garageOrbitAngle) * dist,
        );
      }
      this.controls.target.set(0, 0.85, 0);
      this.controls.update();

      // Keep distant traffic subtly cruising far ahead for a living highway backdrop
      for (const car of this.traffic) {
        if (!car.mesh) continue;
        car.z -= car.speedMs * dt * 0.55;
        if (car.z < -260) car.z = -55;
        if (car.z > -38) car.z = -240;
        car.mesh.position.set(car.x, 0, car.z);
        spinCarWheels(car.mesh, -(car.speedMs * dt * 0.55) / 0.36, 0);
      }
      this.sound.update(0, 1, false, false, false);
      return;
    }

    if (this.phase === 'paused') {
      this.sound.update(0, 1, false, false, false);
      return;
    }

    if (this.phase === 'gameover') {
      // Dramatic slow-down & slide to halt
      this.playerSpeedMs = THREE.MathUtils.damp(this.playerSpeedMs, 0, 2.2, dt);
      this.playerZ -= this.playerSpeedMs * dt;
      this.playerYaw += this.crashSpinVel * dt;
      this.crashSpinVel = THREE.MathUtils.damp(this.crashSpinVel, 0, 2.6, dt);

      if (this.playerCar) {
        this.playerCar.position.set(this.playerX, 0, this.playerZ);
        this.playerCar.rotation.set(0, this.playerYaw, this.playerRoll * 0.5);
        setBrakeLights(this.playerCar, 2.4, this.highBeams);
        setNitroFlames(this.playerCar, 0);
      }

      this.updateParticles(dt);
      this.highway.update(this.playerZ);
      this.updateChaseCamera(dt, 0);
      this.sound.update(0, 1, false, false, false);
      return;
    }

    // ================= PLAYING STATE =================
    const maxCruiseMs = spec.maxSpeedKmh / 3.6;
    const boostCapMs = maxCruiseMs * spec.nitroPower;

    const wantsNitro = this.input.nitro && this.nitro > 1.5 && !this.input.brake;
    this.isBoosting = wantsNitro;
    this.isDrifting = this.input.brake && this.playerSpeedMs > 12;

    if (this.isBoosting) {
      this.nitro = Math.max(0, this.nitro - dt * 28);
    } else {
      this.nitro = Math.min(100, this.nitro + dt * 6.5);
    }

    // Longitudinal acceleration & braking
    const prevSpeedMs = this.playerSpeedMs;
    const cruiseFloor = 7.5; // Low rolling floor (~27 km/h) so brakes feel genuinely strong
    let targetAccel = 0;
    if (this.isBoosting) {
      targetAccel = 23.0 * spec.acceleration;
    } else if (this.input.up) {
      const falloff = 1 - Math.pow(Math.max(0, this.playerSpeedMs / maxCruiseMs), 1.65) * 0.72;
      targetAccel = 15.8 * spec.acceleration * Math.max(0.3, falloff);
    } else if (this.input.down || this.input.brake) {
      targetAccel = this.input.brake ? -34 : -26;
    } else {
      // Natural engine braking & aerodynamic coast
      targetAccel = this.playerSpeedMs > 24 ? -3.4 : this.playerSpeedMs > 14 ? -1.4 : 0.5;
    }

    this.playerSpeedMs += targetAccel * dt;
    const currentCap = this.isBoosting ? boostCapMs : maxCruiseMs;
    this.playerSpeedMs = THREE.MathUtils.clamp(this.playerSpeedMs, cruiseFloor, currentCap);
    const actualAccel = dt > 0.0001 ? (this.playerSpeedMs - prevSpeedMs) / dt : 0;
    this.smoothAccel = THREE.MathUtils.damp(this.smoothAccel, actualAccel, 9, dt);

    // Real bicycle-model steering + front/rear tire grip + weight transfer
    const rawSteer = (this.input.right ? 1 : 0) - (this.input.left ? 1 : 0);
    // Progressive steering rack (turns in naturally, self-centers crisply when released)
    const steerRate = rawSteer === 0 ? 9.5 : 6.2;
    this.steerSmooth = THREE.MathUtils.damp(this.steerSmooth, rawSteer, steerRate, dt);

    const speedNorm = THREE.MathUtils.clamp(this.playerSpeedMs / 65, 0, 1);
    const isTrailBraking = this.input.down && this.playerSpeedMs > 14;
    // Speed-sensitive steering lock (more lock at low speed, tighter lock at highway speed)
    const maxSteerAngle = THREE.MathUtils.lerp(0.24, 0.075, speedNorm) * (this.isDrifting ? 1.38 : isTrailBraking ? 1.15 : 1.0);
    const frontWheelAngle = -this.steerSmooth * maxSteerAngle; // negative Y = steer right (+X)

    const wheelBase = Math.max(2.4, this.playerLength * 0.58);
    // Bicycle kinematic yaw rate scaled for crisp highway feel
    const kinematicYawRate = (this.playerSpeedMs * Math.tan(frontWheelAngle)) / wheelBase;
    const gripFactor = this.isDrifting ? 0.58 : isTrailBraking ? 0.92 : 1.0;

    // Self-aligning tire caster torque straightens the car back toward the highway when steering is released
    const selfCenterTorque = rawSteer === 0 ? -this.playerHeading * (this.isDrifting ? 4.2 : 8.8) : 0;
    // Mild counter-torque proportional to heading so highway cars stay stable instead of spinning wildly
    const headingStability = -this.playerHeading * (this.isDrifting ? 1.4 : 3.2);
    const targetYawRate = (kinematicYawRate * 0.52 * spec.handling) + selfCenterTorque + headingStability;

    const yawDamp = this.isDrifting ? 6.5 : 10.5;
    this.playerYawRate = THREE.MathUtils.damp(this.playerYawRate, targetYawRate, yawDamp, dt);
    this.playerHeading += this.playerYawRate * dt;
    // Keep heading within realistic highway slip/lane-change envelope
    const maxHeading = this.isDrifting ? 0.44 : 0.23;
    this.playerHeading = THREE.MathUtils.clamp(this.playerHeading, -maxHeading, maxHeading);

    // Tire lateral grip pulls velocity toward the car's nose direction (-sin(heading) * speed)
    const desiredLatVel = -Math.sin(this.playerHeading) * this.playerSpeedMs;
    const lateralTireGrip = (this.isDrifting ? 4.0 : 9.4) * spec.handling * gripFactor;
    const prevVelX = this.playerVelX;
    this.playerVelX = THREE.MathUtils.damp(this.playerVelX, desiredLatVel, lateralTireGrip, dt);
    const lateralG = dt > 0.0001 ? (this.playerVelX - prevVelX) / dt : 0;

    this.playerX += this.playerVelX * dt;

    // Slight tire scrub drag when drifting hard sideways
    if (this.isDrifting && Math.abs(this.playerHeading) > 0.12) {
      this.playerSpeedMs = Math.max(cruiseFloor, this.playerSpeedMs - Math.abs(this.playerHeading) * 6.5 * dt);
    }

    // Guardrail contact bounce matched to actual player car half-width
    const wallLimit = Math.min(PLAYER_MAX_X, GUARDRAIL_HALF_X - this.playerWidth * 0.5 - 0.14);
    if (Math.abs(this.playerX) > wallLimit) {
      const sign = Math.sign(this.playerX);
      this.playerX = sign * wallLimit;
      this.playerVelX *= -0.28;
      this.playerHeading *= 0.25;
      this.playerYawRate *= -0.3;
      this.playerSpeedMs *= 0.93;
      this.cameraShake = Math.max(this.cameraShake, 0.24);
      if (this.scrapeCooldown <= 0) {
        this.sound.playScrape();
        this.scrapeCooldown = 0.28;
      }
      this.spawnParticle(
        new THREE.Vector3(sign * (GUARDRAIL_HALF_X - 0.15), 0.65, this.playerZ - 0.4),
        new THREE.Vector3(-sign * (2 + Math.random() * 3), 1.5 + Math.random() * 2.5, 4),
        0xffc864,
        true,
        0.38,
      );
    }

    // Forward travel along -Z
    const distDelta = this.playerSpeedMs * dt;
    this.playerZ -= distDelta;
    this.distanceMeters += distDelta;

    const speedKmh = this.playerSpeedMs * 3.6;
    if (speedKmh > this.topSpeedKmh) this.topSpeedKmh = Math.round(speedKmh);

    // Score ticks up faster at higher speeds
    this.score += distDelta * 0.42 * (this.isBoosting ? 1.5 : 1.0);

    // Simulated 7-speed transmission gear
    const speedRatio = this.playerSpeedMs / maxCruiseMs;
    this.activeGear = Math.min(7, Math.max(1, Math.floor(speedRatio * 6.4) + 1));

    // Near-miss combo decay
    if (this.nearMissTimer > 0) {
      this.nearMissTimer = Math.max(0, this.nearMissTimer - dt);
      if (this.nearMissTimer === 0) {
        this.nearMissCombo = 0;
      }
    }

    // True chassis heading + outward spring body roll (from lateral G) + squat/dive (from smoothAccel)
    const visualSlip = this.isDrifting ? -this.playerVelX * 0.014 : 0;
    const targetYaw = this.playerHeading + visualSlip;
    const targetRoll = THREE.MathUtils.clamp(lateralG * 0.0028 + (-this.playerHeading * 0.06), -0.068, 0.068);
    const targetPitch = THREE.MathUtils.clamp(this.smoothAccel * 0.0014, -0.036, 0.028);

    this.playerYaw = THREE.MathUtils.damp(this.playerYaw, targetYaw, 14, dt);
    this.playerRoll = THREE.MathUtils.damp(this.playerRoll, targetRoll, 9.0, dt);
    this.playerPitch = THREE.MathUtils.damp(this.playerPitch, targetPitch, 8.5, dt);

    // Tire drift smoke particles (when drifting or exceeding high slip angle)
    const highSlip = Math.abs(this.playerHeading - Math.atan2(-this.playerVelX, Math.max(1, this.playerSpeedMs))) > 0.09;
    if ((this.isDrifting || (highSlip && this.playerSpeedMs > 22)) && Math.random() < 0.72) {
      for (const side of [-0.78, 0.78]) {
        this.spawnParticle(
          new THREE.Vector3(this.playerX + side, 0.14, this.playerZ + 1.5),
          new THREE.Vector3(-this.playerVelX * 0.25 + (Math.random() - 0.5) * 0.6, 0.45 + Math.random() * 0.4, 2.2),
          0xc8c6c0,
          false,
          0.55,
        );
      }
    }

    // Sync player car mesh
    this.wheelSpinAngle -= distDelta / 0.34;
    if (this.playerCar) {
      this.playerCar.position.set(this.playerX, 0, this.playerZ);
      this.playerCar.rotation.set(this.playerPitch, this.playerYaw, this.playerRoll);
      spinCarWheels(this.playerCar, -distDelta / 0.34, frontWheelAngle * 1.65);
      setBrakeLights(this.playerCar, this.input.down || this.input.brake ? 2.4 : 0.35, this.highBeams);
      setHighBeams(this.playerCar, this.highBeams);
      setNitroFlames(this.playerCar, this.isBoosting ? 1.0 : 0);
    }

    // Keep directional sun light & shadow frustum locked onto player position
    this.sunLight.position.set(this.playerX - 42, 26, this.playerZ - 68);
    this.sunLight.target.position.set(this.playerX, 0, this.playerZ - 14);
    this.sunLight.target.updateMatrixWorld();

    // Update highway world, traffic, particles, camera, and audio
    this.highway.update(this.playerZ);
    this.updateTraffic(dt, true);
    this.updateParticles(dt);
    this.updateChaseCamera(dt, this.steerSmooth);
    this.sound.update(speedRatio, this.activeGear, true, this.isBoosting, this.isDrifting);
  }

  private updateChaseCamera(dt: number, steerInput: number): void {
    const speedRatio = THREE.MathUtils.clamp(this.playerSpeedMs / 82, 0, 1.25);

    if (this.cameraMode === 'hood') {
      _camTargetPos.set(
        this.playerX + this.playerVelX * 0.015,
        1.52,
        this.playerZ - 2.42,
      );
      _camLookAt.set(
        this.playerX - Math.sin(this.playerHeading) * 32,
        1.25,
        this.playerZ - 48,
      );
    } else if (this.cameraMode === 'far') {
      _camTargetPos.set(
        this.playerX * 0.90 + Math.sin(this.playerHeading) * 1.9,
        3.65,
        this.playerZ + 9.2 + speedRatio * 1.1,
      );
      _camLookAt.set(
        this.playerX * 0.94 - Math.sin(this.playerHeading) * 6.5,
        1.1,
        this.playerZ - 18,
      );
    } else {
      // Dynamic low chase cam that smoothly trails behind the car's heading/drift arc
      _camTargetPos.set(
        this.playerX * 0.93 + Math.sin(this.playerHeading) * 1.55,
        2.32,
        this.playerZ + 6.8 + speedRatio * 0.85,
      );
      _camLookAt.set(
        this.playerX * 0.96 - Math.sin(this.playerHeading) * 5.2,
        1.05,
        this.playerZ - 16,
      );
    }

    if (this.cameraMode === 'hood') {
      // Lock Z and Y directly to the hood so high-speed acceleration NEVER lags the camera inside the car!
      this.camera.position.x = THREE.MathUtils.damp(this.camera.position.x, _camTargetPos.x, 22, dt);
      this.camera.position.y = _camTargetPos.y;
      this.camera.position.z = _camTargetPos.z;
    } else {
      const posDamp = 10.5;
      this.camera.position.x = THREE.MathUtils.damp(this.camera.position.x, _camTargetPos.x, posDamp, dt);
      this.camera.position.y = THREE.MathUtils.damp(this.camera.position.y, _camTargetPos.y, posDamp, dt);
      const dampedZ = THREE.MathUtils.damp(this.camera.position.z, _camTargetPos.z, 18, dt);
      // Never let Chase/Far camera fall too far behind player at top speed
      this.camera.position.z = Math.min(dampedZ, _camTargetPos.z + 1.8);
    }

    if (this.cameraShake > 0.01) {
      const mag = this.cameraShake * 0.32;
      this.camera.position.x += (Math.random() - 0.5) * mag;
      this.camera.position.y += (Math.random() - 0.5) * mag * 0.7;
    }

    _currentLookAt.x = THREE.MathUtils.damp(_currentLookAt.x, _camLookAt.x, 12, dt);
    _currentLookAt.y = THREE.MathUtils.damp(_currentLookAt.y, _camLookAt.y, 12, dt);
    _currentLookAt.z = this.cameraMode === 'hood' ? _camLookAt.z : THREE.MathUtils.damp(_currentLookAt.z, _camLookAt.z, 18, dt);
    this.camera.lookAt(_currentLookAt);

    // Subtle banking roll into turns
    if (this.phase === 'playing') {
      this.camera.rotation.z = THREE.MathUtils.damp(
        this.camera.rotation.z,
        -steerInput * 0.022,
        8,
        dt,
      );
    }

    // Dynamic FOV kick at high speed & nitro boost
    const targetFov =
      this.cameraMode === 'hood'
        ? 62 + speedRatio * 14 + (this.isBoosting ? 9 : 0)
        : 54 + speedRatio * 12 + (this.isBoosting ? 8.5 : 0);

    if (Math.abs(this.camera.fov - targetFov) > 0.05) {
      this.camera.fov = THREE.MathUtils.damp(this.camera.fov, targetFov, 7, dt);
      this.camera.updateProjectionMatrix();
    }
  }

  private emitHud(): void {
    const spec = CAR_SPECS[this.playerModelId];
    this.onHudUpdate({
      phase: this.phase,
      speedKmh: Math.round(this.playerSpeedMs * 3.6),
      maxSpeedKmh: spec.maxSpeedKmh,
      gear: this.activeGear,
      nitro: Math.round(this.nitro),
      isBoosting: this.isBoosting,
      isDrifting: this.isDrifting,
      score: Math.floor(this.score),
      bestScore: this.bestScore,
      distanceKm: this.distanceMeters / 1000,
      topSpeedKmh: this.topSpeedKmh,
      nearMissCount: this.nearMissCount,
      nearMissCombo: this.nearMissCombo,
      nearMissTimer: Math.min(1, this.nearMissTimer / 4.2),
      lastNearMiss: this.lastNearMiss,
      cameraMode: this.cameraMode,
      garageOrbitActive: this.garageOrbitActive,
      highBeams: this.highBeams,
      muted: this.sound.isMuted(),
      crashReason: this.crashReason,
      isNewBest: this.isNewBest,
    });
  }

  private afterDraw(cb: () => void): void {
    const gl = this.renderer.getContext() as WebGL2RenderingContext;
    const sync = gl.fenceSync?.(gl.SYNC_GPU_COMMANDS_COMPLETE, 0);
    gl.flush();
    if (!sync) {
      this.frameId = window.setTimeout(cb, 80);
      return;
    }
    const poll = () => {
      if (this.disposed) {
        gl.deleteSync(sync);
        return;
      }
      const state = gl.getSyncParameter(sync, gl.SYNC_STATUS);
      if (state === gl.UNSIGNALED) {
        this.frameId = window.setTimeout(poll, 5);
      } else {
        gl.deleteSync(sync);
        this.frameId = window.setTimeout(cb, 80);
      }
    };
    this.frameId = window.setTimeout(poll, 5);
  }

  private tick = (): void => {
    if (this.disposed) return;
    const now = performance.now();
    const dt = Math.min(0.05, Math.max(0.001, (now - this.lastTime) / 1000));
    this.lastTime = now;

    this.updateSimulation(dt);
    this.renderer.render(this.scene, this.camera);

    this.hudEmitAccum += dt;
    if (this.hudEmitAccum >= 0.065) {
      this.hudEmitAccum = 0;
      this.emitHud();
    }

    this.scheduleNextFrame();
  };

  private scheduleNextFrame(): void {
    if (this.disposed) return;
    if (this.isSoftwareGl) {
      this.afterDraw(this.tick);
    } else {
      this.frameId = requestAnimationFrame(this.tick);
    }
  }

  public dispose(): void {
    this.disposed = true;
    cancelAnimationFrame(this.frameId);
    window.clearTimeout(this.frameId);
    window.removeEventListener('resize', this.handleResize);
    window.removeEventListener('keydown', this.handleKeyDown);
    window.removeEventListener('keyup', this.handleKeyUp);
    this.renderer.domElement.removeEventListener('webglcontextlost', this.handleContextLost);
    this.renderer.domElement.removeEventListener('webglcontextrestored', this.handleContextRestored);
    this.controls.dispose();
    this.highway.dispose();
    this.sound.dispose();
    this.smokeGeo.dispose();
    this.sparkGeo.dispose();
    this.renderer.dispose();
    if (this.renderer.domElement.parentNode === this.container) {
      this.container.removeChild(this.renderer.domElement);
    }
  }
}
