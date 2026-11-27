import * as THREE from 'three';
import { LineMaterial } from 'three/examples/jsm/lines/LineMaterial.js';
import { LineSegments2 } from 'three/examples/jsm/lines/LineSegments2.js';
import { LineSegmentsGeometry } from 'three/examples/jsm/lines/LineSegmentsGeometry.js';
import { RoomEnvironment } from 'three/examples/jsm/environments/RoomEnvironment.js';
import { POWERUP_META } from '@/data/bestiary';
import {
  CELL,
  COLS,
  GameEngine,
  getSegmentWorldPos,
  getWavePalette,
  PLAYER_ZONE_TOP_ROW,
  ROWS,
} from '@/lib/game-engine';
import {
  applyEnergyRimShader,
  ChitinSurfaceTextureSet,
  createAbyssFloorShaderMaterial,
  createChitinSurfaceTextures,
  createDynamicThickLinePoolItem,
  createThickEdges,
  createThickEdgesGeometry,
  createThickLineMaterial,
  createThickSegmentsFromPoints,
  createVectorBloomComposer,
  createVolumetricShaftMaterial,
  disposeThreeTree,
  DynamicThickLineHandle,
  EnergyRimUniformHandle,
  MAX_FLOOR_SONAR_UNIFORMS,
  setHdrColor,
  VectorBloomComposerHandle,
} from '@/lib/three-vector-kit';
import { GpuQualityPreference } from '@/types/game';

export type ResolvedGpuTier = 'HIGH' | 'LITE';

export interface ThreeRendererCapabilities {
  isSoftwareGl: boolean;
  isMobileDevice: boolean;
  activeTier: ResolvedGpuTier;
  contextLost: boolean;
}

const ARENA_HALF_W = COLS / 2; // 14
const ARENA_HALF_H = ROWS / 2; // 16
const BASE_FOV = 44;
const BASE_CAM_Y = 39.2;
const BASE_CAM_Z = 22.8;
const LOOK_AT_Z = 1.0;

const MAX_SPORES = 900;
const MAX_VOLATILE = 48;
const MAX_PODS = 160;
const MAX_HEADS = 18;
const MAX_SPIDERS = 6;
const MAX_FLEAS = 6;
const MAX_SCORPIONS = 6;
const MAX_POWERUPS = 14;
const MAX_PLAYER_BULLETS = 160;
const MAX_BOSS_BULLETS = 72;
const MAX_DASH_GHOSTS = 36;
const MAX_CRYO_NODES = 28;
const MAX_PARTICLES = 360;
const MAX_RINGS = 48;
const MAX_SONAR = 20;
const CORAL_PILLAR_COUNT = 14;
const ABYSS_RUIN_COUNT = 26;
const MAX_FLASH_LIGHTS = 4;
const MAX_MOTES = 48;
const MAX_LIGHTNING = 12;
const MAX_LIGHTNING_POINTS = 16;
const MAX_BOSS_SEGMENTS = 6;

function toWorldX(lx: number): number {
  return lx / CELL - ARENA_HALF_W;
}

function toWorldZ(ly: number): number {
  return ly / CELL - ARENA_HALF_H;
}

function toLogicalX(wx: number): number {
  return (wx + ARENA_HALF_W) * CELL;
}

function toLogicalY(wz: number): number {
  return (wz + ARENA_HALF_H) * CELL;
}

function detectSoftwareGl(renderer: THREE.WebGLRenderer): boolean {
  try {
    const gl = renderer.getContext();
    const debugInfo = gl.getExtension('WEBGL_debug_renderer_info');
    const rendererStr = debugInfo
      ? String(gl.getParameter(debugInfo.UNMASKED_RENDERER_WEBGL) ?? '')
      : String(gl.getParameter(gl.RENDERER) ?? '');
    return /SwiftShader|llvmpipe|softpipe|Software|Basic Render/i.test(
      rendererStr
    );
  } catch {
    return false;
  }
}

function detectMobileDevice(): boolean {
  if (typeof window === 'undefined') return false;
  return (
    /iPhone|iPad|iPod|Android/i.test(navigator.userAgent) ||
    window.matchMedia('(pointer: coarse)').matches
  );
}

export class ChitinThreeRenderer {
  private readonly canvas: HTMLCanvasElement;
  private readonly popupCanvas: HTMLCanvasElement | null;
  private readonly renderer: THREE.WebGLRenderer;
  private readonly scene: THREE.Scene;
  private readonly camera: THREE.PerspectiveCamera;
  private readonly envTexture: THREE.Texture | null = null;
  private readonly surfaceTextures: ChitinSurfaceTextureSet;
  private bloomComposer: VectorBloomComposerHandle | null = null;

  public readonly isSoftwareGl: boolean;
  public readonly isMobileDevice: boolean;
  private qualityPref: GpuQualityPreference;
  private activeTier: ResolvedGpuTier;
  private contextLost = false;

  private width = 560;
  private height = 640;
  private camFitScale = 1;
  private camLeanX = 0;
  private camLeanZ = 0;
  private camRoll = 0;
  private camFovOffset = 0;
  private flybyBlend = 1;
  private flybyPointerX = 0;
  private flybyPointerY = 0;
  private prevPlayerX = 280;
  private playerBank = 0;
  private playerPitch = 0;

  // Reusable math scratch objects (zero per-frame allocations)
  private readonly raycaster = new THREE.Raycaster();
  private readonly pointerNdc = new THREE.Vector2();
  private readonly arenaPlane = new THREE.Plane(new THREE.Vector3(0, 1, 0), 0);
  private readonly hitPoint = new THREE.Vector3();
  private readonly projVec = new THREE.Vector3();
  private readonly combatCamPos = new THREE.Vector3();
  private readonly combatLookAt = new THREE.Vector3();
  private readonly flybyCamPos = new THREE.Vector3();
  private readonly flybyLookAt = new THREE.Vector3();
  private readonly dummy = new THREE.Object3D();
  private readonly scratchColor = new THREE.Color();
  private readonly scratchColorB = new THREE.Color();
  private readonly whiteColor = new THREE.Color(0xffffff);
  private readonly healColor = new THREE.Color(0x22e58a);
  private readonly overdriveColor = new THREE.Color(0xfde047);
  private readonly poisonColor = new THREE.Color(0xff4d6d);
  private readonly poisonAccentColor = new THREE.Color(0xf59e0b);
  private readonly cryoColor = new THREE.Color(0x38bdf8);

  // Lighting & Atmosphere
  private readonly keyLight: THREE.DirectionalLight;
  private readonly playerLight: THREE.PointLight;
  private readonly floorMesh: THREE.Mesh;
  private readonly floorShaderMat: THREE.ShaderMaterial;
  private readonly volumetricGroup = new THREE.Group();
  private readonly volumetricMats: THREE.ShaderMaterial[] = [];

  // Scene groups & dynamic visual handles
  private readonly stageGroup = new THREE.Group();
  private readonly borderWireMat: LineMaterial;
  private readonly zoneLineMat: LineMaterial;
  private readonly coralPillarsMesh: THREE.InstancedMesh;
  private readonly coralWireMesh: THREE.InstancedMesh;
  private readonly coralPositions: { x: number; z: number; baseScale: number }[] =
    [];
  private readonly abyssRuinsMesh: THREE.InstancedMesh;
  private readonly abyssRuinWireMesh: THREE.InstancedMesh;

  // Player assembly & 3 chassis hull groups
  private readonly playerRoot = new THREE.Group();
  private readonly vanguardGroup = new THREE.Group();
  private readonly mantisGroup = new THREE.Group();
  private readonly bastionGroup = new THREE.Group();
  private readonly playerHullMat: THREE.MeshPhysicalMaterial;
  private readonly playerRimUniforms: EnergyRimUniformHandle;
  private readonly playerWireMat: LineMaterial;
  private readonly thrusterMesh: THREE.Mesh;
  private readonly thrusterMat: THREE.MeshBasicMaterial;
  private readonly rapidRailsGroup = new THREE.Group();
  private readonly speedFinsGroup = new THREE.Group();
  private readonly shieldGroup = new THREE.Group();
  private readonly shieldShellMat: THREE.MeshBasicMaterial;
  private readonly shieldWireMat: LineMaterial;
  private readonly droneGroup = new THREE.Group();

  // Instanced pools
  private readonly normalCapsMesh: THREE.InstancedMesh;
  private readonly normalCapWireMesh: THREE.InstancedMesh;
  private readonly normalStalksMesh: THREE.InstancedMesh;
  private readonly poisonCapsMesh: THREE.InstancedMesh;
  private readonly poisonCapWireMesh: THREE.InstancedMesh;
  private readonly volatileCapsMesh: THREE.InstancedMesh;
  private readonly volatileWireMesh: THREE.InstancedMesh;
  private readonly volatileRimUniforms: EnergyRimUniformHandle;

  private readonly podsMesh: THREE.InstancedMesh;
  private readonly podsWireMesh: THREE.InstancedMesh;
  private readonly podsRimUniforms: EnergyRimUniformHandle;

  private readonly playerBulletsMesh: THREE.InstancedMesh;
  private readonly bossBulletsMesh: THREE.InstancedMesh;
  private readonly dashGhostsMesh: THREE.InstancedMesh;
  private readonly cryoRingsMesh: THREE.InstancedMesh;
  private readonly particlesMesh: THREE.InstancedMesh;
  private readonly ringsMesh: THREE.InstancedMesh;
  private readonly sonarMesh: THREE.InstancedMesh;
  private readonly motesMesh: THREE.InstancedMesh;

  // Pooled dynamic point lights (HIGH tier only)
  private readonly flashLightPool: THREE.PointLight[] = [];

  // Pooled composite entity assemblies
  private readonly headPool: {
    group: THREE.Group;
    hullMat: THREE.MeshPhysicalMaterial;
    rimUniforms: EnergyRimUniformHandle;
    wireMat: LineMaterial;
    mandibleMat: LineMaterial;
    legsGroup: THREE.Group;
  }[] = [];

  private readonly spiderPool: {
    group: THREE.Group;
    legLeft: THREE.Group;
    legRight: THREE.Group;
  }[] = [];

  private readonly fleaPool: THREE.Group[] = [];
  private readonly scorpionPool: {
    group: THREE.Group;
    tail: THREE.Group;
  }[] = [];

  private readonly powerupPool: {
    group: THREE.Group;
    coreMesh: THREE.Mesh;
    coreMat: THREE.MeshPhysicalMaterial;
    ringWire: LineSegments2;
    ringMat: LineMaterial;
  }[] = [];

  // Boss assembly
  private readonly bossRoot = new THREE.Group();
  private readonly apexCrownGroup = new THREE.Group();
  private readonly hydraCrownGroup = new THREE.Group();
  private readonly prismCrownGroup = new THREE.Group();
  private readonly prismOrbitalRing: LineSegments2;
  private readonly bossCoreMat: THREE.MeshPhysicalMaterial;
  private readonly bossRimUniforms: EnergyRimUniformHandle;
  private readonly bossCoreWireMat: LineMaterial;
  private readonly bossShieldRing: LineSegments2;
  private readonly bossTelegraphLine: LineSegments2;
  private readonly bossTelegraphMat: LineMaterial;
  private readonly bossTetherHandle: DynamicThickLineHandle;
  private readonly bossSegmentPool: {
    group: THREE.Group;
    mat: THREE.MeshPhysicalMaterial;
    wireMat: LineMaterial;
  }[] = [];

  // Chain lightning pool
  private readonly lightningPool: DynamicThickLineHandle[] = [];

  // Context listeners
  private readonly handleContextLost: (e: Event) => void;
  private readonly handleContextRestored: () => void;
  private onContextStateChange?: (lost: boolean) => void;

