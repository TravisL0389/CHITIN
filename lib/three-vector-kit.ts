import * as THREE from 'three';
import { LineSegments2 } from 'three/examples/jsm/lines/LineSegments2.js';
import { LineSegmentsGeometry } from 'three/examples/jsm/lines/LineSegmentsGeometry.js';
import { LineMaterial } from 'three/examples/jsm/lines/LineMaterial.js';
import { EffectComposer } from 'three/examples/jsm/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/examples/jsm/postprocessing/RenderPass.js';
import { UnrealBloomPass } from 'three/examples/jsm/postprocessing/UnrealBloomPass.js';
import { OutputPass } from 'three/examples/jsm/postprocessing/OutputPass.js';
import { BestiaryEntry } from '@/types/game';

export function setHdrColor(
  target: THREE.Color,
  color: THREE.ColorRepresentation,
  hdrMultiplier = 1
): THREE.Color {
  target.set(color);
  if (hdrMultiplier !== 1) {
    target.multiplyScalar(hdrMultiplier);
  }
  return target;
}

export interface VectorBloomComposerHandle {
  composer: EffectComposer;
  bloomPass: UnrealBloomPass;
  outputPass: OutputPass;
  resize: (width: number, height: number, dpr: number) => void;
  dispose: () => void;
}

export function createVectorBloomComposer(
  renderer: THREE.WebGLRenderer,
  scene: THREE.Scene,
  camera: THREE.Camera,
  width: number,
  height: number,
  dpr: number,
  options?: {
    strength?: number;
    radius?: number;
    threshold?: number;
    bloomScale?: number;
    msaaSamples?: number;
  }
): VectorBloomComposerHandle {
  const safeW = Math.max(1, Math.round(width));
  const safeH = Math.max(1, Math.round(height));
  const bloomScale = options?.bloomScale ?? 0.75;
  const maxSamples = renderer.capabilities.maxSamples || 0;
  const samples = Math.min(options?.msaaSamples ?? 4, maxSamples);

  const renderTarget = new THREE.WebGLRenderTarget(
    Math.max(1, Math.round(safeW * dpr)),
    Math.max(1, Math.round(safeH * dpr)),
    {
      type: THREE.HalfFloatType,
      samples,
    }
  );
  renderTarget.texture.name = 'ChitinVectorBloom.rt';

  const composer = new EffectComposer(renderer, renderTarget);
  composer.setPixelRatio(dpr);
  composer.setSize(safeW, safeH);

  const renderPass = new RenderPass(scene, camera);
  composer.addPass(renderPass);

  const bloomPass = new UnrealBloomPass(
    new THREE.Vector2(
      Math.max(1, Math.round(safeW * bloomScale)),
      Math.max(1, Math.round(safeH * bloomScale))
    ),
    options?.strength ?? 0.3,
    options?.radius ?? 0.42,
    options?.threshold ?? 0.78
  );
  composer.addPass(bloomPass);

  const outputPass = new OutputPass();
  composer.addPass(outputPass);

  return {
    composer,
    bloomPass,
    outputPass,
    resize(nextW: number, nextH: number, nextDpr: number) {
      if (nextW <= 0 || nextH <= 0) return;
      composer.setPixelRatio(nextDpr);
      composer.setSize(nextW, nextH);
      bloomPass.resolution.set(
        Math.max(1, Math.round(nextW * bloomScale)),
        Math.max(1, Math.round(nextH * bloomScale))
      );
    },
    dispose() {
      bloomPass.dispose();
      outputPass.dispose();
      composer.dispose();
      renderTarget.dispose();
    },
  };
}

export interface ChitinSurfaceTextureSet {
  seabedAlbedoMap: THREE.CanvasTexture;
  seabedNormalMap: THREE.DataTexture;
  seabedRoughnessMap: THREE.DataTexture;
  alloyBumpMap: THREE.CanvasTexture;
  alloyRoughnessMap: THREE.CanvasTexture;
  bioVeinEmissiveMap: THREE.CanvasTexture;
  dispose: () => void;
}

function hash2d(x: number, y: number): number {
  const s = Math.sin(x * 127.1 + y * 311.7) * 43758.5453123;
  return s - Math.floor(s);
}

function tileNoise(u: number, v: number, freq: number): number {
  const x = u * freq;
  const y = v * freq;
  const ix = Math.floor(x);
  const iy = Math.floor(y);
  const fx = x - ix;
  const fy = y - iy;
  const ux = fx * fx * (3 - 2 * fx);
  const uy = fy * fy * (3 - 2 * fy);
  const wrap = (n: number) => ((n % freq) + freq) % freq;

  const a = hash2d(wrap(ix), wrap(iy));
  const b = hash2d(wrap(ix + 1), wrap(iy));
  const c = hash2d(wrap(ix), wrap(iy + 1));
  const d = hash2d(wrap(ix + 1), wrap(iy + 1));
  return a + (b - a) * ux + (c - a) * uy + (a - b - c + d) * ux * uy;
}

