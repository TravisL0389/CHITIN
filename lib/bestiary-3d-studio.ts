import * as THREE from 'three';
import { RoomEnvironment } from 'three/examples/jsm/environments/RoomEnvironment.js';
import {
  createThickEdges,
  createThreatSpecimenGroup,
  disposeThreeTree,
} from '@/lib/three-vector-kit';
import { BestiaryEntry } from '@/types/game';

const RENDER_SIZE = 128;

interface SpecimenSlot {
  id: BestiaryEntry['id'];
  group: THREE.Group;
  baseRotY: number;
}

class Bestiary3DStudioManager {
  private renderer: THREE.WebGLRenderer | null = null;
  private scene: THREE.Scene | null = null;
  private camera: THREE.PerspectiveCamera | null = null;
  private envTexture: THREE.Texture | null = null;
  private pedestalRing: THREE.Object3D | null = null;
  private slots = new Map<BestiaryEntry['id'], SpecimenSlot>();
  private subscribers = new Map<BestiaryEntry['id'], Set<HTMLCanvasElement>>();

  private isSoftwareGl = false;
  private reducedMotion = false;
  private rafId = 0;
  private elapsed = 0;
  private lastTick = 0;

  private ensureInitialized() {
    if (this.renderer) return true;
    if (typeof document === 'undefined') return false;

    const offscreen = document.createElement('canvas');
    offscreen.width = RENDER_SIZE;
    offscreen.height = RENDER_SIZE;

    let renderer: THREE.WebGLRenderer;
    try {
      renderer = new THREE.WebGLRenderer({
        canvas: offscreen,
        antialias: true,
        alpha: false,
        powerPreference: 'default',
        stencil: false,
        preserveDrawingBuffer: true,
      });
    } catch {
      return false;
    }

    try {
      const gl = renderer.getContext();
      const debugInfo = gl.getExtension('WEBGL_debug_renderer_info');
      const gpu = debugInfo
        ? String(gl.getParameter(debugInfo.UNMASKED_RENDERER_WEBGL) ?? '')
        : String(gl.getParameter(gl.RENDERER) ?? '');
      this.isSoftwareGl =
        /SwiftShader|llvmpipe|softpipe|Software|Basic Render/i.test(gpu);
    } catch {
      this.isSoftwareGl = false;
    }

    renderer.outputColorSpace = THREE.SRGBColorSpace;
    renderer.toneMapping = THREE.ACESFilmicToneMapping;
    renderer.toneMappingExposure = 1.22;
    renderer.setClearColor(0x090d16, 1);
    renderer.setPixelRatio(1);
    renderer.setSize(RENDER_SIZE, RENDER_SIZE, false);

    const scene = new THREE.Scene();
    scene.background = new THREE.Color(0x090d16);

    const camera = new THREE.PerspectiveCamera(36, 1, 0.1, 30);
    camera.position.set(0, 1.65, 3.05);
    camera.lookAt(0, 0.02, 0);

    const pmrem = new THREE.PMREMGenerator(renderer);
    const roomEnv = new RoomEnvironment();
    const envTex = pmrem.fromScene(roomEnv, 0.04).texture;
    scene.environment = envTex;
    roomEnv.dispose();
    pmrem.dispose();

    const hemi = new THREE.HemisphereLight(0x67e8f9, 0x050811, 0.85);
    scene.add(hemi);

    const key = new THREE.DirectionalLight(0xfff1e0, 1.75);
    key.position.set(3.2, 5.2, 4.0);
    scene.add(key);

    const rim = new THREE.DirectionalLight(0x22e58a, 1.15);
    rim.position.set(-4.0, 2.5, -3.5);
    scene.add(rim);

    const ringGeo = new THREE.RingGeometry(0.92, 0.96, 6);
    ringGeo.rotateX(-Math.PI / 2);
    const ringWire = createThickEdges(ringGeo, 0x38bdf8, 1.4, 0.35, 10);
    ringWire.position.y = -0.45;
    ringGeo.dispose();
    scene.add(ringWire);

    this.renderer = renderer;
    this.scene = scene;
    this.camera = camera;
    this.envTexture = envTex;
    this.pedestalRing = ringWire;
    return true;
  }