  constructor(
    canvas: HTMLCanvasElement,
    popupCanvas: HTMLCanvasElement | null,
    initialPref: GpuQualityPreference,
    onContextStateChange?: (lost: boolean) => void
  ) {
    this.canvas = canvas;
    this.popupCanvas = popupCanvas;
    this.qualityPref = initialPref;
    this.onContextStateChange = onContextStateChange;

    this.isMobileDevice = detectMobileDevice();

    this.renderer = new THREE.WebGLRenderer({
      canvas,
      antialias: true,
      alpha: false,
      powerPreference: 'high-performance',
      stencil: false,
    });
    this.renderer.outputColorSpace = THREE.SRGBColorSpace;
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 1.08;
    this.renderer.setClearColor(0x05080f, 1);

    this.isSoftwareGl = detectSoftwareGl(this.renderer);
    this.activeTier = this.resolveTier(initialPref);

    this.renderer.shadowMap.enabled =
      this.activeTier === 'HIGH' && !this.isSoftwareGl;
    this.renderer.shadowMap.type = THREE.PCFSoftShadowMap;

    this.surfaceTextures = createChitinSurfaceTextures(this.renderer, [7, 8]);

    this.scene = new THREE.Scene();
    this.scene.background = new THREE.Color(0x05080f);
    this.scene.fog = new THREE.FogExp2(0x05080f, 0.0115);

    this.camera = new THREE.PerspectiveCamera(
      BASE_FOV,
      COLS / ROWS,
      0.5,
      190
    );
    this.camera.position.set(0, BASE_CAM_Y, BASE_CAM_Z);
    this.camera.lookAt(0, 0, LOOK_AT_Z);

    // Environment map for grounded metallic/wet-stone reflections
    const pmrem = new THREE.PMREMGenerator(this.renderer);
    const roomEnv = new RoomEnvironment();
    this.envTexture = pmrem.fromScene(roomEnv, 0.04).texture;
    this.scene.environment = this.envTexture;
    roomEnv.dispose();
    pmrem.dispose();

    // Natural Underwater Lighting Rig: sunlit warm key + ocean sky/basalt fill + cool rim
    const hemi = new THREE.HemisphereLight(0x7dd3fc, 0x0a1322, 0.96);
    this.scene.add(hemi);

    this.keyLight = new THREE.DirectionalLight(0xfff2e2, 2.05);
    this.keyLight.position.set(14, 34, 18);
    this.keyLight.castShadow = this.renderer.shadowMap.enabled;
    this.keyLight.shadow.mapSize.set(1024, 1024);
    this.keyLight.shadow.camera.near = 4;
    this.keyLight.shadow.camera.far = 78;
    this.keyLight.shadow.camera.left = -18;
    this.keyLight.shadow.camera.right = 18;
    this.keyLight.shadow.camera.top = 20;
    this.keyLight.shadow.camera.bottom = -20;
    this.keyLight.shadow.radius = 2.5;
    this.keyLight.shadow.bias = -0.0005;
    this.keyLight.shadow.normalBias = 0.02;
    this.scene.add(this.keyLight);

    const rimLight = new THREE.DirectionalLight(0x2dd4bf, 0.85);
    rimLight.position.set(-16, 18, -22);
    this.scene.add(rimLight);

    this.playerLight = new THREE.PointLight(0x99f6e4, 1.85, 11, 2);
    this.playerLight.position.set(0, 1.4, 11.4);
    this.scene.add(this.playerLight);

    // Stage Materials (Restrained Anodized Trim + Textured Basalt Seabed)
    this.borderWireMat = createThickLineMaterial(0x22e58a, 1.85, 0.72, false, 1.12);
    this.zoneLineMat = createThickLineMaterial(0x22e58a, 1.45, 0.42, false, 1.06);

    const floorGeo = new THREE.PlaneGeometry(COLS + 36, ROWS + 36);
    floorGeo.rotateX(-Math.PI / 2);
    const floorMat = new THREE.MeshPhysicalMaterial({
      color: 0xffffff,
      map: this.surfaceTextures.seabedAlbedoMap,
      normalMap: this.surfaceTextures.seabedNormalMap,
      normalScale: new THREE.Vector2(0.75, 0.75),
      roughnessMap: this.surfaceTextures.seabedRoughnessMap,
      roughness: 0.9,
      metalness: 0.16,
      clearcoat: 0.28,
      clearcoatRoughness: 0.44,
    });
    this.floorMesh = new THREE.Mesh(floorGeo, floorMat);
    this.floorMesh.position.y = -0.32;
    this.floorMesh.receiveShadow = this.renderer.shadowMap.enabled;
    this.stageGroup.add(this.floorMesh);

    const shaderFloorGeo = new THREE.PlaneGeometry(COLS + 28, ROWS + 28);
    shaderFloorGeo.rotateX(-Math.PI / 2);
    this.floorShaderMat = createAbyssFloorShaderMaterial({ mode: 'ARENA' });
    const shaderFloorMesh = new THREE.Mesh(shaderFloorGeo, this.floorShaderMat);
    shaderFloorMesh.position.y = -0.305;
    this.stageGroup.add(shaderFloorMesh);

    this.buildStage();
    this.scene.add(this.stageGroup);

    // Subterranean Multi-Layer Parallax Abyss Basalt Pillars
    const ruinGeo = new THREE.CylinderGeometry(0.45, 1.05, 14, 6);
    const ruinMat = new THREE.MeshStandardMaterial({
      color: 0x111a2e,
      bumpMap: this.surfaceTextures.alloyBumpMap,
      bumpScale: 0.04,
      roughnessMap: this.surfaceTextures.alloyRoughnessMap,
      roughness: 0.78,
      metalness: 0.28,
      flatShading: true,
    });
    this.abyssRuinsMesh = new THREE.InstancedMesh(
      ruinGeo,
      ruinMat,
      ABYSS_RUIN_COUNT
    );
    this.abyssRuinsMesh.frustumCulled = false;

    const ruinWireMat = new THREE.MeshBasicMaterial({
      color: 0x38bdf8,
      wireframe: true,
      transparent: true,
      opacity: 0.08,
    });
    this.abyssRuinWireMesh = new THREE.InstancedMesh(
      new THREE.CylinderGeometry(0.47, 1.08, 14.04, 6),
      ruinWireMat,
      ABYSS_RUIN_COUNT
    );
    this.abyssRuinWireMesh.frustumCulled = false;

    for (let i = 0; i < ABYSS_RUIN_COUNT; i += 1) {
      const angle = (i / ABYSS_RUIN_COUNT) * Math.PI * 2 + (i % 3) * 0.14;
      const rx = Math.cos(angle) * (18.5 + (i % 4) * 3.8);
      const rz = Math.sin(angle) * (20.5 + (i % 3) * 4.2);
      const scaleXZ = 0.8 + (i % 5) * 0.25;
      const scaleY = 0.75 + (i % 4) * 0.28;
      this.dummy.position.set(rx, -7.8 - (i % 3) * 1.4, rz);
      this.dummy.rotation.set(0, angle, 0);
      this.dummy.scale.set(scaleXZ, scaleY, scaleXZ);
      this.dummy.updateMatrix();
      this.abyssRuinsMesh.setMatrixAt(i, this.dummy.matrix);
      this.abyssRuinWireMesh.setMatrixAt(i, this.dummy.matrix);
    }
    this.abyssRuinsMesh.instanceMatrix.needsUpdate = true;
    this.abyssRuinWireMesh.instanceMatrix.needsUpdate = true;
    this.scene.add(this.abyssRuinsMesh, this.abyssRuinWireMesh);

    // Volumetric Underwater Abyss Light Shafts (HIGH tier)
    const shaftSpecs: [number, number, number, number, number][] = [
      [-17.2, 8.5, -10.5, 0.16, 0x38bdf8],
      [17.4, 9.0, -7.0, -0.15, 0x22e58a],
      [-16.8, 8.8, 7.5, 0.14, 0x22e58a],
      [17.0, 8.5, 9.5, -0.17, 0x67e8f9],
    ];
    const shaftGeo = new THREE.CylinderGeometry(0.95, 3.1, 20, 14, 1, true);
    for (const [sx, sy, sz, rotZ, hex] of shaftSpecs) {
      const mat = createVolumetricShaftMaterial(hex, 0.055);
      this.volumetricMats.push(mat);
      const beam = new THREE.Mesh(shaftGeo, mat);
      beam.position.set(sx, sy, sz);
      beam.rotation.z = rotZ;
      this.volumetricGroup.add(beam);
    }
    this.volumetricGroup.visible = this.activeTier === 'HIGH';
    this.scene.add(this.volumetricGroup);

    // Outer Bioluminescent Reef Coral Pillars (Textured Veined Carapace)
    const coralGeo = new THREE.CylinderGeometry(0.16, 0.42, 1.9, 6);
    const coralMat = new THREE.MeshPhysicalMaterial({
      color: 0xffffff,
      emissive: 0x0f3b3e,
      emissiveMap: this.surfaceTextures.bioVeinEmissiveMap,
      emissiveIntensity: 0.28,
      bumpMap: this.surfaceTextures.alloyBumpMap,
      bumpScale: 0.03,
      roughnessMap: this.surfaceTextures.alloyRoughnessMap,
      roughness: 0.56,
      metalness: 0.24,
      clearcoat: 0.35,
      flatShading: true,
    });
    this.coralPillarsMesh = new THREE.InstancedMesh(
      coralGeo,
      coralMat,
      CORAL_PILLAR_COUNT
    );
    this.coralPillarsMesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    this.coralPillarsMesh.frustumCulled = false;
    this.coralPillarsMesh.castShadow = true;

    const coralWireMat = new THREE.MeshBasicMaterial({
      color: 0xffffff,
      wireframe: true,
      transparent: true,
      opacity: 0.32,
    });
    this.coralWireMesh = new THREE.InstancedMesh(
      new THREE.CylinderGeometry(0.175, 0.445, 1.94, 6),
      coralWireMat,
      CORAL_PILLAR_COUNT
    );
    this.coralWireMesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    this.coralWireMesh.frustumCulled = false;

    for (let i = 0; i < CORAL_PILLAR_COUNT; i += 1) {
      const side = i % 2 === 0 ? -1 : 1;
      const rowIdx = Math.floor(i / 2);
      const zPos = -12.6 + rowIdx * 4.2 + (side > 0 ? 0.9 : -0.6);
      const xPos = side * (ARENA_HALF_W + 1.25 + (rowIdx % 2) * 0.35);
      const baseScale = 0.8 + ((i * 37) % 10) * 0.045;
      this.coralPositions.push({ x: xPos, z: zPos, baseScale });
    }
    this.scene.add(this.coralPillarsMesh, this.coralWireMesh);

    // Pooled Dynamic Point Lights (activated only on HIGH tier)
    for (let i = 0; i < MAX_FLASH_LIGHTS; i += 1) {
      const pLight = new THREE.PointLight(0xffffff, 0, 13, 2);
      pLight.position.set(0, 1.5, 0);
      this.scene.add(pLight);
      this.flashLightPool.push(pLight);
    }

    // Build Player Interceptor (Brushed Alloy Hull + Textured Rim + Anodized Trim)
    this.playerHullMat = new THREE.MeshPhysicalMaterial({
      color: 0x10b981,
      emissive: 0x064e3b,
      emissiveIntensity: 0.34,
      roughness: 0.36,
      roughnessMap: this.surfaceTextures.alloyRoughnessMap,
      bumpMap: this.surfaceTextures.alloyBumpMap,
      bumpScale: 0.025,
      metalness: 0.76,
      clearcoat: 0.52,
      clearcoatRoughness: 0.24,
      flatShading: true,
    });
    this.playerRimUniforms = applyEnergyRimShader(
      this.playerHullMat,
      0xa7f3d0,
      3.1,
      0.48
    );
    this.playerWireMat = createThickLineMaterial(0xa7f3d0, 1.75, 0.78, false, 1.12);
    this.thrusterMat = new THREE.MeshBasicMaterial({
      color: 0xf59e0b,
      transparent: true,
      opacity: 0.9,
    });
    this.thrusterMat.color.multiplyScalar(1.48);
    this.thrusterMesh = new THREE.Mesh(
      new THREE.ConeGeometry(0.24, 0.75, 6),
      this.thrusterMat
    );
    this.shieldShellMat = new THREE.MeshBasicMaterial({
      color: 0x38bdf8,
      transparent: true,
      opacity: 0.12,
      depthWrite: false,
    });
    this.shieldWireMat = createThickLineMaterial(0x38bdf8, 1.5, 0.72, false, 1.15);
    this.buildPlayer();
    this.scene.add(this.playerRoot);

    // Build Instanced Spore Nodes (Veined Organic Bioluminescence + Stone/Chitin Micro-Texture)
    const normalCapGeo = new THREE.CylinderGeometry(0.24, 0.48, 0.34, 6);
    const normalCapMat = new THREE.MeshPhysicalMaterial({
      color: 0xffffff,
      emissive: 0x0f3d2e,
      emissiveMap: this.surfaceTextures.bioVeinEmissiveMap,
      emissiveIntensity: 0.24,
      bumpMap: this.surfaceTextures.alloyBumpMap,
      bumpScale: 0.028,
      roughnessMap: this.surfaceTextures.alloyRoughnessMap,
      roughness: 0.56,
      metalness: 0.18,
      clearcoat: 0.35,
      clearcoatRoughness: 0.32,
      flatShading: true,
    });
    this.normalCapsMesh = new THREE.InstancedMesh(
      normalCapGeo,
      normalCapMat,
      MAX_SPORES
    );
    this.normalCapsMesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    this.normalCapsMesh.frustumCulled = false;
    this.normalCapsMesh.castShadow = true;

    const normalCapWireMat = new THREE.MeshBasicMaterial({
      color: 0xffffff,
      wireframe: true,
      transparent: true,
      opacity: 0.24,
    });
    this.normalCapWireMesh = new THREE.InstancedMesh(
      new THREE.CylinderGeometry(0.255, 0.505, 0.36, 6),
      normalCapWireMat,
      MAX_SPORES
    );
    this.normalCapWireMesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    this.normalCapWireMesh.frustumCulled = false;

    const stalkGeo = new THREE.CylinderGeometry(0.14, 0.2, 0.32, 6);
    const stalkMat = new THREE.MeshStandardMaterial({
      color: 0x162033,
      bumpMap: this.surfaceTextures.alloyBumpMap,
      bumpScale: 0.025,
      roughness: 0.78,
      metalness: 0.15,
      flatShading: true,
    });
    this.normalStalksMesh = new THREE.InstancedMesh(
      stalkGeo,
      stalkMat,
      MAX_SPORES
    );
    this.normalStalksMesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    this.normalStalksMesh.frustumCulled = false;

    const poisonCapGeo = new THREE.ConeGeometry(0.46, 0.68, 5);
    const poisonCapMat = new THREE.MeshPhysicalMaterial({
      color: 0xffffff,
      emissive: 0x7f1d1d,
      emissiveMap: this.surfaceTextures.bioVeinEmissiveMap,
      emissiveIntensity: 0.62,
      bumpMap: this.surfaceTextures.alloyBumpMap,
      bumpScale: 0.03,
      roughness: 0.42,
      metalness: 0.32,
      clearcoat: 0.55,
      flatShading: true,
    });
    this.poisonCapsMesh = new THREE.InstancedMesh(
      poisonCapGeo,
      poisonCapMat,
      MAX_SPORES
    );
    this.poisonCapsMesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    this.poisonCapsMesh.frustumCulled = false;
    this.poisonCapsMesh.castShadow = true;

    const poisonWireMat = new THREE.MeshBasicMaterial({
      color: 0xffffff,
      wireframe: true,
      transparent: true,
      opacity: 0.48,
    });
    this.poisonCapWireMesh = new THREE.InstancedMesh(
      new THREE.ConeGeometry(0.5, 0.74, 5),
      poisonWireMat,
      MAX_SPORES
    );
    this.poisonCapWireMesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    this.poisonCapWireMesh.frustumCulled = false;

    const volatileCapGeo = new THREE.OctahedronGeometry(0.42, 0);
    volatileCapGeo.scale(1.0, 1.45, 1.0);
    const volatileCapMat = new THREE.MeshPhysicalMaterial({
      color: 0xffffff,
      emissive: 0xb45309,
      emissiveMap: this.surfaceTextures.bioVeinEmissiveMap,
      emissiveIntensity: 0.92,
      bumpMap: this.surfaceTextures.alloyBumpMap,
      bumpScale: 0.025,
      roughness: 0.28,
      metalness: 0.44,
      clearcoat: 0.78,
      flatShading: true,
    });
    this.volatileRimUniforms = applyEnergyRimShader(
      volatileCapMat,
      0xfde047,
      2.6,
      0.72
    );
    this.volatileCapsMesh = new THREE.InstancedMesh(
      volatileCapGeo,
      volatileCapMat,
      MAX_VOLATILE
    );
    this.volatileCapsMesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    this.volatileCapsMesh.frustumCulled = false;
    this.volatileCapsMesh.castShadow = true;

    const volatileWireMat = new THREE.MeshBasicMaterial({
      color: 0xffffff,
      wireframe: true,
      transparent: true,
      opacity: 0.62,
    });
    const volatileWireGeo = new THREE.OctahedronGeometry(0.46, 0);
    volatileWireGeo.scale(1.0, 1.48, 1.0);
    this.volatileWireMesh = new THREE.InstancedMesh(
      volatileWireGeo,
      volatileWireMat,
      MAX_VOLATILE
    );
    this.volatileWireMesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    this.volatileWireMesh.frustumCulled = false;

    this.scene.add(
      this.normalStalksMesh,
      this.normalCapsMesh,
      this.normalCapWireMesh,
      this.poisonCapsMesh,
      this.poisonCapWireMesh,
      this.volatileCapsMesh,
      this.volatileWireMesh
    );

    // Build Instanced Centipede Pods (Textured Chitin Carapace)
    const podGeo = new THREE.DodecahedronGeometry(0.4, 0);
    const podMat = new THREE.MeshPhysicalMaterial({
      color: 0xffffff,
      emissive: 0x0c4a6e,
      emissiveMap: this.surfaceTextures.bioVeinEmissiveMap,
      emissiveIntensity: 0.26,
      bumpMap: this.surfaceTextures.alloyBumpMap,
      bumpScale: 0.03,
      roughnessMap: this.surfaceTextures.alloyRoughnessMap,
      roughness: 0.44,
      metalness: 0.46,
      clearcoat: 0.52,
      clearcoatRoughness: 0.26,
      flatShading: true,
    });
    this.podsRimUniforms = applyEnergyRimShader(podMat, 0xe0f2fe, 3.0, 0.38);
    this.podsMesh = new THREE.InstancedMesh(podGeo, podMat, MAX_PODS);
    this.podsMesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    this.podsMesh.frustumCulled = false;
    this.podsMesh.castShadow = true;

    const podWireMat = new THREE.MeshBasicMaterial({
      color: 0xffffff,
      wireframe: true,
      transparent: true,
      opacity: 0.3,
    });
    this.podsWireMesh = new THREE.InstancedMesh(
      new THREE.DodecahedronGeometry(0.43, 0),
      podWireMat,
      MAX_PODS
    );
    this.podsWireMesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    this.podsWireMesh.frustumCulled = false;
    this.scene.add(this.podsMesh, this.podsWireMesh);

    // Build Instanced Bullets, Dash Ghosts, Cryo Nodes, Particles, Rings, Motes
    const pBulletGeo = new THREE.OctahedronGeometry(0.16, 0);
    pBulletGeo.scale(0.85, 0.85, 2.5);
    this.playerBulletsMesh = new THREE.InstancedMesh(
      pBulletGeo,
      new THREE.MeshBasicMaterial({ color: 0xffffff }),
      MAX_PLAYER_BULLETS
    );
    this.playerBulletsMesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    this.playerBulletsMesh.frustumCulled = false;

    const bBulletGeo = new THREE.OctahedronGeometry(0.24, 0);
    this.bossBulletsMesh = new THREE.InstancedMesh(
      bBulletGeo,
      new THREE.MeshBasicMaterial({ color: 0xffffff }),
      MAX_BOSS_BULLETS
    );
    this.bossBulletsMesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    this.bossBulletsMesh.frustumCulled = false;

    const ghostGeo = new THREE.ConeGeometry(0.5, 1.05, 4);
    ghostGeo.rotateX(-Math.PI / 2);
    ghostGeo.scale(1.1, 0.35, 1.0);
    this.dashGhostsMesh = new THREE.InstancedMesh(
      ghostGeo,
      new THREE.MeshBasicMaterial({
        color: 0xffffff,
        transparent: true,
        opacity: 0.45,
        wireframe: true,
      }),
      MAX_DASH_GHOSTS
    );
    this.dashGhostsMesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    this.dashGhostsMesh.frustumCulled = false;

    const cryoGeo = new THREE.RingGeometry(0.78, 1.0, 6);
    cryoGeo.rotateX(-Math.PI / 2);
    this.cryoRingsMesh = new THREE.InstancedMesh(
      cryoGeo,
      new THREE.MeshBasicMaterial({
        color: 0x67e8f9,
        transparent: true,
        opacity: 0.52,
        side: THREE.DoubleSide,
      }),
      MAX_CRYO_NODES
    );
    this.cryoRingsMesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    this.cryoRingsMesh.frustumCulled = false;

    this.particlesMesh = new THREE.InstancedMesh(
      new THREE.OctahedronGeometry(0.14, 0),
      new THREE.MeshBasicMaterial({ color: 0xffffff }),
      MAX_PARTICLES
    );
    this.particlesMesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    this.particlesMesh.frustumCulled = false;

    const ringGeo = new THREE.RingGeometry(0.84, 1.0, 14);
    ringGeo.rotateX(-Math.PI / 2);
    this.ringsMesh = new THREE.InstancedMesh(
      ringGeo,
      new THREE.MeshBasicMaterial({
        color: 0xffffff,
        transparent: true,
        opacity: 0.72,
        side: THREE.DoubleSide,
      }),
      MAX_RINGS
    );
    this.ringsMesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    this.ringsMesh.frustumCulled = false;

    this.motesMesh = new THREE.InstancedMesh(
      new THREE.OctahedronGeometry(0.11, 0),
      new THREE.MeshBasicMaterial({
        color: 0x67e8f9,
        transparent: true,
        opacity: 0.28,
      }),
      MAX_MOTES
    );
    this.motesMesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    this.motesMesh.frustumCulled = false;

    const sonarGeo = new THREE.RingGeometry(0.86, 1.0, 28);
    sonarGeo.rotateX(-Math.PI / 2);
    this.sonarMesh = new THREE.InstancedMesh(
      sonarGeo,
      new THREE.MeshBasicMaterial({
        color: 0xffffff,
        transparent: true,
        opacity: 0.85,
        side: THREE.DoubleSide,
        depthWrite: false,
      }),
      MAX_SONAR
    );
    this.sonarMesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    this.sonarMesh.frustumCulled = false;

    this.scene.add(
      this.playerBulletsMesh,
      this.bossBulletsMesh,
      this.dashGhostsMesh,
      this.cryoRingsMesh,
      this.particlesMesh,
      this.ringsMesh,
      this.sonarMesh,
      this.motesMesh
    );

    // Build Pooled Composite Entities
    this.buildHeadPool();
    this.buildSpiderPool();
    this.buildFleaPool();
    this.buildScorpionPool();
    this.buildPowerupPool();
    this.buildLightningPool();

    // Build Boss Assembly (Textured Chitin Carapace + Organic Vein Glow + Restrained Trim)
    this.bossCoreMat = new THREE.MeshPhysicalMaterial({
      color: 0xff4d6d,
      emissive: 0x9f1239,
      emissiveMap: this.surfaceTextures.bioVeinEmissiveMap,
      emissiveIntensity: 0.72,
      bumpMap: this.surfaceTextures.alloyBumpMap,
      bumpScale: 0.032,
      roughnessMap: this.surfaceTextures.alloyRoughnessMap,
      roughness: 0.4,
      metalness: 0.62,
      clearcoat: 0.58,
      clearcoatRoughness: 0.24,
      flatShading: true,
    });
    this.bossRimUniforms = applyEnergyRimShader(
      this.bossCoreMat,
      0xffcdd6,
      2.9,
      0.62
    );
    this.bossCoreWireMat = createThickLineMaterial(0xffcdd6, 1.85, 0.78, false, 1.15);

    const shieldRingGeo = new THREE.CylinderGeometry(1.9, 1.9, 0.2, 8);
    this.bossShieldRing = createThickEdges(shieldRingGeo, 0x38bdf8, 1.65, 0.72, 10, false, 1.15);
    shieldRingGeo.dispose();

    this.bossTelegraphLine = createThickSegmentsFromPoints(
      [-0.9, 0.35, 1.2, -0.9, 0.35, 22, 0.9, 0.35, 1.2, 0.9, 0.35, 22],
      0xff4d6d,
      2.1,
      0.68,
      false,
      1.25
    );
    this.bossTelegraphMat = this.bossTelegraphLine.material;

    this.bossTetherHandle = createDynamicThickLinePoolItem(
      MAX_BOSS_SEGMENTS,
      0x38bdf8,
      1.7,
      0.64,
      1.22
    );

    const prismOrbitalGeo = new THREE.TorusGeometry(1.75, 0.04, 6, 12);
    prismOrbitalGeo.rotateX(Math.PI / 2);
    this.prismOrbitalRing = createThickEdges(
      prismOrbitalGeo,
      0x67e8f9,
      1.65,
      0.75,
      10,
      false,
      1.15
    );
    prismOrbitalGeo.dispose();

    this.buildBoss();
    this.scene.add(this.bossRoot);

    this.applyTierVisualSettings();
    this.setupPostprocessing();

    // Context Loss / Restore Guards
    this.handleContextLost = (e: Event) => {
      e.preventDefault();
      this.contextLost = true;
      this.onContextStateChange?.(true);
    };
    this.handleContextRestored = () => {
      this.contextLost = false;
      this.applyTierVisualSettings();
      this.setupPostprocessing();
      this.resize(this.width, this.height);
      this.onContextStateChange?.(false);
    };
    canvas.addEventListener('webglcontextlost', this.handleContextLost);
    canvas.addEventListener('webglcontextrestored', this.handleContextRestored);
  }

