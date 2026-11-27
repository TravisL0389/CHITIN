import * as THREE from 'three';
import { LineSegments2 } from 'three/examples/jsm/lines/LineSegments2.js';
import { LineMaterial } from 'three/examples/jsm/lines/LineMaterial.js';
import {
  applyEnergyRimShader,
  ChitinSurfaceTextureSet,
  createThickEdges,
  EnergyRimUniformHandle,
} from '@/lib/three-vector-kit';
import { ShipChassisId } from '@/types/game';

export interface ChassisVisualSpec {
  hullColor: number;
  emissiveColor: number;
  wireColor: number;
  thrusterColor: number;
  podColor: number;
}

export const CHASSIS_VISUAL_SPECS: Record<ShipChassisId, ChassisVisualSpec> = {
  VANGUARD: {
    hullColor: 0x10b981,
    emissiveColor: 0x064e3b,
    wireColor: 0xa7f3d0,
    thrusterColor: 0xf59e0b,
    podColor: 0x34d399,
  },
  MANTIS: {
    hullColor: 0x0284c7,
    emissiveColor: 0x0c4a6e,
    wireColor: 0xbae6fd,
    thrusterColor: 0x38bdf8,
    podColor: 0x67e8f9,
  },
  BASTION: {
    hullColor: 0xd97706,
    emissiveColor: 0x78350f,
    wireColor: 0xfde68a,
    thrusterColor: 0xfde047,
    podColor: 0xfbbf24,
  },
};

function buildPrimaryHullGeometry(
  chassisId: ShipChassisId
): THREE.ExtrudeGeometry {
  const shape = new THREE.Shape();

  if (chassisId === 'MANTIS') {
    // Forward-swept needle-lance frame
    shape.moveTo(0, 0.96);
    shape.lineTo(0.22, 0.14);
    shape.lineTo(0.76, 0.36);
    shape.lineTo(0.42, -0.44);
    shape.lineTo(0.14, -0.34);
    shape.lineTo(0, -0.58);
    shape.lineTo(-0.14, -0.34);
    shape.lineTo(-0.42, -0.44);
    shape.lineTo(-0.76, 0.36);
    shape.lineTo(-0.22, 0.14);
    shape.closePath();

    const geo = new THREE.ExtrudeGeometry(shape, {
      depth: 0.18,
      bevelEnabled: true,
      bevelThickness: 0.07,
      bevelSize: 0.05,
      bevelSegments: 1,
    });
    geo.rotateX(-Math.PI / 2);
    geo.center();
    return geo;
  }

  if (chassisId === 'BASTION') {
    // Broad twin-prow reef-breaker catamaran
    shape.moveTo(0, 0.44);
    shape.lineTo(0.28, 0.72);
    shape.lineTo(0.78, 0.24);
    shape.lineTo(0.78, -0.48);
    shape.lineTo(0.25, -0.42);
    shape.lineTo(0, -0.58);
    shape.lineTo(-0.25, -0.42);
    shape.lineTo(-0.78, -0.48);
    shape.lineTo(-0.78, 0.24);
    shape.lineTo(-0.28, 0.72);
    shape.closePath();

    const geo = new THREE.ExtrudeGeometry(shape, {
      depth: 0.26,
      bevelEnabled: true,
      bevelThickness: 0.09,
      bevelSize: 0.06,
      bevelSegments: 1,
    });
    geo.rotateX(-Math.PI / 2);
    geo.center();
    return geo;
  }

  // VANGUARD — Balanced swept delta-wing interceptor
  shape.moveTo(0, 0.76);
  shape.lineTo(0.64, -0.45);
  shape.lineTo(0.22, -0.3);
  shape.lineTo(0, -0.54);
  shape.lineTo(-0.22, -0.3);
  shape.lineTo(-0.64, -0.45);
  shape.closePath();

  const geo = new THREE.ExtrudeGeometry(shape, {
    depth: 0.22,
    bevelEnabled: true,
    bevelThickness: 0.08,
    bevelSize: 0.06,
    bevelSegments: 1,
  });
  geo.rotateX(-Math.PI / 2);
  geo.center();
  return geo;
}