export function createChitinSurfaceTextures(
  renderer: THREE.WebGLRenderer,
  floorRepeat: [number, number] = [7, 8]
): ChitinSurfaceTextureSet {
  const maxAniso = Math.min(8, renderer.capabilities.getMaxAnisotropy() || 1);
  const size = 256;

  // 1. Tileable Basalt Seabed Heightfield -> Albedo, Normal & Roughness Maps
  const heightField = new Float32Array(size * size);
  const albedoCanvas = document.createElement('canvas');
  albedoCanvas.width = size;
  albedoCanvas.height = size;
  const albedoCtx = albedoCanvas.getContext('2d');
  const albedoImg = albedoCtx
    ? albedoCtx.createImageData(size, size)
    : null;
  const roughData = new Uint8Array(size * size * 4);

  for (let y = 0; y < size; y += 1) {
    const v = y / size;
    for (let x = 0; x < size; x += 1) {
      const u = x / size;
      const idx = y * size + x;
      const n1 = tileNoise(u, v, 6);
      const n2 = tileNoise(u, v, 14);
      const n3 = tileNoise(u, v, 32);
      const ridge = 1 - Math.abs(n1 * 2 - 1);
      const h = n1 * 0.45 + n2 * 0.32 + n3 * 0.13 + ridge * 0.1;
      heightField[idx] = h;

      // Subtle architectural basalt seam grid every 128px
      const seamX = Math.min(x % 128, 128 - (x % 128));
      const seamY = Math.min(y % 128, 128 - (y % 128));
      const seamGroove = seamX < 2 || seamY < 2 ? 0.72 : 1.0;

      if (albedoImg) {
        const p = idx * 4;
        const lum = (0.38 + h * 0.48) * seamGroove;
        albedoImg.data[p] = Math.round(14 + lum * 22);
        albedoImg.data[p + 1] = Math.round(22 + lum * 34);
        albedoImg.data[p + 2] = Math.round(36 + lum * 48);
        albedoImg.data[p + 3] = 255;
      }

      // Wet sediment hollows (smoother ~0.38) vs mineral ridges (rougher ~0.86)
      const rVal = Math.round(
        THREE.MathUtils.clamp((0.88 - h * 0.44) * seamGroove, 0.32, 0.92) * 255
      );
      const p4 = idx * 4;
      roughData[p4] = rVal;
      roughData[p4 + 1] = rVal;
      roughData[p4 + 2] = rVal;
      roughData[p4 + 3] = 255;
    }
  }
  if (albedoCtx && albedoImg) {
    albedoCtx.putImageData(albedoImg, 0, 0);
  }

  const normalData = new Uint8Array(size * size * 4);
  const strength = 2.6;
  for (let y = 0; y < size; y += 1) {
    const ym = (y - 1 + size) % size;
    const yp = (y + 1) % size;
    for (let x = 0; x < size; x += 1) {
      const xm = (x - 1 + size) % size;
      const xp = (x + 1) % size;
      const dx = (heightField[y * size + xp] - heightField[y * size + xm]) * strength;
      const dy = (heightField[yp * size + x] - heightField[ym * size + x]) * strength;
      const invLen = 1 / Math.sqrt(dx * dx + dy * dy + 1);
      const p = (y * size + x) * 4;
      normalData[p] = Math.round((-dx * invLen * 0.5 + 0.5) * 255);
      normalData[p + 1] = Math.round((-dy * invLen * 0.5 + 0.5) * 255);
      normalData[p + 2] = Math.round((invLen * 0.5 + 0.5) * 255);
      normalData[p + 3] = 255;
    }
  }

  const seabedAlbedoMap = new THREE.CanvasTexture(albedoCanvas);
  seabedAlbedoMap.colorSpace = THREE.SRGBColorSpace;
  seabedAlbedoMap.wrapS = THREE.RepeatWrapping;
  seabedAlbedoMap.wrapT = THREE.RepeatWrapping;
  seabedAlbedoMap.repeat.set(floorRepeat[0], floorRepeat[1]);
  seabedAlbedoMap.anisotropy = maxAniso;

  const seabedNormalMap = new THREE.DataTexture(normalData, size, size);
  seabedNormalMap.wrapS = THREE.RepeatWrapping;
  seabedNormalMap.wrapT = THREE.RepeatWrapping;
  seabedNormalMap.repeat.set(floorRepeat[0], floorRepeat[1]);
  seabedNormalMap.anisotropy = maxAniso;
  seabedNormalMap.needsUpdate = true;

  const seabedRoughnessMap = new THREE.DataTexture(roughData, size, size);
  seabedRoughnessMap.wrapS = THREE.RepeatWrapping;
  seabedRoughnessMap.wrapT = THREE.RepeatWrapping;
  seabedRoughnessMap.repeat.set(floorRepeat[0], floorRepeat[1]);
  seabedRoughnessMap.anisotropy = maxAniso;
  seabedRoughnessMap.needsUpdate = true;

  // 2. Brushed Alloy & Micro-Panel Seam Maps (for Ships, Boss Armor, Ruins)
  const alloyBumpCanvas = document.createElement('canvas');
  alloyBumpCanvas.width = size;
  alloyBumpCanvas.height = size;
  const alloyRoughCanvas = document.createElement('canvas');
  alloyRoughCanvas.width = size;
  alloyRoughCanvas.height = size;
  const bumpCtx = alloyBumpCanvas.getContext('2d');
  const roughCtx = alloyRoughCanvas.getContext('2d');
  if (bumpCtx && roughCtx) {
    bumpCtx.fillStyle = '#808080';
    bumpCtx.fillRect(0, 0, size, size);
    roughCtx.fillStyle = '#686868';
    roughCtx.fillRect(0, 0, size, size);

    // Fine directional brushed metal streaks
    for (let i = 0; i < 420; i += 1) {
      const y = (i * 19) % size;
      const x = (hash2d(i, 3) * size) | 0;
      const len = 18 + hash2d(i, 7) * 56;
      const shade = 112 + ((hash2d(i, 11) * 32) | 0);
      bumpCtx.fillStyle = `rgb(${shade},${shade},${shade})`;
      bumpCtx.fillRect(x, y, len, 1);

      const rShade = 84 + ((hash2d(i, 19) * 58) | 0);
      roughCtx.fillStyle = `rgb(${rShade},${rShade},${rShade})`;
      roughCtx.fillRect(x, y, len, 1);
    }

    // Panel seam lines & micro-rivet recesses
    bumpCtx.strokeStyle = 'rgba(40,40,40,0.65)';
    bumpCtx.lineWidth = 2;
    bumpCtx.strokeRect(4, 4, size - 8, size - 8);
    bumpCtx.beginPath();
    bumpCtx.moveTo(0, size / 2);
    bumpCtx.lineTo(size, size / 2);
    bumpCtx.moveTo(size / 2, 0);
    bumpCtx.lineTo(size / 2, size);
    bumpCtx.stroke();

    roughCtx.strokeStyle = 'rgba(195,195,195,0.7)';
    roughCtx.lineWidth = 2;
    roughCtx.strokeRect(4, 4, size - 8, size - 8);
  }

  const alloyBumpMap = new THREE.CanvasTexture(alloyBumpCanvas);
  alloyBumpMap.wrapS = THREE.RepeatWrapping;
  alloyBumpMap.wrapT = THREE.RepeatWrapping;
  alloyBumpMap.repeat.set(2, 2);
  alloyBumpMap.anisotropy = maxAniso;

  const alloyRoughnessMap = new THREE.CanvasTexture(alloyRoughCanvas);
  alloyRoughnessMap.wrapS = THREE.RepeatWrapping;
  alloyRoughnessMap.wrapT = THREE.RepeatWrapping;
  alloyRoughnessMap.repeat.set(2, 2);
  alloyRoughnessMap.anisotropy = maxAniso;

  // 3. Organic Bioluminescent Capillary Vein Emissive Map
  const veinCanvas = document.createElement('canvas');
  veinCanvas.width = size;
  veinCanvas.height = size;
  const veinCtx = veinCanvas.getContext('2d');
  if (veinCtx) {
    veinCtx.fillStyle = '#242424';
    veinCtx.fillRect(0, 0, size, size);

    // Mottled organic luminance cells
    for (let i = 0; i < 64; i += 1) {
      const cx = hash2d(i, 21) * size;
      const cy = hash2d(i, 43) * size;
      const r = 10 + hash2d(i, 61) * 24;
      const g = veinCtx.createRadialGradient(cx, cy, 1, cx, cy, r);
      g.addColorStop(0, 'rgba(215,215,215,0.42)');
      g.addColorStop(1, 'rgba(30,30,30,0)');
      veinCtx.fillStyle = g;
      veinCtx.beginPath();
      veinCtx.arc(cx, cy, r, 0, Math.PI * 2);
      veinCtx.fill();
    }

    // Crisp organic filament veins
    veinCtx.strokeStyle = 'rgba(245,245,245,0.72)';
    veinCtx.lineWidth = 1.6;
    for (let i = 0; i < 22; i += 1) {
      let vx = hash2d(i, 71) * size;
      let vy = hash2d(i, 89) * size;
      veinCtx.beginPath();
      veinCtx.moveTo(vx, vy);
      for (let s = 0; s < 5; s += 1) {
        vx += (hash2d(i * 7 + s, 13) - 0.5) * 48;
        vy += (hash2d(i * 7 + s, 37) - 0.5) * 48;
        veinCtx.lineTo(vx, vy);
      }
      veinCtx.stroke();
    }
  }

  const bioVeinEmissiveMap = new THREE.CanvasTexture(veinCanvas);
  bioVeinEmissiveMap.colorSpace = THREE.SRGBColorSpace;
  bioVeinEmissiveMap.wrapS = THREE.RepeatWrapping;
  bioVeinEmissiveMap.wrapT = THREE.RepeatWrapping;
  bioVeinEmissiveMap.anisotropy = maxAniso;

  return {
    seabedAlbedoMap,
    seabedNormalMap,
    seabedRoughnessMap,
    alloyBumpMap,
    alloyRoughnessMap,
    bioVeinEmissiveMap,
    dispose() {
      seabedAlbedoMap.dispose();
      seabedNormalMap.dispose();
      seabedRoughnessMap.dispose();
      alloyBumpMap.dispose();
      alloyRoughnessMap.dispose();
      bioVeinEmissiveMap.dispose();
    },
  };
}