  public setVisualStyle(style: 'STARFOX_SNES' | 'MODERN_PBR') {
    if (style === 'STARFOX_SNES') {
      this.scene.background = new THREE.Color(0x080B1A);
      this.renderer.setClearColor(0x080B1A, 1);
    } else {
      this.scene.background = new THREE.Color(0x05080f);
      this.renderer.setClearColor(0x05080f, 1);
    }
  }

  private resolveTier(pref: GpuQualityPreference): ResolvedGpuTier {
    if (pref === 'LITE') return 'LITE';
    if (pref === 'HIGH') return 'HIGH';
    return this.isSoftwareGl ? 'LITE' : 'HIGH';
  }

  private applyTierVisualSettings() {
    const high = this.activeTier === 'HIGH';
    const allowShadows = high && !this.isSoftwareGl;
    this.renderer.shadowMap.enabled = allowShadows;
    this.keyLight.castShadow = allowShadows;
    this.floorMesh.receiveShadow = allowShadows;
    this.volumetricGroup.visible = high;
    this.abyssRuinsMesh.count = high
      ? ABYSS_RUIN_COUNT
      : Math.floor(ABYSS_RUIN_COUNT / 2);
    this.abyssRuinWireMesh.count = this.abyssRuinsMesh.count;
  }

  public getCapabilities(): ThreeRendererCapabilities {
    return {
      isSoftwareGl: this.isSoftwareGl,
      isMobileDevice: this.isMobileDevice,
      activeTier: this.activeTier,
      contextLost: this.contextLost,
    };
  }

  public setQualityPreference(pref: GpuQualityPreference): ResolvedGpuTier {
    if (this.qualityPref === pref) return this.activeTier;
    this.qualityPref = pref;
    const nextTier = this.resolveTier(pref);
    if (nextTier !== this.activeTier) {
      this.activeTier = nextTier;
      this.applyTierVisualSettings();
      this.setupPostprocessing();
      this.resize(this.width, this.height);
    }
    return this.activeTier;
  }

  public setFlybyPointer(nx: number, ny: number) {
    this.flybyPointerX = THREE.MathUtils.clamp(nx, -1, 1);
    this.flybyPointerY = THREE.MathUtils.clamp(ny, -1, 1);
  }

  private setupPostprocessing() {
    if (this.bloomComposer) {
      this.bloomComposer.dispose();
      this.bloomComposer = null;
    }

    if (this.activeTier !== 'HIGH' || this.contextLost) {
      return;
    }

    try {
      const maxDpr = this.isMobileDevice ? 1.75 : 2;
      const dpr = Math.min(window.devicePixelRatio || 1, maxDpr);
      const bloomScale = this.isMobileDevice ? 0.5 : 0.75;
      this.bloomComposer = createVectorBloomComposer(
        this.renderer,
        this.scene,
        this.camera,
        this.width,
        this.height,
        dpr,
        {
          strength: 0.28,
          radius: 0.42,
          threshold: 0.78,
          bloomScale,
          msaaSamples: this.isMobileDevice ? 2 : 4,
        }
      );
    } catch {
      this.bloomComposer = null;
      this.activeTier = 'LITE';
      this.applyTierVisualSettings();
    }
  }

  public resize(width: number, height: number) {
    if (width <= 0 || height <= 0) return;
    this.width = width;
    this.height = height;

    const maxDpr =
      this.activeTier === 'HIGH' ? (this.isMobileDevice ? 1.75 : 2) : 1.25;
    const dpr = Math.min(window.devicePixelRatio || 1, maxDpr);

    this.renderer.setPixelRatio(dpr);
    this.renderer.setSize(width, height, false);

    if (this.bloomComposer) {
      this.bloomComposer.resize(width, height, dpr);
    }

    if (this.popupCanvas) {
      const targetW = Math.round(width * dpr);
      const targetH = Math.round(height * dpr);
      if (
        this.popupCanvas.width !== targetW ||
        this.popupCanvas.height !== targetH
      ) {
        this.popupCanvas.width = targetW;
        this.popupCanvas.height = targetH;
      }
    }

    this.fitCameraToArena();
  }

  private fitCameraToArena() {
    const aspect = this.width / Math.max(1, this.height);
    this.camera.aspect = aspect;
    this.camera.fov = BASE_FOV;
    this.camera.position.set(0, BASE_CAM_Y, BASE_CAM_Z);
    this.camera.lookAt(0, 0, LOOK_AT_Z);
    this.camera.updateProjectionMatrix();
    this.camera.updateMatrixWorld(true);

    // Project outer rails of the 28x32 arena to guarantee zero clipping at deeper 3D tilt
    const marginX = ARENA_HALF_W + 0.95;
    const marginZ = ARENA_HALF_H + 0.95;
    const corners = [
      [-marginX, 0.35, -marginZ],
      [marginX, 0.35, -marginZ],
      [-marginX, 0, marginZ],
      [marginX, 0, marginZ],
    ];

    let maxNdc = 0;
    for (const [cx, cy, cz] of corners) {
      this.projVec.set(cx, cy, cz).project(this.camera);
      maxNdc = Math.max(
        maxNdc,
        Math.abs(this.projVec.x),
        Math.abs(this.projVec.y)
      );
    }

    const targetMaxNdc = 0.93;
    this.camFitScale = maxNdc > targetMaxNdc ? maxNdc / targetMaxNdc : 1;
    this.camera.position.set(
      0,
      BASE_CAM_Y * this.camFitScale,
      BASE_CAM_Z * this.camFitScale
    );
    this.camera.lookAt(0, 0, LOOK_AT_Z);
    this.camera.updateMatrixWorld(true);
  }

  public screenToLogical(
    clientX: number,
    clientY: number
  ): { x: number; y: number } | null {
    const rect = this.canvas.getBoundingClientRect();
    if (rect.width <= 0 || rect.height <= 0) return null;

    this.pointerNdc.x = ((clientX - rect.left) / rect.width) * 2 - 1;
    this.pointerNdc.y = -((clientY - rect.top) / rect.height) * 2 + 1;

    this.raycaster.setFromCamera(this.pointerNdc, this.camera);
    const hit = this.raycaster.ray.intersectPlane(
      this.arenaPlane,
      this.hitPoint
    );
    if (!hit) return null;

    return {
      x: toLogicalX(hit.x),
      y: toLogicalY(hit.z),
    };
  }

