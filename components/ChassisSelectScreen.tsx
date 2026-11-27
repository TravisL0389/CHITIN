'use client';

import { useEffect, useRef, useState } from 'react';
import {
  ArrowLeft,
  Crosshair,
  Gauge,
  Play,
  RotateCw,
  Zap,
} from 'lucide-react';
import * as THREE from 'three';
import { LineMaterial } from 'three/examples/jsm/lines/LineMaterial.js';
import { RoomEnvironment } from 'three/examples/jsm/environments/RoomEnvironment.js';
import { RectAreaLightUniformsLib } from 'three/examples/jsm/lights/RectAreaLightUniformsLib.js';
import { SHIP_CHASSIS, SHIP_CHASSIS_LIST } from '@/data/chassis';
import { createChassisCompositeModel } from '@/lib/chassis-geometry';
import {
  createChitinSurfaceTextures,
  createThickEdges,
  createVectorBloomComposer,
  createVolumetricShaftMaterial,
  disposeThreeTree,
  EnergyRimUniformHandle,
  setHdrColor,
  VectorBloomComposerHandle,
} from '@/lib/three-vector-kit';
import { synthAudio } from '@/lib/audio';
import { DifficultyMode, ShipChassisId } from '@/types/game';

interface ChassisSelectScreenProps {
  selectedChassis: ShipChassisId;
  difficulty: DifficultyMode;
  reducedMotion: boolean;
  statPointsAvailable?: number;
  statUpgrades?: { speed: number; fireRate: number; agility: number };
  onUpgradeStat?: (stat: 'speed' | 'fireRate' | 'agility') => void;
  onSelectChassis: (chassis: ShipChassisId) => void;
  onSelectDifficulty: (difficulty: DifficultyMode) => void;
  onLaunch: () => void;
  onBack: () => void;
}

const CHASSIS_ORDER: readonly ShipChassisId[] = [
  'VANGUARD',
  'MANTIS',
  'BASTION',
];

const TURNTABLE_RADIUS = 2.55;
const BASE_SLOTS: Record<ShipChassisId, number> = {
  VANGUARD: 0,
  MANTIS: (Math.PI * 2) / 3,
  BASTION: (Math.PI * 4) / 3,
};

function detectSoftwareGl(): boolean {
  if (typeof document === 'undefined') return false;
  try {
    const probe = document.createElement('canvas');
    const gl = probe.getContext('webgl2') || probe.getContext('webgl');
    if (!gl) return true;
    const ext = gl.getExtension('WEBGL_debug_renderer_info');
    const param = ext ? ext.UNMASKED_RENDERER_WEBGL : gl.RENDERER;
    const gpu = String(gl.getParameter(param) ?? '');
    gl.getExtension('WEBGL_lose_context')?.loseContext();
    return /SwiftShader|llvmpipe|softpipe|Software|Basic Render/i.test(gpu);
  } catch {
    return false;
  }
}