export interface ChassisCompositeHandle {
  group: THREE.Group;
  thruster: THREE.Mesh;
  hullMat: THREE.MeshPhysicalMaterial;
  wireMat: LineMaterial;
  hullWire: LineSegments2;
  rimUniforms: EnergyRimUniformHandle;
}

export function createChassisCompositeModel(
  chassisId: ShipChassisId,
  options?: {
    lineWidth?: number;
    hdrMultiplier?: number;
    surfaceTextures?: Pick<
      ChitinSurfaceTextureSet,
      'alloyBumpMap' | 'alloyRoughnessMap'
    >;
  }
): ChassisCompositeHandle {
  const spec = CHASSIS_VISUAL_SPECS[chassisId];
  const group = new THREE.Group();
  const edgeWidth = options?.lineWidth ?? 1.85;
  const hdr = options?.hdrMultiplier ?? 1.12;
  const textures = options?.surfaceTextures;

  // 1. Primary Brushed-Alloy Faceted Hull + Restrained Anodized Vector Trim
  const hullGeo = buildPrimaryHullGeometry(chassisId);
  const hullMat = new THREE.MeshPhysicalMaterial({
    color: spec.hullColor,
    emissive: spec.emissiveColor,
    emissiveIntensity: 0.32,
    roughness: 0.38,
    roughnessMap: textures?.alloyRoughnessMap ?? null,
    bumpMap: textures?.alloyBumpMap ?? null,
    bumpScale: 0.025,
    metalness: 0.76,
    clearcoat: 0.52,
    clearcoatRoughness: 0.24,
    reflectivity: 0.85,
    flatShading: true,
  });
  const rimUniforms = applyEnergyRimShader(hullMat, spec.wireColor, 3.1, 0.45);

  const hullMesh = new THREE.Mesh(hullGeo, hullMat);
  hullMesh.position.y = 0.28;
  hullMesh.castShadow = true;
  hullMesh.receiveShadow = true;

  const hullWire = createThickEdges(
    hullGeo,
    spec.wireColor,
    edgeWidth,
    0.76,
    14,
    false,
    hdr
  );
  hullWire.position.copy(hullMesh.position);
  group.add(hullMesh, hullWire);

  // 2. Tinted Ballistic Glass Cockpit Canopy
  const canopyGeo = new THREE.ConeGeometry(
    chassisId === 'BASTION' ? 0.24 : 0.19,
    chassisId === 'MANTIS' ? 0.56 : 0.46,
    4
  );
  canopyGeo.rotateX(-Math.PI / 2);
  canopyGeo.rotateZ(Math.PI / 4);
  canopyGeo.scale(0.88, 0.58, 1.0);
  const canopyMat = new THREE.MeshPhysicalMaterial({
    color: 0x0b1220,
    roughness: 0.1,
    metalness: 0.88,
    clearcoat: 1.0,
    clearcoatRoughness: 0.08,
    flatShading: true,
  });
  const canopy = new THREE.Mesh(canopyGeo, canopyMat);
  canopy.position.set(0, 0.48, chassisId === 'BASTION' ? 0.04 : -0.05);
  canopy.castShadow = true;
  const canopyWire = createThickEdges(
    canopyGeo,
    0xe0f2fe,
    Math.max(1.25, edgeWidth * 0.75),
    0.65,
    10,
    false,
    Math.max(1, hdr * 0.92)
  );
  canopyWire.position.copy(canopy.position);
  group.add(canopy, canopyWire);

  // 3. Secondary Machined Weapon Pods / Lance Rails (matte gunmetal composite)
  const podMat = new THREE.MeshPhysicalMaterial({
    color: 0x1e293b,
    roughness: 0.56,
    roughnessMap: textures?.alloyRoughnessMap ?? null,
    bumpMap: textures?.alloyBumpMap ?? null,
    bumpScale: 0.02,
    metalness: 0.62,
    clearcoat: 0.25,
    clearcoatRoughness: 0.35,
    flatShading: true,
  });
  const podLineWidth = Math.max(1.25, edgeWidth * 0.76);

  if (chassisId === 'MANTIS') {
    const lanceGeo = new THREE.CylinderGeometry(0.04, 0.075, 0.95, 5);
    lanceGeo.rotateX(Math.PI / 2);
    const lance = new THREE.Mesh(lanceGeo, podMat);
    lance.position.set(0, 0.28, -0.68);
    lance.castShadow = true;
    const lanceWire = createThickEdges(lanceGeo, spec.podColor, podLineWidth, 0.92, 12, false, hdr);
    lanceWire.position.copy(lance.position);
    group.add(lance, lanceWire);

    const wingPodGeo = new THREE.OctahedronGeometry(0.11, 0);
    wingPodGeo.scale(0.8, 0.7, 2.2);
    for (const side of [-1, 1]) {
      const wp = new THREE.Mesh(wingPodGeo, podMat);
      wp.position.set(side * 0.64, 0.28, -0.18);
      wp.castShadow = true;
      const wpWire = createThickEdges(wingPodGeo, spec.podColor, podLineWidth, 0.92, 10, false, hdr);
      wpWire.position.copy(wp.position);
      group.add(wp, wpWire);
    }
  } else if (chassisId === 'BASTION') {
    const cannonGeo = new THREE.BoxGeometry(0.16, 0.14, 0.72);
    for (const side of [-1, 1]) {
      const cannon = new THREE.Mesh(cannonGeo, podMat);
      cannon.position.set(side * 0.54, 0.3, -0.34);
      cannon.castShadow = true;
      const cannonWire = createThickEdges(cannonGeo, spec.podColor, podLineWidth, 0.92, 12, false, hdr);
      cannonWire.position.copy(cannon.position);
      group.add(cannon, cannonWire);
    }
    const coreDeckGeo = new THREE.CylinderGeometry(0.2, 0.24, 0.14, 6);
    const coreDeck = new THREE.Mesh(coreDeckGeo, podMat);
    coreDeck.position.set(0, 0.42, 0.25);
    coreDeck.castShadow = true;
    const coreWire = createThickEdges(coreDeckGeo, spec.podColor, podLineWidth, 0.92, 12, false, hdr);
    coreWire.position.copy(coreDeck.position);
    group.add(coreDeck, coreWire);
  } else {
    // VANGUARD twin pulse barrels + dorsal spine fin
    const barrelGeo = new THREE.CylinderGeometry(0.045, 0.06, 0.52, 6);
    barrelGeo.rotateX(Math.PI / 2);
    for (const side of [-1, 1]) {
      const barrel = new THREE.Mesh(barrelGeo, podMat);
      barrel.position.set(side * 0.34, 0.27, -0.36);
      barrel.castShadow = true;
      const barrelWire = createThickEdges(barrelGeo, spec.podColor, podLineWidth, 0.92, 12, false, hdr);
      barrelWire.position.copy(barrel.position);
      group.add(barrel, barrelWire);
    }
    const finGeo = new THREE.BoxGeometry(0.05, 0.22, 0.42);
    const fin = new THREE.Mesh(finGeo, podMat);
    fin.position.set(0, 0.45, 0.26);
    fin.castShadow = true;
    const finWire = createThickEdges(finGeo, spec.podColor, podLineWidth, 0.92, 12, false, hdr);
    finWire.position.copy(fin.position);
    group.add(fin, finWire);
  }

  // 4. Plasma Thruster Cone
  const thrusterGeo = new THREE.ConeGeometry(0.22, 0.68, 6);
  thrusterGeo.rotateX(Math.PI / 2);
  const thrusterMat = new THREE.MeshBasicMaterial({
    color: spec.thrusterColor,
    transparent: true,
    opacity: 0.9,
  });
  thrusterMat.color.multiplyScalar(Math.max(1.15, hdr * 1.32));
  const thruster = new THREE.Mesh(thrusterGeo, thrusterMat);
  thruster.position.set(0, 0.26, 0.72);
  group.add(thruster);

  return {
    group,
    thruster,
    hullMat,
    wireMat: hullWire.material,
    hullWire,
    rimUniforms,
  };
}