  private buildStage() {
    // Defense threshold line + diagonal chevrons (thick LineSegments2)
    const zoneZ = PLAYER_ZONE_TOP_ROW - ARENA_HALF_H;
    const zonePts: number[] = [
      -ARENA_HALF_W,
      -0.2,
      zoneZ,
      ARENA_HALF_W,
      -0.2,
      zoneZ,
    ];
    for (let x = -ARENA_HALF_W; x < ARENA_HALF_W; x += 1) {
      zonePts.push(x, -0.2, zoneZ + 0.1, x + 0.35, -0.2, zoneZ + 0.35);
    }
    const zoneLineGeo = new LineSegmentsGeometry();
    zoneLineGeo.setPositions(zonePts);
    this.stageGroup.add(new LineSegments2(zoneLineGeo, this.zoneLineMat));

    // Elevated perimeter frame rails (machined dark steel + subtle rim trim)
    const railMat = new THREE.MeshPhysicalMaterial({
      color: 0x131c2e,
      bumpMap: this.surfaceTextures.alloyBumpMap,
      bumpScale: 0.03,
      roughnessMap: this.surfaceTextures.alloyRoughnessMap,
      roughness: 0.58,
      metalness: 0.66,
      clearcoat: 0.3,
      flatShading: true,
    });
    const railSpecs: [number, number, number, number, number, number][] = [
      [0, -0.08, -ARENA_HALF_H - 0.25, COLS + 0.9, 0.38, 0.44],
      [0, -0.08, ARENA_HALF_H + 0.25, COLS + 0.9, 0.38, 0.44],
      [-ARENA_HALF_W - 0.25, -0.08, 0, 0.44, 0.38, ROWS + 0.1],
      [ARENA_HALF_W + 0.25, -0.08, 0, 0.44, 0.38, ROWS + 0.1],
    ];
    for (const [rx, ry, rz, rw, rh, rd] of railSpecs) {
      const geo = new THREE.BoxGeometry(rw, rh, rd);
      const mesh = new THREE.Mesh(geo, railMat);
      mesh.position.set(rx, ry, rz);
      mesh.castShadow = true;
      mesh.receiveShadow = true;
      this.stageGroup.add(mesh);

      const wire = new LineSegments2(
        createThickEdgesGeometry(geo, 15),
        this.borderWireMat
      );
      wire.position.copy(mesh.position);
      this.stageGroup.add(wire);
    }
  }

  private buildPlayer() {
    const canopyMat = new THREE.MeshPhysicalMaterial({
      color: 0x0f172a,
      roughness: 0.08,
      metalness: 0.9,
      clearcoat: 1.0,
      clearcoatRoughness: 0.06,
      flatShading: true,
    });

    // 1. VANGUARD — Swept Delta-Wing Interceptor
    const vanguardShape = new THREE.Shape();
    vanguardShape.moveTo(0, 0.72);
    vanguardShape.lineTo(0.62, -0.45);
    vanguardShape.lineTo(0.22, -0.3);
    vanguardShape.lineTo(0, -0.52);
    vanguardShape.lineTo(-0.22, -0.3);
    vanguardShape.lineTo(-0.62, -0.45);
    vanguardShape.closePath();

    const vanguardGeo = new THREE.ExtrudeGeometry(vanguardShape, {
      depth: 0.22,
      bevelEnabled: true,
      bevelThickness: 0.08,
      bevelSize: 0.06,
      bevelSegments: 1,
    });
    vanguardGeo.rotateX(-Math.PI / 2);
    vanguardGeo.center();

    const vHull = new THREE.Mesh(vanguardGeo, this.playerHullMat);
    vHull.position.y = 0.28;
    vHull.castShadow = true;
    const vWire = new LineSegments2(
      createThickEdgesGeometry(vanguardGeo, 14),
      this.playerWireMat
    );
    vWire.position.copy(vHull.position);
    this.vanguardGroup.add(vHull, vWire);

    // 2. MANTIS — Forward-Swept Piercing Striker
    const mantisShape = new THREE.Shape();
    mantisShape.moveTo(0, 0.92);
    mantisShape.lineTo(0.22, 0.12);
    mantisShape.lineTo(0.72, 0.34);
    mantisShape.lineTo(0.42, -0.42);
    mantisShape.lineTo(0.14, -0.34);
    mantisShape.lineTo(0, -0.56);
    mantisShape.lineTo(-0.14, -0.34);
    mantisShape.lineTo(-0.42, -0.42);
    mantisShape.lineTo(-0.72, 0.34);
    mantisShape.lineTo(-0.22, 0.12);
    mantisShape.closePath();

    const mantisGeo = new THREE.ExtrudeGeometry(mantisShape, {
      depth: 0.18,
      bevelEnabled: true,
      bevelThickness: 0.07,
      bevelSize: 0.05,
      bevelSegments: 1,
    });
    mantisGeo.rotateX(-Math.PI / 2);
    mantisGeo.center();

    const mHull = new THREE.Mesh(mantisGeo, this.playerHullMat);
    mHull.position.y = 0.28;
    mHull.castShadow = true;
    const mWire = new LineSegments2(
      createThickEdgesGeometry(mantisGeo, 14),
      this.playerWireMat
    );
    mWire.position.copy(mHull.position);
    this.mantisGroup.add(mHull, mWire);
    this.mantisGroup.visible = false;

    // 3. BASTION — Broad Twin-Prow Reef-Breaker
    const bastionShape = new THREE.Shape();
    bastionShape.moveTo(0, 0.44);
    bastionShape.lineTo(0.28, 0.68);
    bastionShape.lineTo(0.74, 0.22);
    bastionShape.lineTo(0.74, -0.46);
    bastionShape.lineTo(0.24, -0.42);
    bastionShape.lineTo(0, -0.55);
    bastionShape.lineTo(-0.24, -0.42);
    bastionShape.lineTo(-0.74, -0.46);
    bastionShape.lineTo(-0.74, 0.22);
    bastionShape.lineTo(-0.28, 0.68);
    bastionShape.closePath();

    const bastionGeo = new THREE.ExtrudeGeometry(bastionShape, {
      depth: 0.26,
      bevelEnabled: true,
      bevelThickness: 0.09,
      bevelSize: 0.06,
      bevelSegments: 1,
    });
    bastionGeo.rotateX(-Math.PI / 2);
    bastionGeo.center();

    const bHull = new THREE.Mesh(bastionGeo, this.playerHullMat);
    bHull.position.y = 0.29;
    bHull.castShadow = true;
    const bWire = new LineSegments2(
      createThickEdgesGeometry(bastionGeo, 14),
      this.playerWireMat
    );
    bWire.position.copy(bHull.position);
    this.bastionGroup.add(bHull, bWire);
    this.bastionGroup.visible = false;

    this.playerRoot.add(
      this.vanguardGroup,
      this.mantisGroup,
      this.bastionGroup
    );

    // Tinted glass cockpit canopy (shared across chassis)
    const canopyGeo = new THREE.ConeGeometry(0.2, 0.48, 4);
    canopyGeo.rotateX(-Math.PI / 2);
    canopyGeo.rotateZ(Math.PI / 4);
    canopyGeo.scale(0.85, 0.6, 1.0);
    const canopy = new THREE.Mesh(canopyGeo, canopyMat);
    canopy.position.set(0, 0.47, -0.04);
    const canopyWire = createThickEdges(canopyGeo, 0xe0f2fe, 1.7, 0.9, 10);
    canopyWire.position.copy(canopy.position);
    this.playerRoot.add(canopy, canopyWire);

    // Plasma Thruster Cone
    this.thrusterMesh.rotation.x = Math.PI / 2;
    this.thrusterMesh.position.set(0, 0.26, 0.72);
    this.playerRoot.add(this.thrusterMesh);

    // Twin Rapid-Fire Muzzle Rails
    const railGeo = new THREE.CylinderGeometry(0.055, 0.055, 0.55, 6);
    railGeo.rotateX(Math.PI / 2);
    const railMat = new THREE.MeshBasicMaterial({ color: 0x34d399 });
    const railL = new THREE.Mesh(railGeo, railMat);
    railL.position.set(-0.28, 0.28, -0.45);
    const railR = new THREE.Mesh(railGeo, railMat);
    railR.position.set(0.28, 0.28, -0.45);
    this.rapidRailsGroup.add(railL, railR);
    this.rapidRailsGroup.visible = false;
    this.playerRoot.add(this.rapidRailsGroup);

    // Speed-Boost Slipstream Wing Fins
    const finGeo = new THREE.BoxGeometry(0.06, 0.08, 0.65);
    const finMat = new THREE.MeshBasicMaterial({ color: 0xf59e0b });
    const finL = new THREE.Mesh(finGeo, finMat);
    finL.position.set(-0.62, 0.26, 0.55);
    const finR = new THREE.Mesh(finGeo, finMat);
    finR.position.set(0.62, 0.26, 0.55);
    this.speedFinsGroup.add(finL, finR);
    this.speedFinsGroup.visible = false;
    this.playerRoot.add(this.speedFinsGroup);

    // Aegis Shield Dome
    const shieldGeo = new THREE.IcosahedronGeometry(1.02, 1);
    const shieldShell = new THREE.Mesh(shieldGeo, this.shieldShellMat);
    const shieldWire = new LineSegments2(
      createThickEdgesGeometry(shieldGeo, 8),
      this.shieldWireMat
    );
    this.shieldGroup.add(shieldShell, shieldWire);
    this.shieldGroup.position.y = 0.28;
    this.shieldGroup.visible = false;
    this.playerRoot.add(this.shieldGroup);

    // Orbiting Sentinel Drone (detached in world coordinates)
    const droneGeo = new THREE.OctahedronGeometry(0.26, 0);
    const droneMat = new THREE.MeshPhysicalMaterial({
      color: 0xfef08a,
      emissive: 0xca8a04,
      emissiveIntensity: 1.25,
      clearcoat: 0.85,
      flatShading: true,
    });
    const droneMesh = new THREE.Mesh(droneGeo, droneMat);
    droneMesh.castShadow = true;
    const droneWire = createThickEdges(droneGeo, 0xfde047, 1.8, 0.95, 10, false, 1.55);
    this.droneGroup.add(droneMesh, droneWire);
    this.droneGroup.visible = false;
    this.scene.add(this.droneGroup);
  }

  private buildHeadPool() {
    const headShape = new THREE.Shape();
    headShape.moveTo(0.56, 0);
    headShape.lineTo(0.12, -0.48);
    headShape.lineTo(-0.46, -0.36);
    headShape.lineTo(-0.32, 0);
    headShape.lineTo(-0.46, 0.36);
    headShape.lineTo(0.12, 0.48);
    headShape.closePath();

    const sharedHeadGeo = new THREE.ExtrudeGeometry(headShape, {
      depth: 0.32,
      bevelEnabled: true,
      bevelThickness: 0.08,
      bevelSize: 0.06,
      bevelSegments: 1,
    });
    sharedHeadGeo.rotateX(-Math.PI / 2);
    sharedHeadGeo.center();

    const sharedHeadEdges = createThickEdgesGeometry(sharedHeadGeo, 14);
    const mandibleGeo = new LineSegmentsGeometry();
    mandibleGeo.setPositions([
      0.42, 0.05, -0.2, 0.76, 0.05, -0.32,
      0.42, 0.05, 0.2, 0.76, 0.05, 0.32,
    ]);
    const eyeGeo = new THREE.OctahedronGeometry(0.09, 0);
    const eyeMat = new THREE.MeshBasicMaterial({ color: 0xffffff });
    const legsGeo = new LineSegmentsGeometry();
    legsGeo.setPositions([
      -0.14, 0, -0.36, -0.24, -0.05, -0.62,
      0.14, 0, -0.36, 0.24, -0.05, -0.62,
      -0.14, 0, 0.36, -0.24, -0.05, 0.62,
      0.14, 0, 0.36, 0.24, -0.05, 0.62,
    ]);

    for (let i = 0; i < MAX_HEADS; i += 1) {
      const group = new THREE.Group();
      const hullMat = new THREE.MeshPhysicalMaterial({
        color: 0xff4d6d,
        emissive: 0x4c0519,
        emissiveIntensity: 0.68,
        roughness: 0.24,
        metalness: 0.55,
        clearcoat: 0.88,
        clearcoatRoughness: 0.16,
        flatShading: true,
      });
      const rimUniforms = applyEnergyRimShader(hullMat, 0xff9eab, 2.3, 0.75);
      const wireMat = createThickLineMaterial(0xff9eab, 2.0, 0.95);
      const mandibleMat = createThickLineMaterial(0xfde047, 2.2, 0.98);

      const body = new THREE.Mesh(sharedHeadGeo, hullMat);
      body.position.y = 0.28;
      body.castShadow = true;
      const wire = new LineSegments2(sharedHeadEdges, wireMat);
      wire.position.y = 0.28;
      const mandibles = new LineSegments2(mandibleGeo, mandibleMat);
      mandibles.position.y = 0.26;

      const eyeL = new THREE.Mesh(eyeGeo, eyeMat);
      eyeL.position.set(0.2, 0.46, -0.2);
      const eyeR = new THREE.Mesh(eyeGeo, eyeMat);
      eyeR.position.set(0.2, 0.46, 0.2);

      const legsGroup = new THREE.Group();
      const legs = new LineSegments2(legsGeo, wireMat);
      legs.position.y = 0.2;
      legsGroup.add(legs);

      group.add(body, wire, mandibles, eyeL, eyeR, legsGroup);
      group.visible = false;
      this.scene.add(group);
      this.headPool.push({
        group,
        hullMat,
        rimUniforms,
        wireMat,
        mandibleMat,
        legsGroup,
      });
    }
  }