export default function ChassisSelectScreen({
  selectedChassis,
  difficulty,
  reducedMotion,
  statPointsAvailable = 0,
  statUpgrades = { speed: 0, fireRate: 0, agility: 0 },
  onUpgradeStat,
  onSelectChassis,
  onSelectDifficulty,
  onLaunch,
  onBack,
}: ChassisSelectScreenProps) {
  const viewportRef = useRef<HTMLDivElement | null>(null);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const selectedRef = useRef<ShipChassisId>(selectedChassis);
  const reducedMotionRef = useRef<boolean>(reducedMotion);
  const onSelectRef = useRef(onSelectChassis);

  const dragStateRef = useRef({
    active: false,
    startX: 0,
    startY: 0,
    moved: false,
    inspectYaw: 0.25,
    inspectPitch: 0,
  });

  const [contextLost, setContextLost] = useState(false);
  const [webglError, setWebglError] = useState(false);

  useEffect(() => {
    selectedRef.current = selectedChassis;
  }, [selectedChassis]);

  useEffect(() => {
    reducedMotionRef.current = reducedMotion;
  }, [reducedMotion]);

  useEffect(() => {
    onSelectRef.current = onSelectChassis;
  }, [onSelectChassis]);

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        onBack();
        return;
      }
      if (e.key === 'ArrowRight') {
        e.preventDefault();
        const idx = CHASSIS_ORDER.indexOf(selectedRef.current);
        const next = CHASSIS_ORDER[(idx + 1) % CHASSIS_ORDER.length];
        synthAudio.playModSelect();
        onSelectRef.current(next);
      } else if (e.key === 'ArrowLeft') {
        e.preventDefault();
        const idx = CHASSIS_ORDER.indexOf(selectedRef.current);
        const prev =
          CHASSIS_ORDER[
            (idx - 1 + CHASSIS_ORDER.length) % CHASSIS_ORDER.length
          ];
        synthAudio.playModSelect();
        onSelectRef.current(prev);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [onBack]);

  useEffect(() => {
    const mountEl = viewportRef.current;
    const canvas = canvasRef.current;
    if (!mountEl || !canvas) return;

    const isSoftwareGl = detectSoftwareGl();
    let renderer: THREE.WebGLRenderer;
    try {
      renderer = new THREE.WebGLRenderer({
        canvas,
        antialias: !isSoftwareGl,
        alpha: false,
        powerPreference: 'high-performance',
        stencil: false,
      });
    } catch {
      const raf = window.requestAnimationFrame(() => setWebglError(true));
      return () => window.cancelAnimationFrame(raf);
    }

    renderer.outputColorSpace = THREE.SRGBColorSpace;
    renderer.toneMapping = THREE.ACESFilmicToneMapping;
    renderer.toneMappingExposure = 1.08;
    renderer.setClearColor(0x05080f, 1);
    const initialDpr = isSoftwareGl ? 1 : Math.min(window.devicePixelRatio || 1, 2);
    renderer.setPixelRatio(initialDpr);
    if (!isSoftwareGl) {
      renderer.shadowMap.enabled = true;
      renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    }

    const surfaceTextures = createChitinSurfaceTextures(renderer, [4, 4]);

    const scene = new THREE.Scene();
    scene.background = new THREE.Color(0x05080f);
    scene.fog = new THREE.FogExp2(0x05080f, 0.042);

    const camera = new THREE.PerspectiveCamera(38, 16 / 10, 0.2, 60);
    camera.position.set(0, 3.1, 6.15);
    camera.lookAt(0, 0.3, 1.35);

    const pmrem = new THREE.PMREMGenerator(renderer);
    const roomEnv = new RoomEnvironment();
    const envTexture = pmrem.fromScene(roomEnv, 0.04).texture;
    scene.environment = envTexture;
    roomEnv.dispose();
    pmrem.dispose();

    // Natural Studio + Deep-Reef Lighting Rig with Real-Time Shadows & Overhead Softboxes
    const hemi = new THREE.HemisphereLight(0x7dd3fc, 0x0a1322, 0.92);
    scene.add(hemi);

    const keyLight = new THREE.DirectionalLight(0xfff2e2, 1.85);
    keyLight.position.set(4.5, 7.8, 5.5);
    if (!isSoftwareGl) {
      keyLight.castShadow = true;
      keyLight.shadow.mapSize.set(1024, 1024);
      keyLight.shadow.camera.near = 1;
      keyLight.shadow.camera.far = 22;
      keyLight.shadow.camera.left = -5.5;
      keyLight.shadow.camera.right = 5.5;
      keyLight.shadow.camera.top = 5.5;
      keyLight.shadow.camera.bottom = -5.5;
      keyLight.shadow.radius = 3;
      keyLight.shadow.bias = -0.0004;
      keyLight.shadow.normalBias = 0.02;

      RectAreaLightUniformsLib.init();
      const softboxLeft = new THREE.RectAreaLight(0xe0f2fe, 2.4, 5, 1.8);
      softboxLeft.position.set(-2.8, 4.4, 2.4);
      softboxLeft.lookAt(0, 0.2, 1.5);
      const softboxRight = new THREE.RectAreaLight(0xfef3c7, 1.8, 5, 1.8);
      softboxRight.position.set(3.0, 4.2, 2.2);
      softboxRight.lookAt(0, 0.2, 1.5);
      scene.add(softboxLeft, softboxRight);
    }
    scene.add(keyLight);

    const rimLight = new THREE.DirectionalLight(0x2dd4bf, 0.8);
    rimLight.position.set(-5.5, 3.5, -4.5);
    scene.add(rimLight);

    // Textured Hangar Deck Floor (receives real-time shadows)
    const floorGeo = new THREE.CircleGeometry(18, 48);
    floorGeo.rotateX(-Math.PI / 2);
    const floorMat = new THREE.MeshPhysicalMaterial({
      color: 0xffffff,
      map: surfaceTextures.seabedAlbedoMap,
      normalMap: surfaceTextures.seabedNormalMap,
      normalScale: new THREE.Vector2(0.65, 0.65),
      roughnessMap: surfaceTextures.seabedRoughnessMap,
      roughness: 0.84,
      metalness: 0.22,
      clearcoat: 0.34,
      clearcoatRoughness: 0.42,
    });
    const floor = new THREE.Mesh(floorGeo, floorMat);
    floor.position.y = -0.18;
    floor.receiveShadow = !isSoftwareGl;
    scene.add(floor);

    // Animated GLSL Radial Pulse Ring Overlay
    const pulseDiscGeo = new THREE.CircleGeometry(7.2, 48);
    pulseDiscGeo.rotateX(-Math.PI / 2);
    const pulseDiscMat = new THREE.ShaderMaterial({
      uniforms: {
        uTime: { value: 0 },
        uAccent: { value: new THREE.Color(SHIP_CHASSIS[selectedRef.current].accentColor) },
      },
      vertexShader: `
        varying vec3 vPos;
        void main() {
          vPos = position;
          gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
        }
      `,
      fragmentShader: `
        uniform float uTime;
        uniform vec3 uAccent;
        varying vec3 vPos;
        void main() {
          float r = length(vPos.xz);
          float wave = smoothstep(0.9, 1.0, sin(r * 3.0 - uTime * 1.4));
          float mask = smoothstep(7.0, 1.2, r) * smoothstep(0.6, 1.5, r);
          float alpha = wave * mask * 0.22;
          gl_FragColor = vec4(uAccent, alpha);
        }
      `,
      transparent: true,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
    });
    const pulseDisc = new THREE.Mesh(pulseDiscGeo, pulseDiscMat);
    pulseDisc.position.set(0, -0.168, 0.35);
    scene.add(pulseDisc);

    // Thick Line2 Outer Hexagonal Bay Ring
    const outerRingGeo = new THREE.RingGeometry(3.7, 3.76, 6);
    outerRingGeo.rotateX(-Math.PI / 2);
    const outerRingWire = createThickEdges(
      outerRingGeo,
      0x22e58a,
      1.65,
      0.4,
      10,
      false,
      isSoftwareGl ? 1.0 : 1.05
    );
    outerRingGeo.dispose();
    outerRingWire.position.y = -0.14;
    scene.add(outerRingWire);

    const gridHelper = new THREE.PolarGridHelper(
      8.5,
      12,
      6,
      48,
      0x22e58a,
      0x1e293b
    );
    gridHelper.position.y = -0.15;
    if (Array.isArray(gridHelper.material)) {
      gridHelper.material.forEach((m) => {
        m.transparent = true;
        m.opacity = 0.14;
      });
    } else {
      gridHelper.material.transparent = true;
      gridHelper.material.opacity = 0.14;
    }
    scene.add(gridHelper);

    // Volumetric Hangar Light Shafts framing the active bay
    const shaftMatA = createVolumetricShaftMaterial(0x67e8f9, 0.045);
    const shaftMatB = createVolumetricShaftMaterial(0x22e58a, 0.04);
    if (!isSoftwareGl) {
      const shaftGeo = new THREE.CylinderGeometry(0.45, 1.45, 6.2, 16, 1, true);
      const shaftL = new THREE.Mesh(shaftGeo, shaftMatA);
      shaftL.position.set(-1.55, 2.45, 2.1);
      shaftL.rotation.z = -0.18;
      const shaftR = new THREE.Mesh(shaftGeo, shaftMatB);
      shaftR.position.set(1.65, 2.45, 2.0);
      shaftR.rotation.z = 0.18;
      scene.add(shaftL, shaftR);
    }

    // Turntable Rig holding all 3 faceted 3D chassis models
    const turntable = new THREE.Group();
    scene.add(turntable);

    const pedestalGeo = new THREE.CylinderGeometry(1.02, 1.16, 0.1, 6);
    const pedestalMat = new THREE.MeshPhysicalMaterial({
      color: 0x161f30,
      bumpMap: surfaceTextures.alloyBumpMap,
      bumpScale: 0.025,
      roughnessMap: surfaceTextures.alloyRoughnessMap,
      roughness: 0.56,
      metalness: 0.72,
      clearcoat: 0.35,
      flatShading: true,
    });
    const contactShadowGeo = new THREE.CircleGeometry(0.95, 24);
    contactShadowGeo.rotateX(-Math.PI / 2);
    const contactShadowMat = new THREE.MeshBasicMaterial({
      color: 0x020408,
      transparent: true,
      opacity: 0.45,
      depthWrite: false,
    });

    const shipSlots: Record<
      ShipChassisId,
      {
        slotGroup: THREE.Group;
        shipSpinGroup: THREE.Group;
        thruster: THREE.Mesh;
        ringMat: LineMaterial;
        rimUniforms: EnergyRimUniformHandle;
        scaleCurrent: number;
      }
    > = {} as never;

    const raycastTargets: THREE.Object3D[] = [];

    for (const id of CHASSIS_ORDER) {
      const angle = BASE_SLOTS[id];
      const slotGroup = new THREE.Group();
      slotGroup.position.set(
        Math.sin(angle) * TURNTABLE_RADIUS,
        0,
        Math.cos(angle) * TURNTABLE_RADIUS
      );
      slotGroup.userData.chassisId = id;

      const pedestal = new THREE.Mesh(pedestalGeo, pedestalMat);
      pedestal.position.y = -0.11;
      pedestal.castShadow = !isSoftwareGl;
      pedestal.receiveShadow = !isSoftwareGl;
      pedestal.userData.chassisId = id;

      const pedestalWire = createThickEdges(
        pedestalGeo,
        Number(SHIP_CHASSIS[id].accentColor.replace('#', '0x')),
        1.75,
        0.72,
        12,
        false,
        isSoftwareGl ? 1.0 : 1.15
      );
      pedestalWire.position.copy(pedestal.position);

      const shadowPlane = new THREE.Mesh(contactShadowGeo, contactShadowMat);
      shadowPlane.position.y = -0.04;

      const model = createChassisCompositeModel(id, {
        lineWidth: 1.85,
        hdrMultiplier: isSoftwareGl ? 1.0 : 1.12,
        surfaceTextures,
      });
      const shipSpinGroup = new THREE.Group();
      shipSpinGroup.position.y = 0.28;
      shipSpinGroup.add(model.group);

      model.group.traverse((child) => {
        child.userData.chassisId = id;
      });
      raycastTargets.push(model.group, pedestal);

      slotGroup.add(pedestal, pedestalWire, shadowPlane, shipSpinGroup);
      turntable.add(slotGroup);

      shipSlots[id] = {
        slotGroup,
        shipSpinGroup,
        thruster: model.thruster,
        ringMat: pedestalWire.material,
        rimUniforms: model.rimUniforms,
        scaleCurrent: id === selectedRef.current ? 1.18 : 0.84,
      };
    }

    let bloomComposer: VectorBloomComposerHandle | null = null;
    if (!isSoftwareGl) {
      renderer.compile(scene, camera);
      try {
        const initW = Math.max(1, mountEl.clientWidth || 640);
        const initH = Math.max(1, mountEl.clientHeight || 400);
        bloomComposer = createVectorBloomComposer(
          renderer,
          scene,
          camera,
          initW,
          initH,
          initialDpr,
          {
            strength: 0.26,
            radius: 0.4,
            threshold: 0.78,
            bloomScale: 0.75,
            msaaSamples: 4,
          }
        );
      } catch {
        bloomComposer = null;
      }
    }

    let turntableYaw = -BASE_SLOTS[selectedRef.current];
    let currentInspectYaw = dragStateRef.current.inspectYaw;
    let currentInspectPitch = dragStateRef.current.inspectPitch;
    let disposed = false;
    let frameId = 0;
    let lastTime = performance.now();
    let elapsed = 0;

    const resize = () => {
      const w = mountEl.clientWidth;
      const h = mountEl.clientHeight;
      if (w <= 0 || h <= 0) return;
      const dpr = isSoftwareGl ? 1 : Math.min(window.devicePixelRatio || 1, 2);
      camera.aspect = w / h;
      // Fit slightly closer on portrait phones so front hero chassis fills frame cleanly
      const aspectBoost = w / h < 1.1 ? 1.18 : 1.0;
      camera.fov = 38 * aspectBoost;
      camera.updateProjectionMatrix();
      renderer.setPixelRatio(dpr);
      renderer.setSize(w, h, false);
      bloomComposer?.resize(w, h, dpr);
    };

    resize();
    const ro = new ResizeObserver(resize);
    ro.observe(mountEl);

    // Raycaster & NDC helpers (zero per-frame allocations)
    const raycaster = new THREE.Raycaster();
    const pointerNdc = new THREE.Vector2();

    const onPointerDown = (e: PointerEvent) => {
      dragStateRef.current.active = true;
      dragStateRef.current.startX = e.clientX;
      dragStateRef.current.startY = e.clientY;
      dragStateRef.current.moved = false;
      canvas.setPointerCapture(e.pointerId);
    };

    const onPointerMove = (e: PointerEvent) => {
      if (!dragStateRef.current.active) return;
      const dx = e.clientX - dragStateRef.current.startX;
      const dy = e.clientY - dragStateRef.current.startY;
      if (Math.hypot(dx, dy) > 5) {
        dragStateRef.current.moved = true;
      }
      dragStateRef.current.startX = e.clientX;
      dragStateRef.current.startY = e.clientY;
      dragStateRef.current.inspectYaw += dx * 0.012;
      dragStateRef.current.inspectPitch = THREE.MathUtils.clamp(
        dragStateRef.current.inspectPitch + dy * 0.006,
        -0.35,
        0.35
      );
    };

    const onPointerUp = (e: PointerEvent) => {
      const wasClick = !dragStateRef.current.moved;
      dragStateRef.current.active = false;
      if (canvas.hasPointerCapture(e.pointerId)) {
        canvas.releasePointerCapture(e.pointerId);
      }

      if (wasClick) {
        const rect = canvas.getBoundingClientRect();
        if (rect.width <= 0 || rect.height <= 0) return;
        pointerNdc.x = ((e.clientX - rect.left) / rect.width) * 2 - 1;
        pointerNdc.y = -((e.clientY - rect.top) / rect.height) * 2 + 1;
        raycaster.setFromCamera(pointerNdc, camera);
        const hits = raycaster.intersectObjects(raycastTargets, true);
        if (hits.length > 0) {
          const hitId = hits[0].object.userData.chassisId as
            | ShipChassisId
            | undefined;
          if (hitId && hitId !== selectedRef.current) {
            synthAudio.unlock();
            synthAudio.playModSelect();
            onSelectRef.current(hitId);
          }
        }
      }
    };

    canvas.addEventListener('pointerdown', onPointerDown);
    canvas.addEventListener('pointermove', onPointerMove);
    canvas.addEventListener('pointerup', onPointerUp);
    canvas.addEventListener('pointercancel', onPointerUp);

    const onContextLost = (e: Event) => {
      e.preventDefault();
      setContextLost(true);
    };
    const onContextRestored = () => {
      setContextLost(false);
      resize();
    };
    canvas.addEventListener('webglcontextlost', onContextLost);
    canvas.addEventListener('webglcontextrestored', onContextRestored);

    const afterDraw = (cb: () => void) => {
      const gl = renderer.getContext() as WebGL2RenderingContext;
      const sync =
        typeof gl.fenceSync === 'function'
          ? gl.fenceSync(gl.SYNC_GPU_COMMANDS_COMPLETE, 0)
          : null;
      gl.flush();
      const poll = () => {
        if (disposed) {
          if (sync) gl.deleteSync(sync);
          return;
        }
        const state = sync && gl.getSyncParameter(sync, gl.SYNC_STATUS);
        if (sync && state === gl.UNSIGNALED) {
          frameId = window.setTimeout(poll, 5);
        } else {
          if (sync) gl.deleteSync(sync);
          frameId = window.setTimeout(cb, 80);
        }
      };
      frameId = window.setTimeout(poll, 5);
    };

    const tick = () => {
      if (disposed) return;
      const now = performance.now();
      const dt = Math.min(0.05, Math.max(0.001, (now - lastTime) / 1000));
      lastTime = now;
      elapsed += dt;

      const activeId = selectedRef.current;
      const targetYaw = -BASE_SLOTS[activeId];

      // Shortest-path angular damping for turntable rotation
      let diff = targetYaw - turntableYaw;
      while (diff > Math.PI) diff -= Math.PI * 2;
      while (diff < -Math.PI) diff += Math.PI * 2;

      if (reducedMotionRef.current) {
        turntableYaw = targetYaw;
      } else {
        turntableYaw += diff * (1 - Math.exp(-8.5 * dt));
      }
      turntable.rotation.y = turntableYaw;

      if (!dragStateRef.current.active && !reducedMotionRef.current) {
        dragStateRef.current.inspectYaw += dt * 0.42;
      }
      currentInspectYaw = THREE.MathUtils.damp(
        currentInspectYaw,
        dragStateRef.current.inspectYaw,
        10,
        dt
      );
      currentInspectPitch = THREE.MathUtils.damp(
        currentInspectPitch,
        dragStateRef.current.inspectPitch,
        10,
        dt
      );

      pulseDiscMat.uniforms.uTime.value = elapsed;
      pulseDiscMat.uniforms.uAccent.value.set(SHIP_CHASSIS[activeId].accentColor);
      shaftMatA.uniforms.uTime.value = elapsed;
      shaftMatB.uniforms.uTime.value = elapsed;
      setHdrColor(
        outerRingWire.material.color,
        SHIP_CHASSIS[activeId].accentColor,
        isSoftwareGl ? 1.0 : 1.05
      );

      for (const id of CHASSIS_ORDER) {
        const slot = shipSlots[id];
        const isSelected = id === activeId;
        const targetScale = isSelected ? 1.2 : 0.78;
        slot.scaleCurrent = reducedMotionRef.current
          ? targetScale
          : THREE.MathUtils.damp(slot.scaleCurrent, targetScale, 10, dt);

        slot.shipSpinGroup.scale.setScalar(slot.scaleCurrent);
        slot.ringMat.opacity = isSelected ? 0.72 : 0.28;
        setHdrColor(
          slot.ringMat.color,
          SHIP_CHASSIS[id].accentColor,
          isSoftwareGl ? 1.0 : isSelected ? 1.15 : 0.65
        );
        slot.rimUniforms.uRimTime.value = elapsed;

        const hoverY = reducedMotionRef.current
          ? 0.32
          : (isSelected ? 0.38 : 0.24) +
            Math.sin(elapsed * 2.6 + BASE_SLOTS[id]) * 0.05;
        slot.shipSpinGroup.position.y = hoverY;

        if (isSelected) {
          slot.shipSpinGroup.rotation.set(
            currentInspectPitch,
            -turntableYaw - BASE_SLOTS[id] + currentInspectYaw,
            0
          );
        } else {
          slot.shipSpinGroup.rotation.set(
            0,
            -turntableYaw - BASE_SLOTS[id] + 0.35,
            0
          );
        }

        const flame = reducedMotionRef.current
          ? 1
          : (isSelected ? 1.15 : 0.7) + Math.sin(elapsed * 32) * 0.16;
        slot.thruster.scale.set(1, flame, 1);
      }

      if (bloomComposer) {
        bloomComposer.composer.render();
      } else {
        renderer.render(scene, camera);
      }

      if (isSoftwareGl) {
        afterDraw(tick);
      } else {
        frameId = window.requestAnimationFrame(tick);
      }
    };

    tick();

    return () => {
      disposed = true;
      window.cancelAnimationFrame(frameId);
      window.clearTimeout(frameId);
      ro.disconnect();
      canvas.removeEventListener('pointerdown', onPointerDown);
      canvas.removeEventListener('pointermove', onPointerMove);
      canvas.removeEventListener('pointerup', onPointerUp);
      canvas.removeEventListener('pointercancel', onPointerUp);
      canvas.removeEventListener('webglcontextlost', onContextLost);
      canvas.removeEventListener('webglcontextrestored', onContextRestored);
      bloomComposer?.dispose();
      surfaceTextures.dispose();
      envTexture.dispose();
      disposeThreeTree(scene);
      renderer.dispose();
    };
  }, []);

  const activeDef = SHIP_CHASSIS[selectedChassis];
  // Normalized 0..100 visual meter percentages anchored to real gameplay multipliers
  const speedPct = Math.round(((activeDef.speedMult - 0.75) / 0.5) * 100);
  const fireRatePct = Math.round(((activeDef.fireRateMult - 0.7) / 0.65) * 100);
  const dashAgilityPct = Math.round(((2.5 - activeDef.dashCooldownSec) / 1.2) * 100);

  return (
    <section
      aria-label="Interceptor Chassis Selection"
      className="flex h-full min-h-0 w-full flex-1 flex-col gap-3 overflow-y-auto overscroll-contain touch-pan-y pb-3 lg:flex-row lg:items-stretch lg:gap-5 lg:overflow-hidden lg:pb-0"
    >
      {/* Interactive 3D Faceted Geometry Hangar Viewport */}
      <div
        ref={viewportRef}
        className="relative h-[235px] sm:h-[290px] w-full shrink-0 lg:h-auto lg:min-h-0 lg:flex-1 overflow-hidden rounded-lg border border-white/[0.1] bg-[#05080F] shadow-[0_24px_60px_rgba(0,0,0,0.65)]"
      >
        <canvas
          ref={canvasRef}
          aria-label="Interactive 3D faceted ship chassis hangar preview"
          className="block h-full w-full touch-none select-none cursor-grab active:cursor-grabbing"
        />

        {/* Minimal Top-Left Unboxed Telemetry Title (no pill clutter, no backdrop-blur) */}
        <div className="pointer-events-none absolute left-3.5 top-3 sm:left-5 sm:top-4">
          <div className="text-[11px] font-medium text-[#8B95A7]">
            Hangar Bay · 3D Faceted Vector Hulls
          </div>
          <h1 className="mt-0.5 font-display text-2xl sm:text-3xl font-bold tracking-tight text-[#F4F6FB]">
            {activeDef.name}
          </h1>
          <div
            className="mt-0.5 font-mono text-xs font-semibold"
            style={{ color: activeDef.accentColor }}
          >
            {activeDef.roleTag}
          </div>
        </div>

        {/* Bottom-Center Subtle Orbit Hint + Quick Reset */}
        <div className="pointer-events-none absolute bottom-2.5 left-3.5 right-3.5 flex items-center justify-between gap-2 sm:bottom-3 sm:gap-3">
          <span className="truncate font-mono text-[11px] text-[#8B95A7]">
            <span className="sm:hidden">Drag to orbit · Tap hull</span>
            <span className="hidden sm:inline">
              Drag to inspect 3D geometry · Click flank hulls to switch
            </span>
          </span>
          <button
            type="button"
            onClick={() => {
              dragStateRef.current.inspectYaw = 0.25;
              dragStateRef.current.inspectPitch = 0;
            }}
            aria-label="Reset camera angle"
            className="pointer-events-auto flex h-9 items-center gap-1.5 rounded-md border border-white/10 bg-[#0B0D12]/90 px-3 text-[11px] font-medium text-[#CBD5E1] hover:text-white transition-colors whitespace-nowrap shrink-0"
          >
            <RotateCw className="h-3 w-3" />
            <span>Reset View</span>
          </button>
        </div>

        {/* Context Loss or Fallback */}
        {(contextLost || webglError) && (
          <div className="absolute inset-0 z-10 flex flex-col items-center justify-center bg-[#0B0D12]/95 px-6 text-center">
            <p className="font-mono text-xs text-[#F5A623]">
              {webglError
                ? '3D preview unavailable on this device — select your chassis in the panel.'
                : 'Restoring 3D hangar preview...'}
            </p>
          </div>
        )}
      </div>

      {/* Selection & Telemetry Specification Panel */}
      <aside className="flex w-full shrink-0 flex-col justify-between rounded-lg border border-white/[0.08] bg-[#12161F] p-4 sm:p-5 lg:min-h-0 lg:w-[400px] lg:overflow-y-auto lg:overscroll-contain lg:touch-pan-y">
        <div className="space-y-3.5 sm:space-y-4">
          <div className="flex items-center justify-between gap-2">
            <div>
              <h2 className="font-display text-lg sm:text-xl font-bold tracking-tight text-[#F4F6FB]">
                Select Ship Chassis
              </h2>
              <p className="text-xs text-[#8B95A7]">
                Choose hull speed, cannon cadence, and ordnance profile.
              </p>
            </div>
            <button
              type="button"
              onClick={onBack}
              className="flex h-10 items-center gap-1.5 rounded-md border border-white/10 bg-[#181D29] px-3 text-xs font-medium text-[#CBD5E1] hover:text-white transition-colors whitespace-nowrap shrink-0"
            >
              <ArrowLeft className="h-3.5 w-3.5" />
              <span>Back</span>
            </button>
          </div>

          {/* Three Chassis Cards / Tabs */}
          <div
            role="radiogroup"
            aria-label="Ship chassis options"
            className="grid grid-cols-3 gap-2"
          >
            {SHIP_CHASSIS_LIST.map((ch) => {
              const selected = ch.id === selectedChassis;
              return (
                <button
                  key={ch.id}
                  type="button"
                  role="radio"
                  aria-checked={selected}
                  onClick={() => {
                    synthAudio.unlock();
                    synthAudio.playModSelect();
                    onSelectChassis(ch.id);
                  }}
                  className={`flex min-h-[68px] flex-col items-start rounded-md border p-2.5 text-left transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#22E58A] ${
                    selected
                      ? 'bg-[#181E2B] text-[#F4F6FB]'
                      : 'border-white/[0.08] bg-[#0B0D12] text-[#94A3B8] hover:border-white/20 hover:text-[#F4F6FB]'
                  }`}
                  style={
                    selected ? { borderColor: ch.accentColor } : undefined
                  }
                >
                  <span
                    className="font-display text-sm font-bold whitespace-nowrap"
                    style={selected ? { color: ch.accentColor } : undefined}
                  >
                    {ch.name}
                  </span>
                  <span className="mt-1 font-mono text-[11px] text-[#8B95A7] tabular-nums whitespace-nowrap">
                    {ch.speedMult.toFixed(2)}x Spd
                  </span>
                  <span className="font-mono text-[11px] text-[#8B95A7] tabular-nums whitespace-nowrap">
                    {ch.fireRateMult.toFixed(2)}x Rate
                  </span>
                </button>
              );
            })}
          </div>

          {/* Active Chassis Telemetry & Comparative Bars */}
          <div className="space-y-3 border-t border-white/[0.08] pt-3.5">
            <p className="text-xs sm:text-sm leading-relaxed text-[#CBD5E1]">
              {activeDef.summary}
            </p>

            {/* Movement Speed Meter */}
            <div>
              <div className="flex items-center justify-between text-xs">
                <span className="flex items-center gap-1.5 text-[#8B95A7]">
                  <Gauge className="h-3.5 w-3.5 text-[#22E58A]" />
                  <span>Movement Speed</span>
                </span>
                <span className="font-mono font-semibold text-[#F4F6FB] tabular-nums">
                  {activeDef.speedLabel}
                </span>
              </div>
              <div className="mt-1.5 h-2 w-full overflow-hidden rounded-full bg-[#0B0D12]">
                <div
                  className="h-full transition-[width] duration-200"
                  style={{
                    width: `${Math.max(18, Math.min(100, speedPct))}%`,
                    backgroundColor: activeDef.accentColor,
                  }}
                />
              </div>
            </div>

            {/* Fire Rate Meter */}
            <div>
              <div className="flex items-center justify-between text-xs">
                <span className="flex items-center gap-1.5 text-[#8B95A7]">
                  <Crosshair className="h-3.5 w-3.5 text-[#38BDF8]" />
                  <span>Cannon Fire Rate</span>
                </span>
                <span className="font-mono font-semibold text-[#F4F6FB] tabular-nums">
                  {activeDef.fireRateLabel}
                </span>
              </div>
              <div className="mt-1.5 h-2 w-full overflow-hidden rounded-full bg-[#0B0D12]">
                <div
                  className="h-full transition-[width] duration-200"
                  style={{
                    width: `${Math.max(18, Math.min(100, fireRatePct))}%`,
                    backgroundColor: '#38BDF8',
                  }}
                />
              </div>
            </div>

            {/* Kinetic Dash Cooldown Meter */}
            <div>
              <div className="flex items-center justify-between text-xs">
                <span className="flex items-center gap-1.5 text-[#8B95A7]">
                  <Zap className="h-3.5 w-3.5 text-[#F5A623]" />
                  <span>Kinetic Dash Recharge</span>
                </span>
                <span className="font-mono font-semibold text-[#F4F6FB] tabular-nums">
                  {activeDef.dashCooldownSec.toFixed(2)}s
                </span>
              </div>
              <div className="mt-1.5 h-2 w-full overflow-hidden rounded-full bg-[#0B0D12]">
                <div
                  className="h-full transition-[width] duration-200"
                  style={{
                    width: `${Math.max(20, Math.min(100, dashAgilityPct))}%`,
                    backgroundColor: '#F5A623',
                  }}
                />
              </div>
            </div>

            {/* Pilot Stat Points Upgrade Panel */}
            <div className="rounded-lg border border-[#22E58A]/30 bg-[#0B0D12]/60 p-3 space-y-2">
              <div className="flex items-center justify-between text-xs font-semibold">
                <span className="text-[#22E58A]">Stat Points Available</span>
                <span className="font-mono text-sm text-[#F4F6FB] tabular-nums">
                  {statPointsAvailable} SP
                </span>
              </div>
              <div className="grid grid-cols-3 gap-2 pt-0.5">
                <button
                  type="button"
                  onClick={() => onUpgradeStat?.('speed')}
                  disabled={statPointsAvailable <= 0}
                  className="flex flex-col items-center rounded border border-white/10 bg-[#12161F] p-1.5 text-[11px] font-medium text-[#CBD5E1] hover:text-white disabled:opacity-50 transition-colors"
                >
                  <span>+ Speed</span>
                  <span className="font-mono text-[#22E58A]">+{statUpgrades.speed}</span>
                </button>
                <button
                  type="button"
                  onClick={() => onUpgradeStat?.('fireRate')}
                  disabled={statPointsAvailable <= 0}
                  className="flex flex-col items-center rounded border border-white/10 bg-[#12161F] p-1.5 text-[11px] font-medium text-[#CBD5E1] hover:text-white disabled:opacity-50 transition-colors"
                >
                  <span>+ Fire Rate</span>
                  <span className="font-mono text-[#38BDF8]">+{statUpgrades.fireRate}</span>
                </button>
                <button
                  type="button"
                  onClick={() => onUpgradeStat?.('agility')}
                  disabled={statPointsAvailable <= 0}
                  className="flex flex-col items-center rounded border border-white/10 bg-[#12161F] p-1.5 text-[11px] font-medium text-[#CBD5E1] hover:text-white disabled:opacity-50 transition-colors"
                >
                  <span>+ Agility</span>
                  <span className="font-mono text-[#F5A623]">+{statUpgrades.agility}</span>
                </button>
              </div>
            </div>

            {/* Unboxed Ordnance Metadata Row */}
            <div className="flex flex-wrap items-center gap-x-2.5 gap-y-1 pt-0.5 font-mono text-[11px] text-[#94A3B8] tabular-nums">
              <span>Pierce {activeDef.basePierce}</span>
              <span aria-hidden="true">·</span>
              <span>
                {activeDef.spreadMode === 'TRIPLE'
                  ? '3-Bolt Scatter'
                  : activeDef.spreadMode === 'PIERCE'
                  ? 'Lance Bolt'
                  : 'Twin-Rail Pulse'}
              </span>
              {activeDef.magnetBonusRange > 0 && (
                <>
                  <span aria-hidden="true">·</span>
                  <span>+{activeDef.magnetBonusRange} Core Pull</span>
                </>
              )}
            </div>
          </div>
        </div>

        {/* Pace Control & Primary Launch Action */}
        <div className="mt-4 space-y-2.5 border-t border-white/[0.08] pt-3.5">
          <div className="grid grid-cols-2 gap-1 rounded-lg border border-white/[0.08] bg-[#0B0D12] p-1">
            <button
              type="button"
              onClick={() => onSelectDifficulty('STANDARD')}
              className={`min-h-[40px] rounded-md px-3 py-2 text-xs font-semibold transition-colors whitespace-nowrap ${
                difficulty === 'STANDARD'
                  ? 'bg-[#22E58A] text-[#0B0D12]'
                  : 'text-[#94A3B8] hover:text-[#F4F6FB]'
              }`}
            >
              Standard 1.0x
            </button>
            <button
              type="button"
              onClick={() => onSelectDifficulty('OVERCLOCK')}
              className={`min-h-[40px] rounded-md px-3 py-2 text-xs font-semibold transition-colors whitespace-nowrap ${
                difficulty === 'OVERCLOCK'
                  ? 'bg-[#F5A623] text-[#0B0D12]'
                  : 'text-[#94A3B8] hover:text-[#F4F6FB]'
              }`}
            >
              Overclock 1.25x
            </button>
          </div>

          <button
            type="button"
            onClick={onLaunch}
            className="flex h-11 w-full items-center justify-center gap-2 rounded-md px-6 text-sm font-semibold text-[#0B0D12] transition-all active:scale-[0.98] whitespace-nowrap focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#22E58A]"
            style={{ backgroundColor: activeDef.accentColor }}
          >
            <Play className="h-4 w-4 fill-current" />
            <span>Launch {activeDef.name}</span>
          </button>
        </div>
      </aside>
    </section>
  );
}