export interface EnergyRimUniformHandle {
  uRimColor: { value: THREE.Color };
  uRimPower: { value: number };
  uRimStrength: { value: number };
  uRimTime: { value: number };
}

export function applyEnergyRimShader(
  material: THREE.MeshStandardMaterial | THREE.MeshPhysicalMaterial,
  rimColorHex: number,
  rimPower = 3.0,
  rimStrength = 0.52
): EnergyRimUniformHandle {
  const uniforms: EnergyRimUniformHandle = {
    uRimColor: { value: new THREE.Color(rimColorHex) },
    uRimPower: { value: rimPower },
    uRimStrength: { value: rimStrength },
    uRimTime: { value: 0 },
  };

  material.userData.energyRim = uniforms;
  material.customProgramCacheKey = () => 'chitin-textured-rim-v2';
  material.onBeforeCompile = (shader) => {
    shader.uniforms.uRimColor = uniforms.uRimColor;
    shader.uniforms.uRimPower = uniforms.uRimPower;
    shader.uniforms.uRimStrength = uniforms.uRimStrength;
    shader.uniforms.uRimTime = uniforms.uRimTime;

    shader.vertexShader =
      `varying vec3 vChitinLocalPos;\n` +
      shader.vertexShader.replace(
        '#include <begin_vertex>',
        `#include <begin_vertex>\nvChitinLocalPos = position;`
      );

    shader.fragmentShader =
      `
      uniform vec3 uRimColor;
      uniform float uRimPower;
      uniform float uRimStrength;
      uniform float uRimTime;
      varying vec3 vChitinLocalPos;
      ` +
      shader.fragmentShader.replace(
        '#include <emissivemap_fragment>',
        `
        #include <emissivemap_fragment>
        vec3 chitinViewDir = normalize(vViewPosition);
        float chitinNdotV = clamp(abs(dot(normalize(normal), chitinViewDir)), 0.0, 0.9999);
        float chitinRim = pow(max(1.0 - chitinNdotV, 0.0001), uRimPower);
        float chitinTexA = sin(vChitinLocalPos.x * 16.0 + vChitinLocalPos.z * 11.0);
        float chitinTexB = cos(vChitinLocalPos.y * 19.0 - vChitinLocalPos.x * 9.0);
        float chitinGrain = 0.62 + 0.38 * clamp((chitinTexA * chitinTexB) * 0.5 + 0.5, 0.0, 1.0);
        float chitinPulse = 0.90 + 0.10 * sin(uRimTime * 2.1 + vChitinLocalPos.z * 2.5);
        totalEmissiveRadiance += uRimColor * chitinRim * uRimStrength * chitinGrain * chitinPulse;
        `
      );
  };

  return uniforms;
}