  private buildSpiderPool() {
    const thoraxGeo = new THREE.OctahedronGeometry(0.36, 0);
    thoraxGeo.scale(1.1, 0.65, 0.9);
    const abdomenGeo = new THREE.DodecahedronGeometry(0.34, 0);
    const bodyMat = new THREE.MeshPhysicalMaterial({
      color: 0xf43f5e,
      emissive: 0x4c0519,
      emissiveIntensity: 0.72,
      roughness: 0.26,
      metalness: 0.52,
      clearcoat: 0.84,
      flatShading: true,
    });
    const wireMat = createThickLineMaterial(0xfda4af, 1.9, 0.95);

    const thoraxEdges = createThickEdgesGeometry(thoraxGeo, 12);
    const abdomenEdges = createThickEdgesGeometry(abdomenGeo, 12);

    const leftLegGeo = new LineSegmentsGeometry();
    leftLegGeo.setPositions([
      -0.2, 0.15, -0.2, -0.68, 0.35, -0.45,
      -0.68, 0.35, -0.45, -0.88, -0.05, -0.58,
      -0.24, 0.15, 0, -0.74, 0.38, 0,
      -0.74, 0.38, 0, -0.95, -0.05, 0,
      -0.2, 0.15, 0.2, -0.68, 0.35, 0.45,
      -0.68, 0.35, 0.45, -0.88, -0.05, 0.58,
    ]);
    const rightLegGeo = new LineSegmentsGeometry();
    rightLegGeo.setPositions([
      0.2, 0.15, -0.2, 0.68, 0.35, -0.45,
      0.68, 0.35, -0.45, 0.88, -0.05, -0.58,
      0.24, 0.15, 0, 0.74, 0.38, 0,
      0.74, 0.38, 0, 0.95, -0.05, 0,
      0.2, 0.15, 0.2, 0.68, 0.35, 0.45,
      0.68, 0.35, 0.45, 0.88, -0.05, 0.58,
    ]);

    for (let i = 0; i < MAX_SPIDERS; i += 1) {
      const group = new THREE.Group();
      const thorax = new THREE.Mesh(thoraxGeo, bodyMat);
      thorax.position.set(0, 0.28, 0.08);
      thorax.castShadow = true;
      const abdomen = new THREE.Mesh(abdomenGeo, bodyMat);
      abdomen.position.set(0, 0.32, -0.28);
      abdomen.castShadow = true;

      const thoraxWire = new LineSegments2(thoraxEdges, wireMat);
      thoraxWire.position.copy(thorax.position);
      const abdomenWire = new LineSegments2(abdomenEdges, wireMat);
      abdomenWire.position.copy(abdomen.position);

      const legLeft = new THREE.Group();
      legLeft.add(new LineSegments2(leftLegGeo, wireMat));
      legLeft.position.y = 0.2;

      const legRight = new THREE.Group();
      legRight.add(new LineSegments2(rightLegGeo, wireMat));
      legRight.position.y = 0.2;

      group.add(thorax, abdomen, thoraxWire, abdomenWire, legLeft, legRight);
      group.visible = false;
      this.scene.add(group);
      this.spiderPool.push({ group, legLeft, legRight });
    }
  }

  private buildFleaPool() {
    const dartGeo = new THREE.ConeGeometry(0.36, 0.92, 4);
    dartGeo.rotateX(Math.PI / 2);
    const dartMat = new THREE.MeshPhysicalMaterial({
      color: 0x38bdf8,
      emissive: 0x0c4a6e,
      emissiveIntensity: 0.75,
      clearcoat: 0.88,
      flatShading: true,
    });
    const wireMat = createThickLineMaterial(0xbae6fd, 2.0, 0.96);
    const dartEdges = createThickEdgesGeometry(dartGeo, 10);

    for (let i = 0; i < MAX_FLEAS; i += 1) {
      const group = new THREE.Group();
      const body = new THREE.Mesh(dartGeo, dartMat);
      body.position.y = 0.3;
      body.castShadow = true;
      const wire = new LineSegments2(dartEdges, wireMat);
      wire.position.y = 0.3;
      group.add(body, wire);
      group.visible = false;
      this.scene.add(group);
      this.fleaPool.push(group);
    }
  }

  private buildScorpionPool() {
    const bodyGeo = new THREE.BoxGeometry(0.74, 0.28, 0.56);
    const bodyMat = new THREE.MeshPhysicalMaterial({
      color: 0xf59e0b,
      emissive: 0x78350f,
      emissiveIntensity: 0.72,
      clearcoat: 0.85,
      flatShading: true,
    });
    const wireMat = createThickLineMaterial(0xfef08a, 2.0, 0.96);
    const bodyEdges = createThickEdgesGeometry(bodyGeo, 12);
    const tailGeo = new LineSegmentsGeometry();
    tailGeo.setPositions([
      -0.22, 0.2, 0, -0.48, 0.65, 0,
      -0.48, 0.65, 0, 0.05, 0.85, 0,
      0.05, 0.85, 0, 0.28, 0.62, 0,
    ]);

    for (let i = 0; i < MAX_SCORPIONS; i += 1) {
      const group = new THREE.Group();
      const body = new THREE.Mesh(bodyGeo, bodyMat);
      body.position.y = 0.26;
      body.castShadow = true;
      const wire = new LineSegments2(bodyEdges, wireMat);
      wire.position.y = 0.26;
      const tail = new THREE.Group();
      tail.add(new LineSegments2(tailGeo, wireMat));
      group.add(body, wire, tail);
      group.visible = false;
      this.scene.add(group);
      this.scorpionPool.push({ group, tail });
    }
  }

  private buildPowerupPool() {
    const coreGeo = new THREE.OctahedronGeometry(0.38, 0);
    const coreEdges = createThickEdgesGeometry(coreGeo, 10);
    const coreWireMat = createThickLineMaterial(0xffffff, 1.8, 0.94);

    const ringGeo = new THREE.TorusGeometry(0.56, 0.03, 6, 12);
    ringGeo.rotateX(Math.PI / 2);
    const ringEdges = createThickEdgesGeometry(ringGeo, 12);
    ringGeo.dispose();

    for (let i = 0; i < MAX_POWERUPS; i += 1) {
      const group = new THREE.Group();
      const coreMat = new THREE.MeshPhysicalMaterial({
        color: 0x22e58a,
        emissive: 0x10b981,
        emissiveMap: this.surfaceTextures.bioVeinEmissiveMap,
        emissiveIntensity: 0.72,
        roughness: 0.26,
        metalness: 0.54,
        clearcoat: 0.78,
        flatShading: true,
      });
      const ringMat = createThickLineMaterial(0x22e58a, 1.55, 0.78, false, 1.18);
      const coreMesh = new THREE.Mesh(coreGeo, coreMat);
      coreMesh.position.y = 0.55;
      coreMesh.castShadow = true;
      const coreWire = new LineSegments2(coreEdges, coreWireMat);
      coreWire.position.y = 0.55;
      const ringWire = new LineSegments2(ringEdges, ringMat);
      ringWire.position.y = 0.55;

      group.add(coreMesh, coreWire, ringWire);
      group.visible = false;
      this.scene.add(group);
      this.powerupPool.push({ group, coreMesh, coreMat, ringWire, ringMat });
    }
  }

  private buildLightningPool() {
    for (let i = 0; i < MAX_LIGHTNING; i += 1) {
      const handle = createDynamicThickLinePoolItem(
        MAX_LIGHTNING_POINTS - 1,
        0x67e8f9,
        2.15,
        0.9,
        1.48
      );
      handle.mesh.visible = false;
      this.scene.add(handle.mesh);
      this.lightningPool.push(handle);
    }
  }

  private buildBoss() {
    const coreGeo = new THREE.CylinderGeometry(1.15, 1.38, 0.72, 6);
    const coreMesh = new THREE.Mesh(coreGeo, this.bossCoreMat);
    coreMesh.position.y = 0.45;
    coreMesh.castShadow = true;
    const coreWire = new LineSegments2(
      createThickEdgesGeometry(coreGeo, 12),
      this.bossCoreWireMat
    );
    coreWire.position.y = 0.45;

    // Archetype 1: APEX_CARAPACE
    const apexCrystalGeo = new THREE.OctahedronGeometry(0.55, 0);
    const apexCrystal = new THREE.Mesh(
      apexCrystalGeo,
      new THREE.MeshBasicMaterial({ color: 0xfef08a })
    );
    apexCrystal.position.set(0, 0.94, 0);
    const apexMandibles = createThickSegmentsFromPoints(
      [-0.7, 0.35, 1.1, -1.1, 0.25, 1.95, 0.7, 0.35, 1.1, 1.1, 0.25, 1.95],
      0xfde047,
      2.6,
      0.96
    );
    this.apexCrownGroup.add(apexCrystal, apexMandibles);

    // Archetype 2: ABYSSAL_HYDRA
    const hornGeo = new THREE.ConeGeometry(0.28, 1.35, 5);
    hornGeo.rotateX(Math.PI / 2.6);
    const hornMat = new THREE.MeshPhysicalMaterial({
      color: 0xa78bfa,
      emissive: 0x4c1d95,
      emissiveIntensity: 0.7,
      clearcoat: 0.85,
      flatShading: true,
    });
    const hornL = new THREE.Mesh(hornGeo, hornMat);
    hornL.position.set(-0.78, 0.72, 0.65);
    hornL.rotation.z = 0.32;
    hornL.castShadow = true;
    const hornR = new THREE.Mesh(hornGeo, hornMat);
    hornR.position.set(0.78, 0.72, 0.65);
    hornR.rotation.z = -0.32;
    hornR.castShadow = true;
    const hornWireL = createThickEdges(hornGeo, 0x67e8f9, 2.0, 0.92, 12);
    hornWireL.position.copy(hornL.position);
    hornWireL.rotation.copy(hornL.rotation);
    const hornWireR = createThickEdges(hornGeo, 0x67e8f9, 2.0, 0.92, 12);
    hornWireR.position.copy(hornR.position);
    hornWireR.rotation.copy(hornR.rotation);
    this.hydraCrownGroup.add(hornL, hornR, hornWireL, hornWireR);
    this.hydraCrownGroup.visible = false;

    // Archetype 3: PRISM_LEVIATHAN
    const spireGeo = new THREE.OctahedronGeometry(0.72, 0);
    spireGeo.scale(0.85, 1.55, 0.85);
    const spireMesh = new THREE.Mesh(
      spireGeo,
      new THREE.MeshPhysicalMaterial({
        color: 0x38bdf8,
        emissive: 0x0369a1,
        emissiveIntensity: 0.85,
        clearcoat: 0.95,
        flatShading: true,
      })
    );
    spireMesh.position.set(0, 1.05, 0);
    spireMesh.castShadow = true;
    const spireWire = createThickEdges(spireGeo, 0xfef08a, 2.1, 0.96, 10);
    spireWire.position.copy(spireMesh.position);
    this.prismOrbitalRing.position.set(0, 0.65, 0);
    this.prismCrownGroup.add(spireMesh, spireWire, this.prismOrbitalRing);
    this.prismCrownGroup.visible = false;

    this.bossShieldRing.position.y = 0.45;
    this.bossTelegraphLine.visible = false;

    this.bossRoot.add(
      coreMesh,
      coreWire,
      this.apexCrownGroup,
      this.hydraCrownGroup,
      this.prismCrownGroup,
      this.bossShieldRing,
      this.bossTelegraphLine
    );
    this.bossRoot.visible = false;

    // Boss armor nodes (placed in world coordinates inside scene)
    const segGeo = new THREE.DodecahedronGeometry(0.58, 0);
    const segEdges = createThickEdgesGeometry(segGeo, 12);
    for (let i = 0; i < MAX_BOSS_SEGMENTS; i += 1) {
      const group = new THREE.Group();
      const mat = new THREE.MeshPhysicalMaterial({
        color: 0xf59e0b,
        emissive: 0x78350f,
        emissiveIntensity: 0.7,
        roughness: 0.24,
        metalness: 0.58,
        clearcoat: 0.86,
        flatShading: true,
      });
      const wireMat = createThickLineMaterial(0xfde68a, 2.0, 0.95);
      const mesh = new THREE.Mesh(segGeo, mat);
      mesh.position.y = 0.42;
      mesh.castShadow = true;
      const wire = new LineSegments2(segEdges, wireMat);
      wire.position.y = 0.42;
      group.add(mesh, wire);
      group.visible = false;
      this.scene.add(group);
      this.bossSegmentPool.push({ group, mat, wireMat });
    }

    this.scene.add(this.bossTetherHandle.mesh);
  }