  private getOrBuildSlot(id: BestiaryEntry['id']): SpecimenSlot | null {
    if (!this.scene) return null;
    const existing = this.slots.get(id);
    if (existing) return existing;

    const group = createThreatSpecimenGroup(id);
    group.visible = false;
    this.scene.add(group);
    const slot: SpecimenSlot = {
      id,
      group,
      baseRotY: id === 'centipede' ? -0.45 : id === 'scorpion' ? 0.35 : 0.42,
    };
    this.slots.set(id, slot);
    return slot;
  }

  public subscribe(
    id: BestiaryEntry['id'],
    targetCanvas: HTMLCanvasElement,
    reducedMotion: boolean
  ): () => void {
    this.reducedMotion = reducedMotion;
    if (!this.ensureInitialized()) {
      return () => {};
    }

    let set = this.subscribers.get(id);
    if (!set) {
      set = new Set();
      this.subscribers.set(id, set);
    }
    set.add(targetCanvas);
    this.getOrBuildSlot(id);

    // Draw an immediate crisp frame
    this.renderSingleSlot(id, this.elapsed);

    if (!this.isSoftwareGl && !this.reducedMotion && !this.rafId) {
      this.lastTick = performance.now();
      this.rafId = window.requestAnimationFrame(this.tick);
    }

    return () => {
      const targetSet = this.subscribers.get(id);
      if (targetSet) {
        targetSet.delete(targetCanvas);
        if (targetSet.size === 0) {
          this.subscribers.delete(id);
        }
      }
      if (this.totalSubscribers() === 0) {
        this.teardown();
      }
    };
  }

  private totalSubscribers(): number {
    let count = 0;
    this.subscribers.forEach((s) => {
      count += s.size;
    });
    return count;
  }

  private renderSingleSlot(id: BestiaryEntry['id'], timeSec: number) {
    if (!this.renderer || !this.scene || !this.camera) return;
    const targets = this.subscribers.get(id);
    if (!targets || targets.size === 0) return;

    this.slots.forEach((slot) => {
      slot.group.visible = slot.id === id;
      if (slot.group.visible) {
        slot.group.rotation.y = slot.baseRotY + timeSec * 0.72;
        slot.group.position.y =
          (id === 'scorpion' ? -0.18 : 0.04) + Math.sin(timeSec * 2.2) * 0.04;
      }
    });
    if (this.pedestalRing) {
      this.pedestalRing.rotation.y = -timeSec * 0.35;
    }

    this.renderer.render(this.scene, this.camera);
    const srcCanvas = this.renderer.domElement;

    targets.forEach((dest) => {
      const ctx = dest.getContext('2d');
      if (!ctx) return;
      ctx.clearRect(0, 0, dest.width, dest.height);
      ctx.drawImage(srcCanvas, 0, 0, dest.width, dest.height);
    });
  }

  private tick = () => {
    if (this.totalSubscribers() === 0 || this.isSoftwareGl || this.reducedMotion) {
      this.rafId = 0;
      return;
    }
    const now = performance.now();
    const dt = Math.min(0.05, Math.max(0.001, (now - this.lastTick) / 1000));
    this.lastTick = now;
    this.elapsed += dt;

    this.subscribers.forEach((_targets, id) => {
      this.renderSingleSlot(id, this.elapsed);
    });

    this.rafId = window.requestAnimationFrame(this.tick);
  };

  private teardown() {
    if (this.rafId) {
      window.cancelAnimationFrame(this.rafId);
      this.rafId = 0;
    }
    if (this.scene) {
      disposeThreeTree(this.scene);
      this.scene = null;
    }
    this.slots.clear();
    this.pedestalRing = null;
    this.camera = null;
    if (this.envTexture) {
      this.envTexture.dispose();
      this.envTexture = null;
    }
    if (this.renderer) {
      this.renderer.dispose();
      this.renderer = null;
    }
  }
}

export const bestiary3DStudio = new Bestiary3DStudioManager();