export function createThickLineMaterial(
  colorHex: number,
  linewidth = 2.0,
  opacity = 0.95,
  dashed = false,
  hdrMultiplier = 1
): LineMaterial {
  const mat = new LineMaterial({
    color: colorHex,
    linewidth,
    transparent: opacity < 1 || dashed,
    opacity,
    dashed,
    dashScale: 2.2,
    dashSize: 0.45,
    gapSize: 0.25,
    worldUnits: false,
    depthWrite: opacity >= 0.99 && !dashed,
  });
  if (hdrMultiplier !== 1) {
    mat.color.multiplyScalar(hdrMultiplier);
  }
  return mat;
}

export function createThickEdgesGeometry(
  geometry: THREE.BufferGeometry,
  thresholdAngle = 12
): LineSegmentsGeometry {
  const edges = new THREE.EdgesGeometry(geometry, thresholdAngle);
  const segGeo = new LineSegmentsGeometry().fromEdgesGeometry(edges);
  edges.dispose();
  return segGeo;
}

export function createThickEdges(
  geometry: THREE.BufferGeometry,
  colorHex: number,
  linewidth = 2.0,
  opacity = 0.95,
  thresholdAngle = 12,
  dashed = false,
  hdrMultiplier = 1
): LineSegments2 {
  const segGeo = createThickEdgesGeometry(geometry, thresholdAngle);
  const mat = createThickLineMaterial(
    colorHex,
    linewidth,
    opacity,
    dashed,
    hdrMultiplier
  );
  const line = new LineSegments2(segGeo, mat);
  if (dashed) {
    line.computeLineDistances();
  }
  return line;
}

export function createThickSegmentsFromPoints(
  pointsFlat: number[] | Float32Array,
  colorHex: number,
  linewidth = 2.0,
  opacity = 0.95,
  dashed = false,
  hdrMultiplier = 1
): LineSegments2 {
  const segGeo = new LineSegmentsGeometry();
  segGeo.setPositions(pointsFlat);
  const mat = createThickLineMaterial(
    colorHex,
    linewidth,
    opacity,
    dashed,
    hdrMultiplier
  );
  const line = new LineSegments2(segGeo, mat);
  if (dashed) {
    line.computeLineDistances();
  }
  return line;
}