  public render(engine: GameEngine, dt: number, isTitleFlyby = false) {
    if (this.contextLost) return;
    const clampedDt = Math.min(0.05, Math.max(0.001, dt));
    const palette = getWavePalette(engine.wave);

    // 1. Update Stage Palette, GLSL Floor Shader, Rim Shaders & Volumetric Shafts
    const highTier = this.activeTier === 'HIGH';
    const wireHdr = highTier ? 1.14 : 1.0;
    const overActive = engine.player.overdriveTimer > 0;
    const accentHex = overActive
      ? '#FDE047'
      : engine.boss
      ? '#FF4D6D'
      : '#22E58A';
    setHdrColor(
      this.borderWireMat.color,
      accentHex,
      overActive ? wireHdr * 1.12 : wireHdr
    );
    this.borderWireMat.opacity = overActive ? 0.86 : 0.7;
    setHdrColor(
      this.zoneLineMat.color,
      overActive ? '#FDE047' : '#22E58A',
      highTier ? 1.06 : 0.95
    );

    this.floorShaderMat.uniforms.uTime.value = engine.time;
    this.floorShaderMat.uniforms.uAccentColor.value.set(accentHex);
    this.floorShaderMat.uniforms.uOverdrive.value = overActive ? 1.0 : 0.0;

    const sonarUniforms = this.floorShaderMat.uniforms.uSonarRings
      .value as THREE.Vector4[];
    for (let i = 0; i < MAX_FLOOR_SONAR_UNIFORMS; i += 1) {
      const sr = engine.sonarRipples[i];
      if (sr) {
        const progress = 1 - sr.life / sr.maxLife;
        const fade = Math.max(0, sr.life / sr.maxLife);
        const worldR = (sr.maxRadius * (0.18 + 0.82 * progress)) / CELL;
        sonarUniforms[i].set(toWorldX(sr.x), toWorldZ(sr.y), worldR, fade);
      } else {
        sonarUniforms[i].set(0, 0, 1, 0);
      }
    }

    this.playerRimUniforms.uRimTime.value = engine.time;
    this.volatileRimUniforms.uRimTime.value = engine.time;
    this.podsRimUniforms.uRimTime.value = engine.time;
    this.bossRimUniforms.uRimTime.value = engine.time;
    for (let i = 0; i < this.volumetricMats.length; i += 1) {
      this.volumetricMats[i].uniforms.uTime.value = engine.time;
    }

    const comboPulse = Math.min(0.35, (engine.player.comboMultiplier - 1) * 0.06);
    this.scratchColor.set(
      overActive
        ? '#FDE047'
        : engine.boss
        ? '#FF4D6D'
        : palette.mushroomMid
    );
    this.scratchColorB.copy(this.scratchColor).multiplyScalar(highTier ? 1.08 : 0.95);
    for (let i = 0; i < CORAL_PILLAR_COUNT; i += 1) {
      const cp = this.coralPositions[i];
      const breathe = engine.reducedMotion
        ? 1
        : 1 + Math.sin(engine.time * 2.2 + i * 0.7) * 0.08 + comboPulse;
      const heightScale = cp.baseScale * breathe;
      this.dummy.position.set(cp.x, -0.32 + heightScale * 0.95, cp.z);
      this.dummy.rotation.set(0, i * 0.5, 0);
      this.dummy.scale.set(cp.baseScale, heightScale, cp.baseScale);
      this.dummy.updateMatrix();
      this.coralPillarsMesh.setMatrixAt(i, this.dummy.matrix);
      this.coralWireMesh.setMatrixAt(i, this.dummy.matrix);
      this.coralPillarsMesh.setColorAt(i, this.scratchColor);
      this.coralWireMesh.setColorAt(i, this.scratchColorB);
    }
    this.coralPillarsMesh.instanceMatrix.needsUpdate = true;
    this.coralWireMesh.instanceMatrix.needsUpdate = true;
    if (this.coralPillarsMesh.instanceColor) {
      this.coralPillarsMesh.instanceColor.needsUpdate = true;
    }
    if (this.coralWireMesh.instanceColor) {
      this.coralWireMesh.instanceColor.needsUpdate = true;
    }

    // 2. Sync Camera Choreography: Interactive Title Flyby <-> Deep 3D Combat View
    const pWorldX = toWorldX(engine.player.x);
    const pWorldZ = toWorldZ(engine.player.y);

    if (engine.reducedMotion) {
      this.camLeanX = 0;
      this.camLeanZ = 0;
      this.camRoll = 0;
      this.camFovOffset = 0;
      this.flybyBlend = 0;
    } else {
      const targetFlyby = isTitleFlyby ? 1 : 0;
      this.flybyBlend = THREE.MathUtils.damp(
        this.flybyBlend,
        targetFlyby,
        isTitleFlyby ? 3.8 : 6.5,
        clampedDt
      );

      const playerVx = (engine.player.x - this.prevPlayerX) / clampedDt;
      const targetLeanX = THREE.MathUtils.clamp((pWorldX / 14) * 1.85, -1.85, 1.85);
      const targetLeanZ =
        THREE.MathUtils.clamp(((pWorldZ - 12.5) / 6) * 0.72, -0.75, 0.75) +
        (engine.player.dashTimer > 0 ? 0.95 : 0);
      const targetRoll = THREE.MathUtils.clamp(-playerVx * 0.000045, -0.022, 0.022);
      const targetFovBoost =
        (overActive ? 2.6 : 0) + (engine.player.dashTimer > 0 ? 1.8 : 0);

      this.camLeanX = THREE.MathUtils.damp(
        this.camLeanX,
        targetLeanX,
        7.5,
        clampedDt
      );
      this.camLeanZ = THREE.MathUtils.damp(
        this.camLeanZ,
        targetLeanZ,
        8.5,
        clampedDt
      );
      this.camRoll = THREE.MathUtils.damp(this.camRoll, targetRoll, 9.0, clampedDt);
      this.camFovOffset = THREE.MathUtils.damp(
        this.camFovOffset,
        targetFovBoost,
        9.0,
        clampedDt
      );
    }

    let shakeX = 0;
    let shakeZ = 0;
    if (engine.shakeTimer > 0 && !engine.reducedMotion && !isTitleFlyby) {
      const amp = engine.shakeIntensity * 0.055;
      shakeX = (Math.random() - 0.5) * amp;
      shakeZ = (Math.random() - 0.5) * amp;
    }

    this.combatCamPos.set(
      this.camLeanX + shakeX,
      BASE_CAM_Y * this.camFitScale,
      BASE_CAM_Z * this.camFitScale + this.camLeanZ + shakeZ
    );
    this.combatLookAt.set(
      this.camLeanX * 0.28 + shakeX * 0.4,
      0,
      LOOK_AT_Z + shakeZ * 0.4
    );

    const combatFov = BASE_FOV + this.camFovOffset;
    if (this.flybyBlend > 0.002) {
      const t = engine.time * 0.34;
      const fitBoost = Math.max(1, this.camFitScale * 0.92);
      this.flybyCamPos.set(
        Math.sin(t) * 10.5 + this.flybyPointerX * 2.8,
        (16.5 + Math.sin(t * 1.4) * 2.2) * fitBoost,
        (20.5 + Math.cos(t * 0.85) * 4.4 - this.flybyPointerY * 2.2) * fitBoost
      );
      this.flybyLookAt.set(
        Math.sin(t * 0.7) * 2.4 + this.flybyPointerX * 1.4,
        0.55,
        2.6 + Math.cos(t * 0.6) * 2.2
      );

      this.camera.position.lerpVectors(
        this.combatCamPos,
        this.flybyCamPos,
        this.flybyBlend
      );
      this.projVec.lerpVectors(
        this.combatLookAt,
        this.flybyLookAt,
        this.flybyBlend
      );
      const targetFov = THREE.MathUtils.lerp(
        combatFov,
        50,
        this.flybyBlend
      );
      if (Math.abs(this.camera.fov - targetFov) > 0.02) {
        this.camera.fov = targetFov;
        this.camera.updateProjectionMatrix();
      }
      this.camera.lookAt(this.projVec);
      const flybyRoll =
        Math.sin(t) * 0.045 * this.flybyBlend +
        this.camRoll * (1 - this.flybyBlend);
      this.camera.rotateZ(flybyRoll);
    } else {
      if (Math.abs(this.camera.fov - combatFov) > 0.02) {
        this.camera.fov = combatFov;
        this.camera.updateProjectionMatrix();
      }
      this.camera.position.copy(this.combatCamPos);
      this.camera.lookAt(this.combatLookAt);
      this.camera.rotateZ(this.camRoll);
    }
    this.camera.updateMatrixWorld(true);

    // 3. Ambient Reef Motes
    const moteCount = Math.min(MAX_MOTES, engine.ambientMotes.length);
    for (let i = 0; i < moteCount; i += 1) {
      const m = engine.ambientMotes[i];
      this.dummy.position.set(
        toWorldX(m.x),
        -0.14 + Math.sin(engine.time * 1.8 + i) * 0.1,
        toWorldZ(m.y)
      );
      this.dummy.rotation.set(engine.time + i, engine.time * 0.7, 0);
      this.dummy.scale.setScalar(m.r * 0.85);
      this.dummy.updateMatrix();
      this.motesMesh.setMatrixAt(i, this.dummy.matrix);
    }
    this.motesMesh.count = moteCount;
    this.motesMesh.instanceMatrix.needsUpdate = true;

    // 4. Sync Spore Nodes (Normal + Poisoned + Volatile Crystal Pods)
    this.syncMushrooms(engine, palette);

    // 5. Sync Player Interceptor, Shield, Thruster & Sentinel Drone
    this.syncPlayer(engine, clampedDt, pWorldX, pWorldZ);

    // 6. Sync Centipede Chains (Heads + Instanced Pods)
    this.syncCentipedes(engine, palette);

    // 7. Sync Special Enemies (Spiders, Fleas, Scorpions)
    this.syncSpecialEnemies(engine);

    // 8. Sync Power-up Cores
    this.syncPowerups(engine);

    // 9. Sync Boss Stage
    this.syncBoss(engine);

    // 10. Sync Bullets, Dash Ghosts, Cryo Fields, Sonar Ripples, Chain Lightning, Particles
    this.syncProjectilesAndFx(engine);

    // 10b. Pooled Dynamic Point Lights (HIGH GPU tier only)
    const allowLights = this.activeTier === 'HIGH' && !engine.reducedMotion;
    for (let i = 0; i < MAX_FLASH_LIGHTS; i += 1) {
      const light = this.flashLightPool[i];
      const fl = allowLights ? engine.flashLights[i] : undefined;
      if (fl) {
        const lifeRatio = Math.max(0, fl.life / fl.maxLife);
        light.position.set(toWorldX(fl.x), 1.4, toWorldZ(fl.y));
        light.color.set(fl.color);
        light.intensity = fl.intensity * lifeRatio;
      } else {
        light.intensity = 0;
      }
    }

    // 11. Render Frame (Subtle Realistic HDR Halation on High Tier vs Direct on Lite/Software)
    if (this.bloomComposer && this.activeTier === 'HIGH') {
      const baseStrength = isTitleFlyby ? 0.31 : 0.28;
      const comboBoost = Math.min(
        0.04,
        Math.max(0, engine.player.comboMultiplier - 2) * 0.015
      );
      const targetStrength =
        baseStrength +
        (overActive ? 0.11 : 0) +
        (engine.boss ? 0.04 : 0) +
        comboBoost;
      const targetRadius = (isTitleFlyby ? 0.44 : 0.41) + (overActive ? 0.07 : 0);

      if (engine.reducedMotion) {
        this.bloomComposer.bloomPass.strength = baseStrength;
        this.bloomComposer.bloomPass.radius = 0.41;
      } else {
        this.bloomComposer.bloomPass.strength = THREE.MathUtils.damp(
          this.bloomComposer.bloomPass.strength,
          targetStrength,
          7.5,
          clampedDt
        );
        this.bloomComposer.bloomPass.radius = THREE.MathUtils.damp(
          this.bloomComposer.bloomPass.radius,
          targetRadius,
          7.5,
          clampedDt
        );
      }
      this.bloomComposer.composer.render();
    } else {
      this.renderer.render(this.scene, this.camera);
    }

    // 12. Render 2D Screen-Projected Score Popups
    this.renderPopupsOverlay(engine);
  }

  private syncMushrooms(
    engine: GameEngine,
    palette: ReturnType<typeof getWavePalette>
  ) {
    let normalIdx = 0;
    let poisonIdx = 0;
    let volatileIdx = 0;

    this.scratchColorB.set(palette.mushroomMid);

    engine.mushrooms.forEach((m) => {
      const wx = toWorldX((m.col + 0.5) * CELL);
      const wz = toWorldZ((m.row + 0.5) * CELL);
      const hpRatio = m.hp / m.maxHp;
      const scaleXZ = 0.62 + hpRatio * 0.42;
      const scaleY = 0.55 + hpRatio * 0.65;

      if (m.volatile) {
        if (volatileIdx >= MAX_VOLATILE) return;
        const bob = Math.sin(engine.time * 4.5 + m.col * 0.8 + m.row) * 0.08;
        const pulse = 0.96 + Math.sin(engine.time * 7 + m.col) * 0.08;
        this.dummy.position.set(wx, 0.46 + bob, wz);
        this.dummy.rotation.set(0, engine.time * 1.6 + m.col * 0.5, 0);
        this.dummy.scale.setScalar(pulse * (0.85 + hpRatio * 0.22));
        this.dummy.updateMatrix();
        this.volatileCapsMesh.setMatrixAt(volatileIdx, this.dummy.matrix);
        this.volatileWireMesh.setMatrixAt(volatileIdx, this.dummy.matrix);

        const flicker = 0.5 + 0.5 * Math.sin(engine.time * 8 + m.row);
        this.scratchColor
          .copy(this.poisonAccentColor)
          .lerp(this.poisonColor, flicker * 0.55);
        if (m.hitFlash > 0.1) {
          this.scratchColor.lerp(this.whiteColor, Math.min(1, m.hitFlash));
        }
        this.volatileCapsMesh.setColorAt(volatileIdx, this.scratchColor);
        this.scratchColor
          .copy(this.overdriveColor)
          .multiplyScalar(this.activeTier === 'HIGH' ? 1.3 : 1.05);
        this.volatileWireMesh.setColorAt(volatileIdx, this.scratchColor);
        volatileIdx += 1;
      } else if (m.poisoned) {
        if (poisonIdx >= MAX_SPORES) return;
        this.dummy.position.set(wx, 0.32 * scaleY, wz);
        this.dummy.rotation.set(0, engine.time * 1.2 + m.col, 0);
        this.dummy.scale.set(scaleXZ, scaleY, scaleXZ);
        this.dummy.updateMatrix();
        this.poisonCapsMesh.setMatrixAt(poisonIdx, this.dummy.matrix);
        this.poisonCapWireMesh.setMatrixAt(poisonIdx, this.dummy.matrix);

        this.scratchColor.copy(this.poisonColor);
        if (m.hitFlash > 0.1) {
          this.scratchColor.lerp(this.whiteColor, Math.min(1, m.hitFlash));
        }
        this.poisonCapsMesh.setColorAt(poisonIdx, this.scratchColor);
        this.scratchColor
          .copy(this.poisonAccentColor)
          .multiplyScalar(this.activeTier === 'HIGH' ? 1.18 : 1.0);
        this.poisonCapWireMesh.setColorAt(poisonIdx, this.scratchColor);
        poisonIdx += 1;
      } else {
        if (normalIdx >= MAX_SPORES) return;
        this.dummy.position.set(wx, 0.14 * scaleY, wz);
        this.dummy.rotation.set(0, 0, 0);
        this.dummy.scale.set(scaleXZ * 0.9, scaleY, scaleXZ * 0.9);
        this.dummy.updateMatrix();
        this.normalStalksMesh.setMatrixAt(normalIdx, this.dummy.matrix);

        this.dummy.position.set(wx, 0.34 * scaleY, wz);
        this.dummy.rotation.set(0, (m.col + m.row) * 0.4, 0);
        this.dummy.scale.set(scaleXZ, scaleY, scaleXZ);
        this.dummy.updateMatrix();
        this.normalCapsMesh.setMatrixAt(normalIdx, this.dummy.matrix);
        this.normalCapWireMesh.setMatrixAt(normalIdx, this.dummy.matrix);

        this.scratchColor.copy(this.scratchColorB);
        if (m.hitFlash > 0.1) {
          this.scratchColor.lerp(this.whiteColor, Math.min(1, m.hitFlash));
        } else if (m.healFlash > 0.1) {
          this.scratchColor.lerp(this.healColor, Math.min(1, m.healFlash));
        }
        this.normalCapsMesh.setColorAt(normalIdx, this.scratchColor);
        if (m.healFlash > 0.1) {
          this.scratchColor.copy(this.healColor);
        }
        this.scratchColor.multiplyScalar(this.activeTier === 'HIGH' ? 1.12 : 0.98);
        this.normalCapWireMesh.setColorAt(normalIdx, this.scratchColor);
        normalIdx += 1;
      }
    });

    this.normalStalksMesh.count = normalIdx;
    this.normalCapsMesh.count = normalIdx;
    this.normalCapWireMesh.count = normalIdx;
    this.normalStalksMesh.instanceMatrix.needsUpdate = true;
    this.normalCapsMesh.instanceMatrix.needsUpdate = true;
    this.normalCapWireMesh.instanceMatrix.needsUpdate = true;
    if (this.normalCapsMesh.instanceColor) {
      this.normalCapsMesh.instanceColor.needsUpdate = true;
    }
    if (this.normalCapWireMesh.instanceColor) {
      this.normalCapWireMesh.instanceColor.needsUpdate = true;
    }

    this.poisonCapsMesh.count = poisonIdx;
    this.poisonCapWireMesh.count = poisonIdx;
    this.poisonCapsMesh.instanceMatrix.needsUpdate = true;
    this.poisonCapWireMesh.instanceMatrix.needsUpdate = true;
    if (this.poisonCapsMesh.instanceColor) {
      this.poisonCapsMesh.instanceColor.needsUpdate = true;
    }
    if (this.poisonCapWireMesh.instanceColor) {
      this.poisonCapWireMesh.instanceColor.needsUpdate = true;
    }

    this.volatileCapsMesh.count = volatileIdx;
    this.volatileWireMesh.count = volatileIdx;
    this.volatileCapsMesh.instanceMatrix.needsUpdate = true;
    this.volatileWireMesh.instanceMatrix.needsUpdate = true;
    if (this.volatileCapsMesh.instanceColor) {
      this.volatileCapsMesh.instanceColor.needsUpdate = true;
    }
    if (this.volatileWireMesh.instanceColor) {
      this.volatileWireMesh.instanceColor.needsUpdate = true;
    }
  }

  private syncPlayer(
    engine: GameEngine,
    dt: number,
    pWorldX: number,
    pWorldZ: number
  ) {
    const p = engine.player;
    const isDemo = engine.mode === 'DEMO';
    const hideBlink =
      !isDemo &&
      p.invulnerableTimer > 0 &&
      p.dashTimer <= 0 &&
      Math.floor(engine.time * 16) % 2 === 0;

    if (hideBlink) {
      this.playerRoot.visible = false;
      this.droneGroup.visible = false;
      this.prevPlayerX = engine.player.x;
      return;
    }

    this.playerRoot.visible = true;
    this.vanguardGroup.visible = p.chassis === 'VANGUARD';
    this.mantisGroup.visible = p.chassis === 'MANTIS';
    this.bastionGroup.visible = p.chassis === 'BASTION';

    if (isDemo) {
      const patrolX = engine.reducedMotion
        ? 0
        : Math.sin(engine.time * 0.75) * 4.2;
      const patrolZ = engine.reducedMotion
        ? 11.4
        : 11.4 + Math.cos(engine.time * 0.95) * 0.85;
      const patrolBank = engine.reducedMotion
        ? 0
        : -Math.cos(engine.time * 0.75) * 0.22;
      this.playerRoot.position.set(patrolX, 0.22, patrolZ);
      this.playerRoot.rotation.set(0.04, 0, patrolBank);
      this.prevPlayerX = engine.player.x;
    } else {
      const vx = (engine.player.x - this.prevPlayerX) / dt;
      this.prevPlayerX = engine.player.x;

      const targetBank = engine.reducedMotion
        ? 0
        : THREE.MathUtils.clamp(-vx * 0.0014, -0.45, 0.45);
      const targetPitch = engine.reducedMotion
        ? 0
        : p.recoil * 0.14 + (p.dashTimer > 0 ? -0.22 : 0);

      this.playerBank = THREE.MathUtils.damp(this.playerBank, targetBank, 14, dt);
      this.playerPitch = THREE.MathUtils.damp(
        this.playerPitch,
        targetPitch,
        16,
        dt
      );

      this.playerRoot.position.set(
        pWorldX,
        p.dashTimer > 0 ? 0.35 : 0.1,
        pWorldZ + p.recoil * 0.15
      );
      this.playerRoot.rotation.set(this.playerPitch, 0, this.playerBank);
    }

    // Overdrive / Dash / Chassis Hull Colors & Localized Player Headlamp
    const wireBoost = this.activeTier === 'HIGH' ? 1.14 : 1.0;
    if (p.overdriveTimer > 0) {
      this.playerHullMat.color.setHex(0xf59e0b);
      this.playerHullMat.emissive.setHex(0x92400e);
      setHdrColor(this.playerWireMat.color, 0xfef08a, wireBoost * 1.12);
      this.playerRimUniforms.uRimColor.value.setHex(0xfef08a);
      this.playerLight.color.setHex(0xfde68a);
    } else if (p.dashTimer > 0) {
      this.playerHullMat.color.setHex(0x38bdf8);
      this.playerHullMat.emissive.setHex(0x0369a1);
      setHdrColor(this.playerWireMat.color, 0xe0f2fe, wireBoost * 1.08);
      this.playerRimUniforms.uRimColor.value.setHex(0xe0f2fe);
      this.playerLight.color.setHex(0xbae6fd);
    } else if (p.chassis === 'MANTIS') {
      this.playerHullMat.color.setHex(0x0284c7);
      this.playerHullMat.emissive.setHex(0x0c4a6e);
      setHdrColor(this.playerWireMat.color, 0xbae6fd, wireBoost);
      this.playerRimUniforms.uRimColor.value.setHex(0x67e8f9);
      this.playerLight.color.setHex(0x7dd3fc);
    } else if (p.chassis === 'BASTION') {
      this.playerHullMat.color.setHex(0xd97706);
      this.playerHullMat.emissive.setHex(0x78350f);
      setHdrColor(this.playerWireMat.color, 0xfde68a, wireBoost);
      this.playerRimUniforms.uRimColor.value.setHex(0xfde047);
      this.playerLight.color.setHex(0xfcd34d);
    } else {
      this.playerHullMat.color.setHex(0x10b981);
      this.playerHullMat.emissive.setHex(0x064e3b);
      setHdrColor(this.playerWireMat.color, 0xa7f3d0, wireBoost);
      this.playerRimUniforms.uRimColor.value.setHex(0x22e58a);
      this.playerLight.color.setHex(0x99f6e4);
    }

    this.playerLight.position.set(
      this.playerRoot.position.x,
      1.35,
      this.playerRoot.position.z - 1.1
    );
    this.playerLight.intensity =
      this.activeTier === 'HIGH' ? (p.overdriveTimer > 0 ? 2.6 : 1.85) : 0;

    const flameScale =
      (p.speedBoostTimer > 0 ? 1.45 : 1.0) + Math.sin(engine.time * 40) * 0.22;
    this.thrusterMesh.scale.set(1, flameScale, 1);
    setHdrColor(
      this.thrusterMat.color,
      p.overdriveTimer > 0 ? 0xfde047 : 0xf59e0b,
      this.activeTier === 'HIGH' ? 1.48 : 1.1
    );

    this.rapidRailsGroup.visible = !isDemo && p.rapidFireTimer > 0;
    this.speedFinsGroup.visible = !isDemo && p.speedBoostTimer > 0;

    if (!isDemo && p.shieldTimer > 0) {
      this.shieldGroup.visible = true;
      const flicker =
        p.shieldTimer < 2 && Math.floor(engine.time * 12) % 2 === 0 ? 0.35 : 1;
      setHdrColor(this.shieldWireMat.color, 0x38bdf8, wireBoost);
      this.shieldWireMat.opacity = 0.72 * flicker;
      this.shieldShellMat.color.setHex(0x38bdf8);
      this.shieldShellMat.opacity = 0.1 * flicker;
      this.shieldGroup.rotation.y = engine.time * 1.4;
      this.shieldGroup.rotation.x = engine.time * 0.6;
    } else if (!isDemo && p.invulnerableTimer > 0) {
      this.shieldGroup.visible = true;
      setHdrColor(this.shieldWireMat.color, 0x22e58a, wireBoost);
      this.shieldWireMat.opacity = 0.48;
      this.shieldShellMat.color.setHex(0x22e58a);
      this.shieldShellMat.opacity = 0.06;
      this.shieldGroup.rotation.y = engine.time * 2.1;
    } else {
      this.shieldGroup.visible = false;
    }

    if (!isDemo && p.mods.AUTO_DRONE > 0) {
      this.droneGroup.visible = true;
      const droneX = p.x + Math.cos(p.droneAngle) * 24;
      const droneY = p.y + Math.sin(p.droneAngle) * 18;
      this.droneGroup.position.set(
        toWorldX(droneX),
        0.52 + Math.sin(engine.time * 6) * 0.08,
        toWorldZ(droneY)
      );
      this.droneGroup.rotation.y = engine.time * 3;
    } else {
      this.droneGroup.visible = false;
    }
  }

  private syncCentipedes(
    engine: GameEngine,
    palette: ReturnType<typeof getWavePalette>
  ) {
    let headIdx = 0;
    let podIdx = 0;
    const wireBoost = this.activeTier === 'HIGH' ? 1.12 : 1.0;
    this.scratchColorB.set(palette.bodyMid);

    for (const chain of engine.chains) {
      for (let s = 0; s < chain.segments.length; s += 1) {
        const seg = chain.segments[s];
        const pos = getSegmentWorldPos(seg, chain.progress);
        const wx = toWorldX(pos.x);
        const wz = toWorldZ(pos.y);

        if (seg.isHead) {
          if (headIdx >= MAX_HEADS) continue;
          const h = this.headPool[headIdx];
          const dx = seg.targetCol - seg.prevCol;
          const dz = seg.targetRow - seg.prevRow;
          const yaw = Math.atan2(-dz, dx);

          h.group.visible = true;
          h.group.position.set(wx, 0.04, wz);
          h.group.rotation.set(0, yaw, 0);
          h.legsGroup.rotation.y = Math.sin(engine.time * 20 + s * 0.9) * 0.18;

          const headOuter = seg.poisonedDive ? '#F59E0B' : palette.headOuter;
          const headCore = seg.poisonedDive ? '#FEF08A' : palette.headCore;
          h.hullMat.color.set(headOuter);
          setHdrColor(h.wireMat.color, headCore, wireBoost);
          h.rimUniforms.uRimColor.value.set(headCore);
          h.rimUniforms.uRimTime.value = engine.time;
          setHdrColor(h.mandibleMat.color, 0xfde047, wireBoost * 1.1);
          headIdx += 1;
        } else {
          if (podIdx >= MAX_PODS) continue;
          const bob = Math.sin(engine.time * 10 + s * 0.65) * 0.04;
          this.dummy.position.set(wx, 0.34 + bob, wz);
          this.dummy.rotation.set(0, engine.time * 1.5 + s * 0.3, 0);
          this.dummy.scale.setScalar(1.0);
          this.dummy.updateMatrix();
          this.podsMesh.setMatrixAt(podIdx, this.dummy.matrix);
          this.podsWireMesh.setMatrixAt(podIdx, this.dummy.matrix);

          this.scratchColor.copy(this.scratchColorB);
          if (seg.hitFlash > 0.15) {
            this.scratchColor.lerp(this.whiteColor, Math.min(1, seg.hitFlash));
          }
          this.podsMesh.setColorAt(podIdx, this.scratchColor);
          if (seg.hitFlash > 0.15) {
            this.scratchColor.copy(this.whiteColor);
          }
          this.scratchColor.multiplyScalar(this.activeTier === 'HIGH' ? 1.1 : 0.98);
          this.podsWireMesh.setColorAt(podIdx, this.scratchColor);
          podIdx += 1;
        }
      }
    }

    for (let i = headIdx; i < MAX_HEADS; i += 1) {
      this.headPool[i].group.visible = false;
    }

    this.podsMesh.count = podIdx;
    this.podsWireMesh.count = podIdx;
    this.podsMesh.instanceMatrix.needsUpdate = true;
    this.podsWireMesh.instanceMatrix.needsUpdate = true;
    if (this.podsMesh.instanceColor) {
      this.podsMesh.instanceColor.needsUpdate = true;
    }
    if (this.podsWireMesh.instanceColor) {
      this.podsWireMesh.instanceColor.needsUpdate = true;
    }
  }

  private syncSpecialEnemies(engine: GameEngine) {
    const spiderCount = Math.min(MAX_SPIDERS, engine.spiders.length);
    for (let i = 0; i < MAX_SPIDERS; i += 1) {
      const slot = this.spiderPool[i];
      if (i < spiderCount) {
        const sp = engine.spiders[i];
        slot.group.visible = true;
        slot.group.position.set(
          toWorldX(sp.x),
          0.08 + Math.abs(Math.sin(sp.phase * 0.5)) * 0.1,
          toWorldZ(sp.y)
        );
        slot.group.rotation.y = Math.sin(sp.phase * 0.35) * 0.18;
        const flex = Math.sin(sp.phase) * 0.25;
        slot.legLeft.rotation.z = flex;
        slot.legRight.rotation.z = -flex;
      } else {
        slot.group.visible = false;
      }
    }

    const fleaCount = Math.min(MAX_FLEAS, engine.fleas.length);
    for (let i = 0; i < MAX_FLEAS; i += 1) {
      const group = this.fleaPool[i];
      if (i < fleaCount) {
        const fl = engine.fleas[i];
        group.visible = true;
        group.position.set(toWorldX(fl.x), 0.16, toWorldZ(fl.y));
        group.rotation.z = Math.sin(engine.time * 18 + i) * 0.2;
      } else {
        group.visible = false;
      }
    }

    const scorpCount = Math.min(MAX_SCORPIONS, engine.scorpions.length);
    for (let i = 0; i < MAX_SCORPIONS; i += 1) {
      const slot = this.scorpionPool[i];
      if (i < scorpCount) {
        const sc = engine.scorpions[i];
        slot.group.visible = true;
        slot.group.position.set(toWorldX(sc.x), 0.08, toWorldZ(sc.y));
        slot.group.rotation.y = sc.vx >= 0 ? 0 : Math.PI;
        slot.tail.rotation.z = Math.sin(sc.phase) * 0.16;
      } else {
        slot.group.visible = false;
      }
    }
  }

  private syncPowerups(engine: GameEngine) {
    const count = Math.min(MAX_POWERUPS, engine.powerups.length);
    const ringBoost = this.activeTier === 'HIGH' ? 1.6 : 1.1;
    for (let i = 0; i < MAX_POWERUPS; i += 1) {
      const slot = this.powerupPool[i];
      if (i < count) {
        const pw = engine.powerups[i];
        const colorHex = POWERUP_META[pw.type].color;
        slot.group.visible = true;
        slot.group.position.set(
          toWorldX(pw.x),
          Math.sin(engine.time * 6 + i) * 0.12,
          toWorldZ(pw.y)
        );
        slot.coreMesh.rotation.y = engine.time * 2.6 + i;
        slot.coreMesh.rotation.x = engine.time * 1.4;
        slot.ringWire.rotation.z = Math.sin(engine.time * 3 + i) * 0.35;
        slot.ringWire.rotation.y = -engine.time * 2.2;

        slot.coreMat.color.set(colorHex);
        slot.coreMat.emissive.set(colorHex);
        setHdrColor(slot.ringMat.color, colorHex, ringBoost);
      } else {
        slot.group.visible = false;
      }
    }
  }