export interface DynamicThickLineHandle {
  mesh: LineSegments2;
  geo: LineSegmentsGeometry;
  mat: LineMaterial;
  buffer: Float32Array;
  updateSegments: (activeSegmentCount: number) => void;
}

export function createDynamicThickLinePoolItem(
  maxSegments: number,
  colorHex: number,
  linewidth = 2.2,
  opacity = 0.92,
  hdrMultiplier = 1
): DynamicThickLineHandle {
  const buffer = new Float32Array(maxSegments * 6);
  const geo = new LineSegmentsGeometry();
  geo.setPositions(buffer);
  geo.instanceCount = 0;

  const mat = createThickLineMaterial(
    colorHex,
    linewidth,
    opacity,
    false,
    hdrMultiplier
  );
  const mesh = new LineSegments2(geo, mat);
  mesh.frustumCulled = false;

  const updateSegments = (activeSegmentCount: number) => {
    const clamped = Math.max(0, Math.min(maxSegments, activeSegmentCount));
    geo.instanceCount = clamped;
    const attr = geo.attributes.instanceStart as THREE.InterleavedBufferAttribute;
    if (attr && attr.data) {
      attr.data.needsUpdate = true;
    }
  };

  return { mesh, geo, mat, buffer, updateSegments };
}

export const MAX_FLOOR_SONAR_UNIFORMS = 6;

export function createAbyssFloorShaderMaterial(options?: {
  mode?: 'ARENA' | 'HANGAR';
  accentColor?: number;
}): THREE.ShaderMaterial {
  const modeVal = options?.mode === 'HANGAR' ? 1.0 : 0.0;
  const accent = new THREE.Color(options?.accentColor ?? 0x22e58a);

  const sonarArray: THREE.Vector4[] = [];
  for (let i = 0; i < MAX_FLOOR_SONAR_UNIFORMS; i += 1) {
    sonarArray.push(new THREE.Vector4(0, 0, 1, 0));
  }

  return new THREE.ShaderMaterial({
    uniforms: {
      uTime: { value: 0 },
      uAccentColor: { value: accent },
      uSecondaryColor: { value: new THREE.Color(0x38bdf8) },
      uMode: { value: modeVal },
      uOverdrive: { value: 0 },
      uSonarRings: { value: sonarArray },
    },
    vertexShader: `
      varying vec3 vWorldPos;
      varying vec2 vUv;

      void main() {
        vUv = uv;
        vec4 worldPosition = modelMatrix * vec4(position, 1.0);
        vWorldPos = worldPosition.xyz;
        gl_Position = projectionMatrix * viewMatrix * worldPosition;
      }
    `,
    fragmentShader: `
      uniform float uTime;
      uniform vec3 uAccentColor;
      uniform vec3 uSecondaryColor;
      uniform float uMode;
      uniform float uOverdrive;
      uniform vec4 uSonarRings[${MAX_FLOOR_SONAR_UNIFORMS}];

      varying vec3 vWorldPos;
      varying vec2 vUv;

      float hash21(vec2 p) {
        p = fract(p * vec2(123.34, 456.21));
        p += dot(p, p + 45.32);
        return fract(p.x * p.y);
      }

      float valueNoise(vec2 p) {
        vec2 i = floor(p);
        vec2 f = fract(p);
        vec2 u = f * f * (3.0 - 2.0 * f);
        float a = hash21(i);
        float b = hash21(i + vec2(1.0, 0.0));
        float c = hash21(i + vec2(0.0, 1.0));
        float d = hash21(i + vec2(1.0, 1.0));
        return mix(mix(a, b, u.x), mix(c, d, u.x), u.y);
      }

      void main() {
        vec2 p = vWorldPos.xz;
        float distFromCenter = length(p);

        // Deep abyssal dappled water caustics broken up by mineral sediment grain
        float n1 = valueNoise(p * 0.24 + vec2(uTime * 0.16, -uTime * 0.12));
        float n2 = valueNoise(p * 0.52 - vec2(uTime * 0.11, uTime * 0.19));
        float sedimentGrain = 0.58 + 0.42 * valueNoise(p * 3.4);
        float caustic = pow(max(clamp(n1 * 0.58 + n2 * 0.42, 0.0, 1.0), 0.0001), 2.7);

        vec3 sheenColor = mix(uSecondaryColor, uAccentColor, 0.35 + 0.4 * uOverdrive);

        // Subtle natural underwater refracted shimmer on stone
        vec3 col = sheenColor * caustic * sedimentGrain * 0.078;

        if (uMode < 0.5) {
          // ARENA: restrained tactical sub-grid + natural diffused defense zone illumination
          vec2 cellFract = abs(fract(p - 0.5) - 0.5) / max(fwidth(p), vec2(0.0005));
          float cellLine = 1.0 - min(min(cellFract.x, cellFract.y), 1.0);

          float insideArena = step(abs(p.x), 14.05) * step(abs(p.y), 16.05);
          float outerFalloff = smoothstep(26.0, 13.5, distFromCenter);

          col += uSecondaryColor * cellLine * sedimentGrain * 0.038 * insideArena;

          // Defense Zone textured deck wash (z from 9.0 to 16.0)
          float defenseZone = smoothstep(8.7, 9.25, p.y) * step(p.y, 16.05) * step(abs(p.x), 14.0);
          float pulseWave = 0.84 + 0.16 * sin(uTime * 2.0 - p.y * 0.6);
          col += uAccentColor * defenseZone * sedimentGrain * 0.045 * pulseWave;

          // Live sonar / spore blast ripples across textured seabed
          for (int i = 0; i < ${MAX_FLOOR_SONAR_UNIFORMS}; i++) {
            vec4 ring = uSonarRings[i];
            if (ring.w > 0.001) {
              float d = length(p - ring.xy);
              float delta = (d - ring.z) * 1.45;
              float band = exp(-(delta * delta));
              col += mix(uSecondaryColor, uAccentColor, uOverdrive) * band * sedimentGrain * ring.w * 0.52;
            }
          }

          col *= max(insideArena, outerFalloff * 0.35);
        } else {
          // HANGAR: soft diffused overhead bounce & textured radial falloff
          float radial = smoothstep(13.0, 1.2, distFromCenter);
          float ringWave = smoothstep(0.92, 1.0, sin(distFromCenter * 3.14159 - uTime * 0.9));
          col += sheenColor * ringWave * radial * sedimentGrain * 0.042;
          col += sheenColor * radial * sedimentGrain * 0.038;
          col *= smoothstep(17.5, 4.5, distFromCenter);
        }

        gl_FragColor = vec4(col, 1.0);
      }
    `,
    transparent: true,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
  });
}

export function createVolumetricShaftMaterial(
  colorHex = 0x38bdf8,
  opacity = 0.11
): THREE.ShaderMaterial {
  return new THREE.ShaderMaterial({
    uniforms: {
      uColor: { value: new THREE.Color(colorHex) },
      uOpacity: { value: opacity },
      uTime: { value: 0 },
    },
    vertexShader: `
      varying vec2 vUv;
      varying vec3 vNormalView;
      varying vec3 vViewPos;

      void main() {
        vUv = uv;
        vNormalView = normalize(normalMatrix * normal);
        vec4 mv = modelViewMatrix * vec4(position, 1.0);
        vViewPos = -mv.xyz;
        gl_Position = projectionMatrix * mv;
      }
    `,
    fragmentShader: `
      uniform vec3 uColor;
      uniform float uOpacity;
      uniform float uTime;

      varying vec2 vUv;
      varying vec3 vNormalView;
      varying vec3 vViewPos;

      void main() {
        vec3 viewDir = normalize(vViewPos);
        float edgeFade = pow(max(abs(dot(normalize(vNormalView), viewDir)), 0.0001), 1.65);
        float vertFade = smoothstep(0.0, 0.28, vUv.y) * smoothstep(1.0, 0.15, vUv.y);
        float shimmer = 0.85 + 0.15 * sin(uTime * 1.4 + vUv.x * 6.2831);
        float alpha = uOpacity * edgeFade * vertFade * shimmer;
        gl_FragColor = vec4(uColor, alpha);
      }
    `,
    transparent: true,
    depthWrite: false,
    side: THREE.DoubleSide,
    blending: THREE.AdditiveBlending,
  });
}