  private syncBoss(engine: GameEngine) {
    const boss = engine.boss;
    if (!boss) {
      this.bossRoot.visible = false;
      for (let i = 0; i < MAX_BOSS_SEGMENTS; i += 1) {
        this.bossSegmentPool[i].group.visible = false;
      }
      this.bossTetherHandle.updateSegments(0);
      return;
    }

    const bx = toWorldX(boss.x);
    const bz = toWorldZ(boss.y);
    const wireBoost = this.activeTier === 'HIGH' ? 1.55 : 1.1;
    this.bossRoot.visible = true;
    this.bossRoot.position.set(bx, 0.12, bz);

    this.apexCrownGroup.visible = boss.archetype === 'APEX_CARAPACE';
    this.hydraCrownGroup.visible = boss.archetype === 'ABYSSAL_HYDRA';
    this.prismCrownGroup.visible = boss.archetype === 'PRISM_LEVIATHAN';
    if (this.prismCrownGroup.visible) {
      this.prismCrownGroup.rotation.y = engine.time * 1.4;
      this.prismOrbitalRing.rotation.z = Math.sin(engine.time * 2.2) * 0.3;
    }

    const aliveCount = boss.segments.filter((s) => s.alive).length;
    const vulnerable = aliveCount === 0 || boss.phase === 'VENT_BARRAGE';

    if (boss.coreHitFlash > 0.1) {
      this.bossCoreMat.color.setHex(0xffffff);
      setHdrColor(this.bossCoreWireMat.color, 0xffffff, wireBoost);
      this.bossRimUniforms.uRimColor.value.setHex(0xffffff);
    } else if (vulnerable) {
      this.bossCoreMat.color.setHex(0xff4d6d);
      setHdrColor(this.bossCoreWireMat.color, 0xfef08a, wireBoost);
      this.bossRimUniforms.uRimColor.value.setHex(0xfef08a);
    } else if (boss.archetype === 'ABYSSAL_HYDRA') {
      this.bossCoreMat.color.setHex(0x6d28d9);
      setHdrColor(this.bossCoreWireMat.color, 0x67e8f9, wireBoost);
      this.bossRimUniforms.uRimColor.value.setHex(0x67e8f9);
    } else if (boss.archetype === 'PRISM_LEVIATHAN') {
      this.bossCoreMat.color.setHex(0x0369a1);
      setHdrColor(this.bossCoreWireMat.color, 0xfef08a, wireBoost);
      this.bossRimUniforms.uRimColor.value.setHex(0x38bdf8);
    } else {
      this.bossCoreMat.color.setHex(0x9f1239);
      setHdrColor(this.bossCoreWireMat.color, 0x38bdf8, wireBoost);
      this.bossRimUniforms.uRimColor.value.setHex(0x38bdf8);
    }

    this.bossShieldRing.visible = !vulnerable;
    this.bossShieldRing.rotation.y = engine.time * 1.8;
    this.bossTelegraphLine.visible = boss.phase === 'TELEGRAPH_SLAM';
    if (this.bossTelegraphLine.visible) {
      this.bossTelegraphMat.opacity =
        0.5 + Math.sin(engine.time * 24) * 0.35;
    }

    let tetherCount = 0;
    for (let i = 0; i < MAX_BOSS_SEGMENTS; i += 1) {
      const slot = this.bossSegmentPool[i];
      const seg = boss.segments[i];
      if (seg && seg.alive) {
        const sx = toWorldX(seg.x);
        const sz = toWorldZ(seg.y);
        slot.group.visible = true;
        slot.group.position.set(sx, 0.12, sz);
        slot.group.rotation.y = engine.time * 1.6 + i;

        if (seg.hitFlash > 0.15) {
          slot.mat.color.setHex(0xffffff);
          setHdrColor(slot.wireMat.color, 0xffffff, wireBoost);
        } else if (boss.archetype === 'ABYSSAL_HYDRA') {
          slot.mat.color.setHex(0x8b5cf6);
          setHdrColor(slot.wireMat.color, 0xc4b5fd, wireBoost);
        } else if (boss.archetype === 'PRISM_LEVIATHAN') {
          slot.mat.color.setHex(0x0ea5e9);
          setHdrColor(slot.wireMat.color, 0xbae6fd, wireBoost);
        } else {
          slot.mat.color.setHex(0xf59e0b);
          setHdrColor(slot.wireMat.color, 0xfde68a, wireBoost);
        }

        const base = tetherCount * 6;
        this.bossTetherHandle.buffer[base] = bx;
        this.bossTetherHandle.buffer[base + 1] = 0.48;
        this.bossTetherHandle.buffer[base + 2] = bz;
        this.bossTetherHandle.buffer[base + 3] = sx;
        this.bossTetherHandle.buffer[base + 4] = 0.48;
        this.bossTetherHandle.buffer[base + 5] = sz;
        tetherCount += 1;
      } else {
        slot.group.visible = false;
      }
    }

    this.bossTetherHandle.updateSegments(tetherCount);
  }

  private syncProjectilesAndFx(engine: GameEngine) {
    const fxBoost = this.activeTier === 'HIGH' ? 1.38 : 1.08;
    const pBulletCount = Math.min(MAX_PLAYER_BULLETS, engine.bullets.length);
    for (let i = 0; i < pBulletCount; i += 1) {
      const b = engine.bullets[i];
      const yaw = Math.atan2(-b.vx, -b.vy);
      this.dummy.position.set(toWorldX(b.x), 0.34, toWorldZ(b.y));
      this.dummy.rotation.set(0, yaw, 0);
      this.dummy.scale.setScalar(b.kind === 'RAPID' ? 1.15 : 0.95);
      this.dummy.updateMatrix();
      this.playerBulletsMesh.setMatrixAt(i, this.dummy.matrix);
      setHdrColor(
        this.scratchColor,
        engine.player.overdriveTimer > 0
          ? 0xfde047
          : b.kind === 'RAPID'
          ? 0x34d399
          : 0xfef08a,
        fxBoost
      );
      this.playerBulletsMesh.setColorAt(i, this.scratchColor);
    }
    this.playerBulletsMesh.count = pBulletCount;
    this.playerBulletsMesh.instanceMatrix.needsUpdate = true;
    if (this.playerBulletsMesh.instanceColor) {
      this.playerBulletsMesh.instanceColor.needsUpdate = true;
    }

    const bBulletCount = Math.min(
      MAX_BOSS_BULLETS,
      engine.bossProjectiles.length
    );
    for (let i = 0; i < bBulletCount; i += 1) {
      const bp = engine.bossProjectiles[i];
      this.dummy.position.set(toWorldX(bp.x), 0.36, toWorldZ(bp.y));
      this.dummy.rotation.set(engine.time * 5 + i, engine.time * 4, 0);
      this.dummy.scale.setScalar(bp.radius / 5);
      this.dummy.updateMatrix();
      this.bossBulletsMesh.setMatrixAt(i, this.dummy.matrix);
      setHdrColor(this.scratchColor, bp.color, fxBoost);
      this.bossBulletsMesh.setColorAt(i, this.scratchColor);
    }
    this.bossBulletsMesh.count = bBulletCount;
    this.bossBulletsMesh.instanceMatrix.needsUpdate = true;
    if (this.bossBulletsMesh.instanceColor) {
      this.bossBulletsMesh.instanceColor.needsUpdate = true;
    }

    const ghostCount = Math.min(MAX_DASH_GHOSTS, engine.dashGhosts.length);
    for (let i = 0; i < ghostCount; i += 1) {
      const g = engine.dashGhosts[i];
      const alpha = Math.max(0.1, g.life / g.maxLife);
      this.dummy.position.set(toWorldX(g.x), 0.24, toWorldZ(g.y));
      this.dummy.rotation.set(0, 0, 0);
      this.dummy.scale.setScalar(0.75 + alpha * 0.45);
      this.dummy.updateMatrix();
      this.dashGhostsMesh.setMatrixAt(i, this.dummy.matrix);
      this.scratchColor
        .copy(g.overdrive ? this.overdriveColor : this.cryoColor)
        .multiplyScalar(this.activeTier === 'HIGH' ? 1.18 : 1.0);
      this.dashGhostsMesh.setColorAt(i, this.scratchColor);
    }
    this.dashGhostsMesh.count = ghostCount;
    this.dashGhostsMesh.instanceMatrix.needsUpdate = true;
    if (this.dashGhostsMesh.instanceColor) {
      this.dashGhostsMesh.instanceColor.needsUpdate = true;
    }

    const cryoCount = Math.min(MAX_CRYO_NODES, engine.cryoNodes.length);
    for (let i = 0; i < cryoCount; i += 1) {
      const cn = engine.cryoNodes[i];
      const worldR = (cn.radius / CELL) * (0.7 + 0.3 * (cn.life / cn.maxLife));
      this.dummy.position.set(toWorldX(cn.x), -0.14, toWorldZ(cn.y));
      this.dummy.rotation.set(0, engine.time * 0.9 + i, 0);
      this.dummy.scale.setScalar(worldR);
      this.dummy.updateMatrix();
      this.cryoRingsMesh.setMatrixAt(i, this.dummy.matrix);
    }
    this.cryoRingsMesh.count = cryoCount;
    this.cryoRingsMesh.instanceMatrix.needsUpdate = true;

    const maxPtsBudget =
      this.activeTier === 'HIGH' ? MAX_PARTICLES : Math.floor(MAX_PARTICLES / 2);
    let ptIdx = 0;
    let ringIdx = 0;
    for (let i = 0; i < engine.particles.length; i += 1) {
      const pt = engine.particles[i];
      const lifePct = Math.max(0.05, pt.life / pt.maxLife);
      if (pt.shape === 'RING') {
        if (ringIdx >= MAX_RINGS) continue;
        const progress = 1 - pt.life / pt.maxLife;
        const worldR = (pt.size + progress * 22) / CELL;
        this.dummy.position.set(toWorldX(pt.x), 0.14, toWorldZ(pt.y));
        this.dummy.rotation.set(0, 0, 0);
        this.dummy.scale.setScalar(Math.max(0.15, worldR));
        this.dummy.updateMatrix();
        this.ringsMesh.setMatrixAt(ringIdx, this.dummy.matrix);
        this.scratchColor
          .set(pt.color)
          .multiplyScalar(lifePct * (this.activeTier === 'HIGH' ? 1.25 : 1.0));
        this.ringsMesh.setColorAt(ringIdx, this.scratchColor);
        ringIdx += 1;
      } else {
        if (ptIdx >= maxPtsBudget) continue;
        this.dummy.position.set(
          toWorldX(pt.x),
          0.25 + (1 - lifePct) * 0.55,
          toWorldZ(pt.y)
        );
        this.dummy.rotation.set(pt.life * 6, pt.life * 4, 0);
        this.dummy.scale.setScalar((pt.size / 3) * (0.4 + lifePct * 0.8));
        this.dummy.updateMatrix();
        this.particlesMesh.setMatrixAt(ptIdx, this.dummy.matrix);
        setHdrColor(
          this.scratchColor,
          pt.color,
          this.activeTier === 'HIGH' ? 1.26 : 1.04
        );
        this.particlesMesh.setColorAt(ptIdx, this.scratchColor);
        ptIdx += 1;
      }
    }
    this.particlesMesh.count = ptIdx;
    this.particlesMesh.instanceMatrix.needsUpdate = true;
    if (this.particlesMesh.instanceColor) {
      this.particlesMesh.instanceColor.needsUpdate = true;
    }

    this.ringsMesh.count = ringIdx;
    this.ringsMesh.instanceMatrix.needsUpdate = true;
    if (this.ringsMesh.instanceColor) {
      this.ringsMesh.instanceColor.needsUpdate = true;
    }

    const sonarCount = Math.min(MAX_SONAR, engine.sonarRipples.length);
    for (let i = 0; i < sonarCount; i += 1) {
      const sr = engine.sonarRipples[i];
      const progress = 1 - sr.life / sr.maxLife;
      const fade = Math.max(0.05, sr.life / sr.maxLife);
      const worldR = Math.max(
        0.25,
        (sr.maxRadius * (0.18 + 0.82 * progress)) / CELL
      );
      this.dummy.position.set(toWorldX(sr.x), -0.17, toWorldZ(sr.y));
      this.dummy.rotation.set(0, 0, 0);
      this.dummy.scale.setScalar(worldR);
      this.dummy.updateMatrix();
      this.sonarMesh.setMatrixAt(i, this.dummy.matrix);
      this.scratchColor
        .set(sr.color)
        .multiplyScalar(fade * (this.activeTier === 'HIGH' ? 1.2 : 1.0));
      this.sonarMesh.setColorAt(i, this.scratchColor);
    }
    this.sonarMesh.count = sonarCount;
    this.sonarMesh.instanceMatrix.needsUpdate = true;
    if (this.sonarMesh.instanceColor) {
      this.sonarMesh.instanceColor.needsUpdate = true;
    }

    // Thick LineSegments2 Chain Lightning Arcs
    const arcCount = Math.min(MAX_LIGHTNING, engine.lightningArcs.length);
    const arcBoost = this.activeTier === 'HIGH' ? 1.48 : 1.1;
    for (let i = 0; i < MAX_LIGHTNING; i += 1) {
      const slot = this.lightningPool[i];
      if (i < arcCount) {
        const arc = engine.lightningArcs[i];
        const ptLen = Math.min(MAX_LIGHTNING_POINTS, arc.points.length);
        if (ptLen >= 2) {
          slot.mesh.visible = true;
          const segCount = ptLen - 1;
          for (let k = 0; k < segCount; k += 1) {
            const [x0, y0] = arc.points[k];
            const [x1, y1] = arc.points[k + 1];
            const base = k * 6;
            slot.buffer[base] = toWorldX(x0);
            slot.buffer[base + 1] = 0.44;
            slot.buffer[base + 2] = toWorldZ(y0);
            slot.buffer[base + 3] = toWorldX(x1);
            slot.buffer[base + 4] = 0.44;
            slot.buffer[base + 5] = toWorldZ(y1);
          }
          slot.updateSegments(segCount);
          setHdrColor(slot.mat.color, arc.color, arcBoost);
          slot.mat.opacity = Math.max(0.15, arc.life / arc.maxLife);
        } else {
          slot.mesh.visible = false;
        }
      } else {
        slot.mesh.visible = false;
      }
    }
  }

  private renderPopupsOverlay(engine: GameEngine) {
    if (!this.popupCanvas) return;
    const ctx = this.popupCanvas.getContext('2d');
    if (!ctx) return;

    const dpr = this.popupCanvas.width / Math.max(1, this.width);
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, this.width, this.height);

    if (engine.popups.length === 0) return;

    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    const fontSize = Math.max(10, Math.round((this.width / 560) * 12));
    ctx.font = `700 ${fontSize}px ui-monospace, SFMono-Regular, monospace`;

    for (let i = 0; i < engine.popups.length; i += 1) {
      const pop = engine.popups[i];
      this.projVec.set(toWorldX(pop.x), 0.72, toWorldZ(pop.y));
      this.projVec.project(this.camera);

      const sx = ((this.projVec.x + 1) / 2) * this.width;
      const sy = ((-this.projVec.y + 1) / 2) * this.height;
      const alpha = Math.max(0, Math.min(1, pop.life / pop.maxLife));

      ctx.globalAlpha = alpha;
      ctx.fillStyle = '#05080F';
      ctx.fillText(pop.text, sx + 1, sy + 1);
      ctx.fillStyle = pop.color;
      ctx.fillText(pop.text, sx, sy);
    }
    ctx.globalAlpha = 1;
  }

  public dispose() {
    this.canvas.removeEventListener('webglcontextlost', this.handleContextLost);
    this.canvas.removeEventListener(
      'webglcontextrestored',
      this.handleContextRestored
    );

    if (this.bloomComposer) {
      this.bloomComposer.dispose();
      this.bloomComposer = null;
    }
    this.surfaceTextures.dispose();
    this.envTexture?.dispose();
    disposeThreeTree(this.scene);
    this.renderer.dispose();
  }
}