export function createThreatSpecimenGroup(
  entityId: BestiaryEntry['id']
): THREE.Group {
  const root = new THREE.Group();

  const makeHullMat = (
    color: number,
    emissive: number,
    rimColor: number,
    emissiveIntensity = 0.65
  ) => {
    const mat = new THREE.MeshPhysicalMaterial({
      color,
      emissive,
      emissiveIntensity,
      roughness: 0.24,
      metalness: 0.6,
      clearcoat: 0.88,
      clearcoatRoughness: 0.16,
      flatShading: true,
    });
    applyEnergyRimShader(mat, rimColor, 2.3, 0.78);
    return mat;
  };

  if (entityId === 'centipede') {
    // Articulated Head + Trailing Armored Pod
    const headShape = new THREE.Shape();
    headShape.moveTo(0.58, 0);
    headShape.lineTo(0.14, -0.48);
    headShape.lineTo(-0.46, -0.36);
    headShape.lineTo(-0.32, 0);
    headShape.lineTo(-0.46, 0.36);
    headShape.lineTo(0.14, 0.48);
    headShape.closePath();

    const headGeo = new THREE.ExtrudeGeometry(headShape, {
      depth: 0.34,
      bevelEnabled: true,
      bevelThickness: 0.08,
      bevelSize: 0.06,
      bevelSegments: 1,
    });
    headGeo.rotateX(-Math.PI / 2);
    headGeo.center();

    const headMesh = new THREE.Mesh(
      headGeo,
      makeHullMat(0xff4d6d, 0x4c0519, 0xff9eab, 0.75)
    );
    headMesh.position.set(0.42, 0.08, 0);
    const headWire = createThickEdges(headGeo, 0xff9eab, 2.2, 0.96, 14);
    headWire.position.copy(headMesh.position);

    const mandibles = createThickSegmentsFromPoints(
      [
        0.78, 0.06, -0.2, 1.15, 0.06, -0.34,
        0.78, 0.06, 0.2, 1.15, 0.06, 0.34,
      ],
      0xfde047,
      2.4,
      0.98
    );

    const eyeGeo = new THREE.OctahedronGeometry(0.1, 0);
    const eyeMat = new THREE.MeshBasicMaterial({ color: 0xffffff });
    const eyeL = new THREE.Mesh(eyeGeo, eyeMat);
    eyeL.position.set(0.62, 0.28, -0.2);
    const eyeR = new THREE.Mesh(eyeGeo, eyeMat);
    eyeR.position.set(0.62, 0.28, 0.2);

    const podGeo = new THREE.DodecahedronGeometry(0.42, 0);
    const podMesh = new THREE.Mesh(
      podGeo,
      makeHullMat(0x38bdf8, 0x0369a1, 0xe0f2fe, 0.65)
    );
    podMesh.position.set(-0.56, 0.06, 0.06);
    const podWire = createThickEdges(podGeo, 0xe0f2fe, 1.9, 0.9, 12);
    podWire.position.copy(podMesh.position);

    root.add(headMesh, headWire, mandibles, eyeL, eyeR, podMesh, podWire);
    root.scale.setScalar(1.05);
  } else if (entityId === 'mushroom') {
    // Normal Spore Node + Poisoned/Volatile Crystal Spire side-by-side
    const stalkGeo = new THREE.CylinderGeometry(0.15, 0.22, 0.36, 6);
    const stalkMat = new THREE.MeshStandardMaterial({
      color: 0x1e293b,
      roughness: 0.55,
      metalness: 0.35,
      flatShading: true,
    });
    const capGeo = new THREE.CylinderGeometry(0.26, 0.52, 0.38, 6);

    const stalkL = new THREE.Mesh(stalkGeo, stalkMat);
    stalkL.position.set(-0.56, -0.2, 0.08);
    const capL = new THREE.Mesh(
      capGeo,
      makeHullMat(0x34d399, 0x065f46, 0xd1fae5, 0.68)
    );
    capL.position.set(-0.56, 0.08, 0.08);
    const wireL = createThickEdges(capGeo, 0xa7f3d0, 1.9, 0.92, 12);
    wireL.position.copy(capL.position);

    const poisonGeo = new THREE.ConeGeometry(0.48, 0.78, 5);
    const poisonMesh = new THREE.Mesh(
      poisonGeo,
      makeHullMat(0xff4d6d, 0x78350f, 0xf59e0b, 0.85)
    );
    poisonMesh.position.set(0.56, 0.02, -0.06);
    const poisonWire = createThickEdges(poisonGeo, 0xfde047, 2.0, 0.95, 10);
    poisonWire.position.copy(poisonMesh.position);

    root.add(stalkL, capL, wireL, poisonMesh, poisonWire);
  } else if (entityId === 'spider') {
    const thoraxGeo = new THREE.OctahedronGeometry(0.42, 0);
    thoraxGeo.scale(1.12, 0.68, 0.92);
    const abdomenGeo = new THREE.DodecahedronGeometry(0.38, 0);

    const bodyMat = makeHullMat(0xf43f5e, 0x4c0519, 0xfda4af, 0.78);
    const thorax = new THREE.Mesh(thoraxGeo, bodyMat);
    thorax.position.set(0, 0.06, 0.14);
    const abdomen = new THREE.Mesh(abdomenGeo, bodyMat);
    abdomen.position.set(0, 0.12, -0.32);

    const thoraxWire = createThickEdges(thoraxGeo, 0xfda4af, 2.0, 0.94, 12);
    thoraxWire.position.copy(thorax.position);
    const abdomenWire = createThickEdges(abdomenGeo, 0xfda4af, 2.0, 0.94, 12);
    abdomenWire.position.copy(abdomen.position);

    const legPts: number[] = [];
    for (const side of [-1, 1]) {
      for (const zOff of [-0.22, 0, 0.22]) {
        legPts.push(
          side * 0.22, 0.02, zOff,
          side * 0.72, 0.28, zOff * 1.9,
          side * 0.72, 0.28, zOff * 1.9,
          side * 0.96, -0.22, zOff * 2.4
        );
      }
    }
    const legs = createThickSegmentsFromPoints(legPts, 0x34d399, 2.1, 0.95);
    root.add(thorax, abdomen, thoraxWire, abdomenWire, legs);
    root.scale.setScalar(1.02);
  } else if (entityId === 'flea') {
    const dartGeo = new THREE.ConeGeometry(0.46, 1.28, 4);
    dartGeo.rotateX(Math.PI / 2);
    const body = new THREE.Mesh(
      dartGeo,
      makeHullMat(0x38bdf8, 0x0c4a6e, 0xe0f2fe, 0.8)
    );
    const wire = createThickEdges(dartGeo, 0xe0f2fe, 2.2, 0.96, 10);
    const finGeo = new THREE.BoxGeometry(1.08, 0.06, 0.34);
    const fins = new THREE.Mesh(
      finGeo,
      makeHullMat(0x0ea5e9, 0x082f49, 0x67e8f9, 0.6)
    );
    fins.position.set(0, 0, -0.28);
    const finWire = createThickEdges(finGeo, 0x67e8f9, 1.8, 0.9, 12);
    finWire.position.copy(fins.position);
    root.add(body, wire, fins, finWire);
  } else if (entityId === 'scorpion') {
    const bodyGeo = new THREE.BoxGeometry(0.95, 0.34, 0.68);
    const body = new THREE.Mesh(
      bodyGeo,
      makeHullMat(0xf59e0b, 0x78350f, 0xfef08a, 0.78)
    );
    const wire = createThickEdges(bodyGeo, 0xfef08a, 2.1, 0.95, 12);
    const tail = createThickSegmentsFromPoints(
      [
        -0.32, 0.08, 0, -0.64, 0.56, 0,
        -0.64, 0.56, 0, -0.02, 0.84, 0,
        -0.02, 0.84, 0, 0.32, 0.58, 0,
      ],
      0xf59e0b,
      2.6,
      0.98
    );
    const stingerGeo = new THREE.OctahedronGeometry(0.14, 0);
    const stinger = new THREE.Mesh(
      stingerGeo,
      makeHullMat(0xfb7185, 0x881337, 0xffffff, 1.1)
    );
    stinger.position.set(0.34, 0.56, 0);
    root.add(body, wire, tail, stinger);
    root.position.y = -0.18;
  } else if (entityId === 'boss') {
    const coreGeo = new THREE.CylinderGeometry(0.68, 0.82, 0.52, 6);
    const coreMesh = new THREE.Mesh(
      coreGeo,
      makeHullMat(0xff4d6d, 0x881337, 0xfef08a, 0.85)
    );
    const coreWire = createThickEdges(coreGeo, 0xffcdd6, 2.2, 0.96, 12);
    const spireGeo = new THREE.OctahedronGeometry(0.36, 0);
    const spire = new THREE.Mesh(
      spireGeo,
      makeHullMat(0xfef08a, 0x854d0e, 0xffffff, 0.95)
    );
    spire.position.y = 0.42;

    const ringGeo = new THREE.TorusGeometry(1.06, 0.045, 6, 14);
    ringGeo.rotateX(Math.PI / 2);
    const ringWire = createThickEdges(ringGeo, 0x38bdf8, 2.0, 0.9, 10);

    const nodeGeo = new THREE.DodecahedronGeometry(0.24, 0);
    const nodeMat = makeHullMat(0xf59e0b, 0x78350f, 0xfde68a, 0.72);
    const tetherPts: number[] = [];
    for (const [nx, nz] of [
      [-0.95, 0.2],
      [0.95, 0.2],
      [-0.65, -0.78],
      [0.65, -0.78],
    ]) {
      const node = new THREE.Mesh(nodeGeo, nodeMat);
      node.position.set(nx, 0.04, nz);
      const nw = createThickEdges(nodeGeo, 0xfde68a, 1.7, 0.9, 12);
      nw.position.copy(node.position);
      root.add(node, nw);
      tetherPts.push(0, 0.05, 0, nx, 0.04, nz);
    }
    const tethers = createThickSegmentsFromPoints(tetherPts, 0x38bdf8, 1.8, 0.78);
    root.add(coreMesh, coreWire, spire, ringWire, tethers);
    root.scale.setScalar(0.95);
  } else {
    // Powerup Tri-Beacon Triad (Rapid / Shield / Speed)
    const specs: [number, number, number, number][] = [
      [-0.62, 0.25, 0.12, 0x22e58a],
      [0.62, 0.25, 0.12, 0x38bdf8],
      [0, -0.45, -0.15, 0xf5a623],
    ];
    const coreGeo = new THREE.OctahedronGeometry(0.32, 0);
    const ringGeo = new THREE.TorusGeometry(0.46, 0.025, 6, 12);
    ringGeo.rotateX(Math.PI / 2);

    for (const [bx, by, bz, hex] of specs) {
      const core = new THREE.Mesh(coreGeo, makeHullMat(hex, hex, 0xffffff, 0.75));
      core.position.set(bx, by, bz);
      const cw = createThickEdges(coreGeo, 0xffffff, 1.7, 0.92, 10);
      cw.position.copy(core.position);
      const rw = createThickEdges(ringGeo, hex, 1.8, 0.85, 10);
      rw.position.copy(core.position);
      root.add(core, cw, rw);
    }
  }

  return root;
}

export function disposeThreeTree(root: THREE.Object3D) {
  root.traverse((obj) => {
    if (
      obj instanceof THREE.Mesh ||
      obj instanceof THREE.LineSegments ||
      obj instanceof THREE.Line ||
      obj instanceof THREE.Points
    ) {
      obj.geometry?.dispose();
      if (Array.isArray(obj.material)) {
        obj.material.forEach((m) => m.dispose());
      } else {
        obj.material?.dispose();
      }
    }
  });
}
