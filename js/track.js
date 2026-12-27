import * as THREE from 'three';
import {
  fbm2D,
  ridgedFbm2D,
  createRoadPBRMaps,
  createSnowPBRMaps,
  createRockPBRMaps,
  createIceNormalMap,
  createPineFoliagePBRMaps,
  createBarkPBRMaps,
} from './noise.js';

const UP = new THREE.Vector3(0, 1, 0);

function mulberry32(seed) {
  let a = seed >>> 0;
  return function () {
    a |= 0;
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function createCheckeredBannerTexture() {
  const canvas = document.createElement('canvas');
  canvas.width = 1024;
  canvas.height = 256;
  const ctx = canvas.getContext('2d');

  ctx.fillStyle = '#0d2238';
  ctx.fillRect(0, 0, 1024, 256);

  const sq = 32;
  for (let x = 0; x < 1024; x += sq) {
    const alt = (x / sq) % 2 === 0;
    ctx.fillStyle = alt ? '#ffffff' : '#101820';
    ctx.fillRect(x, 0, sq, sq);
    ctx.fillStyle = alt ? '#101820' : '#ffffff';
    ctx.fillRect(x, sq, sq, sq);

    ctx.fillStyle = alt ? '#ffffff' : '#101820';
    ctx.fillRect(x, 256 - sq * 2, sq, sq);
    ctx.fillStyle = alt ? '#101820' : '#ffffff';
    ctx.fillRect(x, 256 - sq, sq, sq);
  }

  ctx.fillStyle = '#ff5722';
  ctx.fillRect(0, 64, 1024, 10);
  ctx.fillRect(0, 182, 1024, 10);

  ctx.fillStyle = '#ffffff';
  ctx.font = '900 72px "Segoe UI", Arial, sans-serif';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText('RALI NO GELO', 512, 128);

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

function createChevronTexture(direction) {
  const canvas = document.createElement('canvas');
  canvas.width = 256;
  canvas.height = 128;
  const ctx = canvas.getContext('2d');

  ctx.fillStyle = '#0f172a';
  ctx.fillRect(0, 0, 256, 128);

  ctx.strokeStyle = '#ff5722';
  ctx.lineWidth = 10;
  ctx.strokeRect(5, 5, 246, 118);

  ctx.fillStyle = '#ffd54f';
  const dir = direction === 'left' ? -1 : 1;
  ctx.save();
  ctx.translate(128, 64);
  ctx.scale(dir, 1);
  for (let i = -1; i <= 1; i++) {
    const ox = i * 64;
    ctx.beginPath();
    ctx.moveTo(ox - 24, -40);
    ctx.lineTo(ox + 8, -40);
    ctx.lineTo(ox + 30, 0);
    ctx.lineTo(ox + 8, 40);
    ctx.lineTo(ox - 24, 40);
    ctx.lineTo(ox - 2, 0);
    ctx.closePath();
    ctx.fill();
  }
  ctx.restore();

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

function createStartLineTexture() {
  const canvas = document.createElement('canvas');
  canvas.width = 512;
  canvas.height = 64;
  const ctx = canvas.getContext('2d');
  const sq = 32;
  for (let y = 0; y < 64; y += sq) {
    for (let x = 0; x < 512; x += sq) {
      ctx.fillStyle = ((x / sq) + (y / sq)) % 2 === 0 ? '#f8fafc' : '#0f172a';
      ctx.fillRect(x, y, sq, sq);
    }
  }
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

function createTreeShadowDiscTexture() {
  const canvas = document.createElement('canvas');
  canvas.width = 128;
  canvas.height = 128;
  const ctx = canvas.getContext('2d');
  const g = ctx.createRadialGradient(64, 64, 6, 64, 64, 62);
  g.addColorStop(0.0, 'rgba(18, 42, 74, 0.56)');
  g.addColorStop(0.55, 'rgba(26, 56, 94, 0.28)');
  g.addColorStop(1.0, 'rgba(26, 56, 94, 0.0)');
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, 128, 128);
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

function injectSnowSubsurfaceScattering(material, sssUniforms) {
  material.onBeforeCompile = (shader) => {
    shader.uniforms.uSunDir = sssUniforms.uSunDir;
    shader.uniforms.uSssStrength = sssUniforms.uSssStrength;

    shader.vertexShader = shader.vertexShader
      .replace(
        '#include <common>',
        /* glsl */ `
        #include <common>
        varying vec3 vSssWorldPos;
        `
      )
      .replace(
        '#include <worldpos_vertex>',
        /* glsl */ `
        #include <worldpos_vertex>
        vSssWorldPos = (modelMatrix * vec4(transformed, 1.0)).xyz;
        `
      );

    shader.fragmentShader = shader.fragmentShader
      .replace(
        '#include <common>',
        /* glsl */ `
        #include <common>
        uniform vec3 uSunDir;
        uniform float uSssStrength;
        varying vec3 vSssWorldPos;
        `
      )
      .replace(
        '#include <dithering_fragment>',
        /* glsl */ `
        vec3 sssViewDir = normalize(cameraPosition - vSssWorldPos);
        vec3 sssLightDir = normalize(uSunDir);
        float backScatter = pow(clamp(dot(sssViewDir, -sssLightDir), 0.0, 1.0), 3.4);
        vec3 sssColor = mix(vec3(0.14, 0.36, 0.68), vec3(0.95, 0.85, 0.70), backScatter);
        gl_FragColor.rgb += sssColor * (backScatter * 0.16) * uSssStrength;
        #include <dithering_fragment>
        `
      );
  };
}

function injectTreeWindSway(material, windUniforms) {
  material.onBeforeCompile = (shader) => {
    shader.uniforms.uWindTime = windUniforms.uWindTime;
    shader.vertexShader = shader.vertexShader
      .replace(
        '#include <common>',
        /* glsl */ `
        #include <common>
        uniform float uWindTime;
        `
      )
      .replace(
        '#include <begin_vertex>',
        /* glsl */ `
        #include <begin_vertex>
        float swayH = clamp((position.y + 1.8) * 0.32, 0.0, 1.4);
        float instSeed = 0.0;
        #ifdef USE_INSTANCING
          instSeed = instanceMatrix[3][0] * 0.11 + instanceMatrix[3][2] * 0.07;
        #endif
        transformed.x += sin(uWindTime * 1.35 + instSeed) * 0.095 * swayH;
        transformed.z += cos(uWindTime * 1.05 + instSeed * 1.3) * 0.065 * swayH;
        `
      );
  };
}

function createSculptedPineTier(radius, height, radialSegs = 8, lobes = 5, seed = 1) {
  const geo = new THREE.ConeGeometry(radius, height, radialSegs, 1);
  const pos = geo.attributes.position;
  for (let i = 0; i < pos.count; i++) {
    const x = pos.getX(i);
    const y = pos.getY(i);
    const z = pos.getZ(i);
    const r = Math.hypot(x, z);
    if (r < 0.001) continue;
    const ang = Math.atan2(z, x);
    const heightNorm = (y + height * 0.5) / height;
    const edge = 1.0 - heightNorm;
    const lobe = Math.sin(ang * lobes + seed) * 0.16 + Math.cos(ang * (lobes + 2) - seed * 1.7) * 0.08;
    const scaleR = 1.0 + lobe * (0.4 + edge * 0.75);
    const droop = -edge * (0.28 + Math.max(0, lobe) * 0.8);
    pos.setX(i, x * scaleR);
    pos.setZ(i, z * scaleR);
    pos.setY(i, y + droop);
  }
  geo.computeVertexNormals();
  return geo;
}

function createSnowCapTier(radius, height, radialSegs = 8, lobes = 5, seed = 1) {
  const geo = createSculptedPineTier(radius * 0.84, height * 0.42, radialSegs, lobes, seed);
  const pos = geo.attributes.position;
  for (let i = 0; i < pos.count; i++) {
    const y = pos.getY(i);
    if (y < 0) {
      pos.setX(i, pos.getX(i) * 1.08);
      pos.setZ(i, pos.getZ(i) * 1.08);
    }
  }
  geo.computeVertexNormals();
  return geo;
}

function mergeSimpleGeometries(geometries) {
  let totalVerts = 0;
  let totalIndices = 0;
  for (const g of geometries) {
    totalVerts += g.attributes.position.count;
    totalIndices += g.index ? g.index.count : g.attributes.position.count;
  }
  const positions = new Float32Array(totalVerts * 3);
  const normals = new Float32Array(totalVerts * 3);
  const uvs = new Float32Array(totalVerts * 2);
  const indices = new Uint32Array(totalIndices);

  let vOffset = 0;
  let iOffset = 0;
  for (const g of geometries) {
    const p = g.attributes.position.array;
    const n = g.attributes.normal.array;
    const u = g.attributes.uv ? g.attributes.uv.array : null;
    const vCount = g.attributes.position.count;

    positions.set(p, vOffset * 3);
    normals.set(n, vOffset * 3);
    if (u) uvs.set(u, vOffset * 2);

    if (g.index) {
      const idx = g.index.array;
      for (let k = 0; k < idx.length; k++) {
        indices[iOffset + k] = idx[k] + vOffset;
      }
      iOffset += idx.length;
    } else {
      for (let k = 0; k < vCount; k++) {
        indices[iOffset + k] = k + vOffset;
      }
      iOffset += vCount;
    }
    vOffset += vCount;
    g.dispose();
  }

  const merged = new THREE.BufferGeometry();
  merged.setAttribute('position', new THREE.BufferAttribute(positions, 3));
  merged.setAttribute('normal', new THREE.BufferAttribute(normals, 3));
  merged.setAttribute('uv', new THREE.BufferAttribute(uvs, 2));
  merged.setIndex(new THREE.BufferAttribute(indices, 1));
  return merged;
}

export class RallyTrack {
  constructor(scene, reflector, sunDir) {
    this.scene = scene;
    this.reflector = reflector;
    this.sunDir = sunDir.clone().normalize();
    this.group = new THREE.Group();
    this.scene.add(this.group);

    this.roadHalfWidth = 7.6;
    this.shoulderWidth = 3.0;
    this.wallHalfWidth = this.roadHalfWidth + this.shoulderWidth;
    this.sampleCount = 420;
    this.samples = [];
    this.checkpoints = [];
    this.startLights = [];
    this.totalLength = 0;
    this.flags = [];

    this.lakeCenter = new THREE.Vector2(-58, 38);
    this.lakeRadius = 33;
    this.reflectiveMeshes = [];

    this.sssUniforms = {
      uSunDir: { value: this.sunDir.clone() },
      uSssStrength: { value: 1.0 },
    };
    this.windUniforms = {
      uWindTime: { value: 0 },
    };

    // Mapas PBR procedurais
    this.roadPBR = createRoadPBRMaps(512);
    this.snowPBR = createSnowPBRMaps(512);
    this.rockPBR = createRockPBRMaps(256);
    this.iceNormalMap = createIceNormalMap(256);
    this.pinePBR = createPineFoliagePBRMaps(256);
    this.barkPBR = createBarkPBRMaps(128);

    this.buildCurveAndSamples();
    this.buildRoadAndSnowbanks();
    this.buildTerrain();
    this.buildReflectiveIceSurfaces();
    this.buildStartGantry();
    this.buildChevronSigns();
    this.buildRallyFlags();
    this.buildForestAndRocks();
    this.buildMountains();
    this.buildCheckpoints();
  }

  update(elapsedClock) {
    this.windUniforms.uWindTime.value = elapsedClock;
    for (let i = 0; i < this.flags.length; i++) {
      const f = this.flags[i];
      f.mesh.rotation.y = f.baseRot + Math.sin(elapsedClock * 3.2 + f.phase) * 0.24;
    }
  }

  sampleTerrainHeight(vx, vz) {
    const macro = fbm2D(vx * 0.0045 + 1.7, vz * 0.0045 - 2.3, 4, 2.0, 0.5, 1337);
    const ridge = ridgedFbm2D(vx * 0.0068 - 3.1, vz * 0.0068 + 1.4, 4, 4242);
    const detail = fbm2D(vx * 0.025, vz * 0.025, 3, 2.0, 0.5, 911);

    const radial = Math.hypot(vx - 55, vz + 10);
    const outerRim = radial > 235 ? Math.pow((radial - 235) / 140, 1.75) * 42 : 0;

    let y = (macro - 0.35) * 14.0 + ridge * 7.5 + (detail - 0.5) * 2.6 + outerRim;

    const dx = vx - this.lakeCenter.x;
    const dz = vz - this.lakeCenter.y;
    const angle = Math.atan2(dz, dx);
    const rimNoise = fbm2D(Math.cos(angle) * 1.4 + 2.0, Math.sin(angle) * 1.4 + 2.0, 3, 2.0, 0.5, 613);
    const localRadius = this.lakeRadius * (0.82 + rimNoise * 0.32);
    const distLake = Math.hypot(dx, dz);

    if (distLake < localRadius + 16) {
      if (distLake < localRadius - 2) {
        return -1.35;
      }
      const k = THREE.MathUtils.clamp((distLake - (localRadius - 2)) / 18, 0, 1);
      const smooth = k * k * (3 - 2 * k);
      y = THREE.MathUtils.lerp(-1.35, Math.max(-0.5, y), smooth);
    }

    return Math.max(-1.6, y);
  }

  buildCurveAndSamples() {
    const controlPoints = [
      new THREE.Vector3(0, 0, -40),
      new THREE.Vector3(0, 0, 45),
      new THREE.Vector3(12, 1.2, 125),
      new THREE.Vector3(62, 3.0, 178),
      new THREE.Vector3(138, 4.8, 172),
      new THREE.Vector3(195, 7.2, 118),
      new THREE.Vector3(172, 8.6, 52),
      new THREE.Vector3(126, 7.0, 12),
      new THREE.Vector3(148, 5.2, -55),
      new THREE.Vector3(188, 3.5, -130),
      new THREE.Vector3(135, 2.2, -196),
      new THREE.Vector3(56, 3.6, -182),
      new THREE.Vector3(4, 2.4, -205),
      new THREE.Vector3(-68, 1.2, -172),
      new THREE.Vector3(-82, 0.5, -108),
      new THREE.Vector3(-34, 0.0, -82),
    ];

    this.curve = new THREE.CatmullRomCurve3(controlPoints, true, 'centripetal', 0.5);
    this.totalLength = this.curve.getLength();

    const pts = this.curve.getSpacedPoints(this.sampleCount);
    pts.pop();

    const n = this.sampleCount;

    for (let i = 0; i < n; i++) {
      const distFromStart = Math.min(i, n - i);
      if (distFromStart <= 24) {
        pts[i].y = 0;
      } else if (distFromStart < 38) {
        const k = (distFromStart - 24) / 14;
        const smooth = k * k * (3 - 2 * k);
        pts[i].y *= smooth;
      }
    }

    for (let i = 0; i < n; i++) {
      const pos = pts[i];
      const prev = pts[(i - 1 + n) % n];
      const next = pts[(i + 1) % n];

      const tangent = new THREE.Vector3().subVectors(next, prev).normalize();
      const flatTan = new THREE.Vector3(tangent.x, 0, tangent.z).normalize();
      const right = new THREE.Vector3().crossVectors(flatTan, UP).normalize();

      this.samples.push({
        idx: i,
        t: i / n,
        pos,
        tangent: flatTan,
        tangent3D: tangent,
        right,
        curvature: 0,
      });
    }

    const span = 5;
    for (let i = 0; i < n; i++) {
      const a = this.samples[(i - span + n) % n].tangent;
      const b = this.samples[(i + span) % n].tangent;
      const crossY = a.z * b.x - a.x * b.z;
      const dot = THREE.MathUtils.clamp(a.x * b.x + a.z * b.z, -1, 1);
      this.samples[i].curvature = Math.atan2(crossY, dot);
    }
  }

  buildRoadAndSnowbanks() {
    const n = this.sampleCount;
    const hw = this.roadHalfWidth;
    const sw = this.shoulderWidth;
    const outerW = hw + sw + 3.2;

    const roadPositions = [];
    const roadUVs = [];
    const roadIndices = [];
    const uvRepeat = this.totalLength / 18;

    for (let i = 0; i <= n; i++) {
      const s = this.samples[i % n];
      const v = (i / n) * uvRepeat;
      const leftPos = s.pos.clone().addScaledVector(s.right, -hw);
      const rightPos = s.pos.clone().addScaledVector(s.right, hw);

      roadPositions.push(leftPos.x, leftPos.y + 0.03, leftPos.z);
      roadPositions.push(rightPos.x, rightPos.y + 0.03, rightPos.z);
      roadUVs.push(0, v, 1, v);

      if (i < n) {
        const base = i * 2;
        roadIndices.push(base, base + 1, base + 2);
        roadIndices.push(base + 1, base + 3, base + 2);
      }
    }

    const roadGeo = new THREE.BufferGeometry();
    roadGeo.setAttribute('position', new THREE.Float32BufferAttribute(roadPositions, 3));
    roadGeo.setAttribute('uv', new THREE.Float32BufferAttribute(roadUVs, 2));
    roadGeo.setIndex(roadIndices);
    roadGeo.computeVertexNormals();

    this.roadMat = new THREE.MeshStandardMaterial({
      map: this.roadPBR.map,
      normalMap: this.roadPBR.normalMap,
      normalScale: new THREE.Vector2(1.05, 1.05),
      roughnessMap: this.roadPBR.roughnessMap,
      roughness: 1.0,
      aoMap: this.roadPBR.aoMap,
      aoMapIntensity: 0.85,
      metalness: 0.05,
      envMapIntensity: 0.52,
      side: THREE.DoubleSide,
    });
    const roadMesh = new THREE.Mesh(roadGeo, this.roadMat);
    roadMesh.receiveShadow = true;
    this.group.add(roadMesh);

    this.bankMat = new THREE.MeshStandardMaterial({
      map: this.snowPBR.map,
      normalMap: this.snowPBR.normalMap,
      normalScale: new THREE.Vector2(0.85, 0.85),
      roughnessMap: this.snowPBR.roughnessMap,
      roughness: 1.0,
      aoMap: this.snowPBR.aoMap,
      aoMapIntensity: 0.72,
      metalness: 0.02,
      envMapIntensity: 0.42,
      side: THREE.DoubleSide,
    });
    injectSnowSubsurfaceScattering(this.bankMat, this.sssUniforms);

    const profileLeft = [
      { d: -hw + 0.1, y: -0.05 },
      { d: -hw - 1.3, y: 0.55 },
      { d: -this.wallHalfWidth + 0.1, y: 1.32 },
      { d: -this.wallHalfWidth - 1.2, y: 1.48 },
      { d: -outerW, y: -0.55 },
    ];
    const profileRight = profileLeft.map((p) => ({ d: -p.d, y: p.y }));

    const buildBank = (profile, flip) => {
      const positions = [];
      const uvs = [];
      const indices = [];
      const cols = profile.length;
      const rand = mulberry32(flip ? 91 : 47);

      for (let i = 0; i <= n; i++) {
        const s = this.samples[i % n];
        const v = (i / n) * 28;
        const bump = Math.sin(i * 0.45) * 0.12 + (rand() - 0.5) * 0.08;
        for (let c = 0; c < cols; c++) {
          const p = profile[c];
          const extraY = c >= 2 && c <= 3 ? bump : 0;
          const pt = s.pos.clone().addScaledVector(s.right, p.d);
          positions.push(pt.x, pt.y + p.y + extraY, pt.z);
          uvs.push(c / (cols - 1), v);
        }
        if (i < n) {
          for (let c = 0; c < cols - 1; c++) {
            const a = i * cols + c;
            const b = a + 1;
            const d = (i + 1) * cols + c;
            const e = d + 1;
            if (flip) {
              indices.push(a, d, b, b, d, e);
            } else {
              indices.push(a, b, d, b, e, d);
            }
          }
        }
      }

      const geo = new THREE.BufferGeometry();
      geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
      geo.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
      geo.setIndex(indices);
      geo.computeVertexNormals();
      const mesh = new THREE.Mesh(geo, this.bankMat);
      mesh.receiveShadow = true;
      mesh.castShadow = true;
      this.group.add(mesh);
    };

    buildBank(profileLeft, false);
    buildBank(profileRight, true);

    const s0 = this.samples[0];
    const startLineGeo = new THREE.PlaneGeometry(hw * 2, 2.2);
    const startLineMat = new THREE.MeshStandardMaterial({
      map: createStartLineTexture(),
      roughness: 0.55,
      metalness: 0.05,
    });
    const startLine = new THREE.Mesh(startLineGeo, startLineMat);
    startLine.position.set(s0.pos.x, s0.pos.y + 0.085, s0.pos.z);
    startLine.rotation.order = 'YXZ';
    startLine.rotation.y = Math.atan2(s0.tangent.x, s0.tangent.z);
    startLine.rotation.x = -Math.PI / 2;
    startLine.receiveShadow = true;
    this.group.add(startLine);
  }

  buildTerrain() {
    const size = 940;
    const segs = 84;
    const geo = new THREE.PlaneGeometry(size, size, segs, segs);
    geo.rotateX(-Math.PI / 2);

    const posAttr = geo.attributes.position;
    const clearDist = this.wallHalfWidth + 4.5;
    const blendDist = this.wallHalfWidth + 24;

    for (let i = 0; i < posAttr.count; i++) {
      const vx = posAttr.getX(i);
      const vz = posAttr.getZ(i);

      let minDistSq = Infinity;
      let nearestY = 0;
      for (let j = 0; j < this.sampleCount; j += 2) {
        const s = this.samples[j].pos;
        const dx = vx - s.x;
        const dz = vz - s.z;
        const dSq = dx * dx + dz * dz;
        if (dSq < minDistSq) {
          minDistSq = dSq;
          nearestY = s.y;
        }
      }
      const dist = Math.sqrt(minDistSq);
      const naturalY = this.sampleTerrainHeight(vx, vz);

      let finalY = naturalY;
      if (dist < clearDist) {
        finalY = nearestY - 0.55;
      } else if (dist < blendDist) {
        const k = (dist - clearDist) / (blendDist - clearDist);
        const smooth = k * k * (3 - 2 * k);
        finalY = THREE.MathUtils.lerp(nearestY - 0.55, naturalY, smooth);
      }
      posAttr.setY(i, finalY);
    }

    geo.computeVertexNormals();
    this.terrainMat = new THREE.MeshStandardMaterial({
      map: this.snowPBR.map,
      normalMap: this.snowPBR.normalMap,
      normalScale: new THREE.Vector2(0.95, 0.95),
      roughnessMap: this.snowPBR.roughnessMap,
      roughness: 1.0,
      aoMap: this.snowPBR.aoMap,
      aoMapIntensity: 0.78,
      metalness: 0.02,
      envMapIntensity: 0.42,
    });
    injectSnowSubsurfaceScattering(this.terrainMat, this.sssUniforms);

    const terrain = new THREE.Mesh(geo, this.terrainMat);
    terrain.receiveShadow = true;
    this.group.add(terrain);
  }

  buildReflectiveIceSurfaces() {
    if (!this.reflector) return;

    const lakeSegs = 64;
    const lakeGeo = new THREE.BufferGeometry();
    const lakeVerts = [0, 0, 0];
    const lakeUvs = [0.5, 0.5];
    const lakeIdx = [];

    for (let i = 0; i <= lakeSegs; i++) {
      const a = (i / lakeSegs) * Math.PI * 2;
      const rimNoise = fbm2D(Math.cos(a) * 1.4 + 2.0, Math.sin(a) * 1.4 + 2.0, 3, 2.0, 0.5, 613);
      const r = this.lakeRadius * (0.9 + rimNoise * 0.34);
      lakeVerts.push(Math.cos(a) * r, 0, Math.sin(a) * r);
      lakeUvs.push(0.5 + Math.cos(a) * 0.5, 0.5 + Math.sin(a) * 0.5);
      if (i < lakeSegs) {
        lakeIdx.push(0, i + 2, i + 1);
      }
    }
    lakeGeo.setAttribute('position', new THREE.Float32BufferAttribute(lakeVerts, 3));
    lakeGeo.setAttribute('uv', new THREE.Float32BufferAttribute(lakeUvs, 2));
    lakeGeo.setIndex(lakeIdx);
    lakeGeo.computeVertexNormals();

    this.lakeIceMat = this.reflector.createIceMaterial({
      iceNormalMap: this.iceNormalMap,
      sunDir: this.sunDir,
      isRoadGlaze: false,
    });
    const lakeMesh = new THREE.Mesh(lakeGeo, this.lakeIceMat);
    lakeMesh.position.set(this.lakeCenter.x, 0.055, this.lakeCenter.y);
    this.group.add(lakeMesh);
    this.reflectiveMeshes.push(lakeMesh);

    const hw = this.roadHalfWidth - 0.3;
    const n = this.sampleCount;
    const startOffset = -18;
    const endOffset = 22;
    const span = endOffset - startOffset;

    const gPos = [];
    const gUv = [];
    const gIdx = [];

    for (let k = 0; k <= span; k++) {
      const idx = (startOffset + k + n) % n;
      const s = this.samples[idx];
      const v = k / span;
      const l = s.pos.clone().addScaledVector(s.right, -hw);
      const r = s.pos.clone().addScaledVector(s.right, hw);

      gPos.push(l.x, 0.058, l.z);
      gPos.push(r.x, 0.058, r.z);
      gUv.push(0, v, 1, v);

      if (k < span) {
        const b = k * 2;
        gIdx.push(b, b + 1, b + 2, b + 1, b + 3, b + 2);
      }
    }

    const glazeGeo = new THREE.BufferGeometry();
    glazeGeo.setAttribute('position', new THREE.Float32BufferAttribute(gPos, 3));
    glazeGeo.setAttribute('uv', new THREE.Float32BufferAttribute(gUv, 2));
    glazeGeo.setIndex(gIdx);
    glazeGeo.computeVertexNormals();

    this.roadGlazeMat = this.reflector.createIceMaterial({
      iceNormalMap: this.iceNormalMap,
      sunDir: this.sunDir,
      isRoadGlaze: true,
    });
    this.roadGlazeMesh = new THREE.Mesh(glazeGeo, this.roadGlazeMat);
    this.group.add(this.roadGlazeMesh);
    this.reflectiveMeshes.push(this.roadGlazeMesh);
  }

  buildStartGantry() {
    const s = this.samples[0];
    const gantry = new THREE.Group();
    gantry.position.copy(s.pos);
    gantry.rotation.y = Math.atan2(s.tangent.x, s.tangent.z);

    const poleOffset = this.roadHalfWidth + 1.1;
    const poleHeight = 8.4;

    const poleMat = new THREE.MeshStandardMaterial({ color: 0xe2e8f0, roughness: 0.32, metalness: 0.68, envMapIntensity: 1.3 });
    const accentMat = new THREE.MeshStandardMaterial({ color: 0xff5722, roughness: 0.38, metalness: 0.25 });

    [-1, 1].forEach((side) => {
      const pole = new THREE.Mesh(new THREE.CylinderGeometry(0.32, 0.38, poleHeight, 12), poleMat);
      pole.position.set(side * poleOffset, poleHeight / 2, 0);
      pole.castShadow = true;
      gantry.add(pole);

      for (let h = 1.6; h <= 6.4; h += 2.2) {
        const ring = new THREE.Mesh(new THREE.CylinderGeometry(0.38, 0.38, 0.55, 12), accentMat);
        ring.position.set(side * poleOffset, h, 0);
        gantry.add(ring);
      }
    });

    const bannerTex = createCheckeredBannerTexture();
    const bannerMat = new THREE.MeshStandardMaterial({
      map: bannerTex,
      roughness: 0.5,
      metalness: 0.1,
    });
    const sideMat = new THREE.MeshStandardMaterial({ color: 0x0d2238, roughness: 0.55 });
    const banner = new THREE.Mesh(
      new THREE.BoxGeometry(poleOffset * 2 + 1.2, 2.35, 0.55),
      [sideMat, sideMat, sideMat, sideMat, bannerMat, bannerMat]
    );
    banner.position.set(0, poleHeight - 0.3, 0);
    banner.castShadow = true;
    gantry.add(banner);

    const housing = new THREE.Mesh(
      new THREE.BoxGeometry(4.2, 0.85, 0.35),
      new THREE.MeshStandardMaterial({ color: 0x111827, roughness: 0.55 })
    );
    housing.position.set(0, poleHeight - 1.95, -0.35);
    gantry.add(housing);

    this.startLights = [];
    for (let i = 0; i < 3; i++) {
      const mat = new THREE.MeshStandardMaterial({
        color: 0x334155,
        emissive: 0x000000,
        emissiveIntensity: 0,
        roughness: 0.25,
      });
      const lamp = new THREE.Mesh(new THREE.SphereGeometry(0.24, 14, 14), mat);
      lamp.position.set(-1.15 + i * 1.15, poleHeight - 1.95, -0.52);
      gantry.add(lamp);
      this.startLights.push(mat);
    }

    this.group.add(gantry);
  }

  setStartLightState(step) {
    this.startLights.forEach((mat, idx) => {
      if (step === 'off') {
        mat.color.setHex(0x334155);
        mat.emissive.setHex(0x000000);
        mat.emissiveIntensity = 0;
      } else if (step === 'go') {
        mat.color.setHex(0x22c55e);
        mat.emissive.setHex(0x22c55e);
        mat.emissiveIntensity = 3.2;
      } else {
        const litCount = step === '3' ? 1 : step === '2' ? 2 : 3;
        if (idx < litCount) {
          mat.color.setHex(0xef4444);
          mat.emissive.setHex(0xef4444);
          mat.emissiveIntensity = 3.2;
        } else {
          mat.color.setHex(0x334155);
          mat.emissive.setHex(0x000000);
          mat.emissiveIntensity = 0;
        }
      }
    });
  }

  buildChevronSigns() {
    const leftTex = createChevronTexture('left');
    const rightTex = createChevronTexture('right');
    const leftMat = new THREE.MeshStandardMaterial({ map: leftTex, roughness: 0.42 });
    const rightMat = new THREE.MeshStandardMaterial({ map: rightTex, roughness: 0.42 });
    const backMat = new THREE.MeshStandardMaterial({ color: 0x1e293b, roughness: 0.7 });
    const poleMat = new THREE.MeshStandardMaterial({ color: 0x64748b, roughness: 0.42, metalness: 0.65 });

    const signGeo = new THREE.BoxGeometry(2.6, 1.3, 0.14);
    const poleGeo = new THREE.CylinderGeometry(0.08, 0.08, 2.2, 8);

    for (let i = 0; i < this.sampleCount; i += 7) {
      const s = this.samples[i];
      if (Math.abs(s.curvature) < 0.24) continue;

      const isLeftTurn = s.curvature > 0;
      const side = isLeftTurn ? 1 : -1;
      const pos = s.pos.clone().addScaledVector(s.right, side * (this.wallHalfWidth - 0.1));

      const holder = new THREE.Group();
      holder.position.set(pos.x, pos.y + 0.65, pos.z);
      holder.lookAt(s.pos.x - s.tangent.x * 16, pos.y + 1.8, s.pos.z - s.tangent.z * 16);

      const pole = new THREE.Mesh(poleGeo, poleMat);
      pole.position.y = 0.6;
      pole.castShadow = true;
      holder.add(pole);

      const sign = new THREE.Mesh(signGeo, [backMat, backMat, backMat, backMat, isLeftTurn ? leftMat : rightMat, backMat]);
      sign.position.y = 1.65;
      sign.castShadow = true;
      holder.add(sign);

      this.group.add(holder);
    }
  }

  buildRallyFlags() {
    const poleGeo = new THREE.CylinderGeometry(0.055, 0.065, 3.6, 6);
    const poleMat = new THREE.MeshStandardMaterial({ color: 0xe2e8f0, roughness: 0.4, metalness: 0.5 });

    const flagGeo = new THREE.PlaneGeometry(1.15, 0.55);
    flagGeo.translate(0.575, 0, 0);
    const orangeFlagMat = new THREE.MeshStandardMaterial({ color: 0xff5722, roughness: 0.6, side: THREE.DoubleSide });
    const blueFlagMat = new THREE.MeshStandardMaterial({ color: 0x0ea5e9, roughness: 0.6, side: THREE.DoubleSide });

    this.flags = [];
    for (let i = 0; i < this.sampleCount; i += 14) {
      const s = this.samples[i];
      const isStartZone = Math.min(i, this.sampleCount - i) <= 22;
      const sides = isStartZone ? [-1, 1] : [i % 28 === 0 ? -1 : 1];

      sides.forEach((side, sIdx) => {
        const p = s.pos.clone().addScaledVector(s.right, side * (this.wallHalfWidth - 0.35));
        const pole = new THREE.Mesh(poleGeo, poleMat);
        pole.position.set(p.x, p.y + 1.8, p.z);
        pole.castShadow = true;
        this.group.add(pole);

        const baseRot = Math.atan2(s.tangent.x, s.tangent.z);
        const flag = new THREE.Mesh(flagGeo, (i + sIdx) % 2 === 0 ? orangeFlagMat : blueFlagMat);
        flag.position.set(p.x, p.y + 3.28, p.z);
        flag.rotation.y = baseRot;
        flag.castShadow = true;
        this.group.add(flag);

        this.flags.push({ mesh: flag, baseRot, phase: i * 0.37 + sIdx * 1.4 });
      });
    }
  }

  buildForestAndRocks() {
    const rand = mulberry32(2026);
    const treePositions = [];
    const minDistFromTrack = this.wallHalfWidth + 4.8;

    // 1) Bosques estratégicos próximos à pista para sombras longas sobre o gelo e neve!
    for (let i = 0; i < this.sampleCount; i += 4) {
      if (treePositions.length >= 105) break;
      const s = this.samples[i];
      const side = rand() > 0.5 ? 1 : -1;
      const dist = minDistFromTrack + 2.5 + rand() * 14.0;
      const x = s.pos.x + s.right.x * side * dist;
      const z = s.pos.z + s.right.z * side * dist;

      if (Math.hypot(x - this.lakeCenter.x, z - this.lakeCenter.y) < this.lakeRadius + 6) continue;
      // Garantir que não invade outro trecho da pista
      let tooClose = false;
      for (let j = 0; j < this.sampleCount; j += 3) {
        const sp = this.samples[j].pos;
        if ((x - sp.x) ** 2 + (z - sp.z) ** 2 < (minDistFromTrack - 0.5) ** 2) {
          tooClose = true;
          break;
        }
      }
      if (tooClose) continue;

      const info = this.getTrackInfoAt(x, z, i);
      const groundY = this.sampleTerrainHeight(x, z);
      const k = THREE.MathUtils.clamp((info.distFromCenter - (this.wallHalfWidth + 4.5)) / 19.5, 0, 1);
      const smooth = k * k * (3 - 2 * k);
      const y = THREE.MathUtils.lerp(info.height - 0.55, groundY, smooth);

      treePositions.push({
        x,
        y,
        z,
        scaleY: 0.9 + rand() * 0.95,
        scaleXZ: 0.8 + rand() * 0.6,
        rot: rand() * Math.PI * 2,
        tiltX: (rand() - 0.5) * 0.08,
        tiltZ: (rand() - 0.5) * 0.08,
        tintIdx: Math.floor(rand() * 4),
      });
    }

    // 2) Floresta distribuída no vale e em volta do lago
    let attempts = 0;
    while (treePositions.length < 220 && attempts < 2200) {
      attempts++;
      const angle = rand() * Math.PI * 2;
      const radius = 22 + rand() * 300;
      const x = 55 + Math.cos(angle) * radius;
      const z = -10 + Math.sin(angle) * radius;

      if (Math.hypot(x - this.lakeCenter.x, z - this.lakeCenter.y) < this.lakeRadius + 6.5) continue;

      let ok = true;
      for (let j = 0; j < this.sampleCount; j += 3) {
        const s = this.samples[j].pos;
        if ((x - s.x) ** 2 + (z - s.z) ** 2 < (minDistFromTrack + 2.0) ** 2) {
          ok = false;
          break;
        }
      }
      if (!ok) continue;

      const info = this.getTrackInfoAt(x, z, -1);
      const groundY = this.sampleTerrainHeight(x, z);
      let y = groundY;
      if (info.distFromCenter < this.wallHalfWidth + 24) {
        const k = THREE.MathUtils.clamp((info.distFromCenter - (this.wallHalfWidth + 4.5)) / 19.5, 0, 1);
        const smooth = k * k * (3 - 2 * k);
        y = THREE.MathUtils.lerp(info.height - 0.55, groundY, smooth);
      }
      treePositions.push({
        x,
        y,
        z,
        scaleY: 0.8 + rand() * 1.25,
        scaleXZ: 0.78 + rand() * 0.75,
        rot: rand() * Math.PI * 2,
        tiltX: (rand() - 0.5) * 0.08,
        tiltZ: (rand() - 0.5) * 0.08,
        tintIdx: Math.floor(rand() * 4),
      });
    }

    const count = treePositions.length;
    const trunkGeo = new THREE.CylinderGeometry(0.24, 0.46, 3.8, 7);

    // 5 camadas orgânicas de galhos esculpidos + neve assentada em cada camada
    const tierDefs = [
      { r: 3.45, h: 3.8, y: 3.5, lobes: 8, seed: 1.1 },
      { r: 2.95, h: 3.4, y: 5.5, lobes: 7, seed: 2.3 },
      { r: 2.35, h: 3.1, y: 7.4, lobes: 7, seed: 3.7 },
      { r: 1.78, h: 2.8, y: 9.2, lobes: 6, seed: 4.9 },
      { r: 1.18, h: 2.6, y: 10.9, lobes: 5, seed: 6.1 },
    ];

    const trunkMat = new THREE.MeshStandardMaterial({
      map: this.barkPBR.map,
      normalMap: this.barkPBR.normalMap,
      roughness: 0.96,
      envMapIntensity: 0.25,
    });
    this.pineMat = new THREE.MeshStandardMaterial({
      map: this.pinePBR.map,
      normalMap: this.pinePBR.normalMap,
      normalScale: new THREE.Vector2(1.1, 1.1),
      roughnessMap: this.pinePBR.roughnessMap,
      roughness: 1.0,
      envMapIntensity: 0.28,
    });
    injectTreeWindSway(this.pineMat, this.windUniforms);

    this.pineSnowMat = new THREE.MeshStandardMaterial({
      color: 0xf0f6fc,
      roughnessMap: this.snowPBR.roughnessMap,
      roughness: 0.92,
      envMapIntensity: 0.35,
    });
    injectTreeWindSway(this.pineSnowMat, this.windUniforms);

    const trunks = new THREE.InstancedMesh(trunkGeo, trunkMat, count);
    trunks.castShadow = true;
    trunks.receiveShadow = true;
    this.group.add(trunks);

    // Mescla as 5 camadas em apenas 1 draw call de folhagem + 1 draw call de neve (~10x menos triângulos!)
    const foliageGeos = [];
    const snowGeos = [];
    tierDefs.forEach((d, tIdx) => {
      const f = createSculptedPineTier(d.r, d.h, 8, Math.max(5, d.lobes - 2), d.seed);
      f.rotateY(tIdx * 0.65);
      f.translate(0, d.y, 0);
      foliageGeos.push(f);

      const sn = createSnowCapTier(d.r, d.h, 8, Math.max(5, d.lobes - 2), d.seed);
      sn.rotateY(tIdx * 0.65);
      sn.translate(0, d.y + d.h * 0.34, 0);
      snowGeos.push(sn);
    });

    const pineFoliageMesh = new THREE.InstancedMesh(mergeSimpleGeometries(foliageGeos), this.pineMat, count);
    pineFoliageMesh.castShadow = true;
    pineFoliageMesh.receiveShadow = true;
    this.group.add(pineFoliageMesh);

    // Neve sobre os galhos não precisa duplicar no shadow map
    const pineSnowMesh = new THREE.InstancedMesh(mergeSimpleGeometries(snowGeos), this.pineSnowMat, count);
    pineSnowMesh.castShadow = false;
    pineSnowMesh.receiveShadow = true;
    this.group.add(pineSnowMesh);

    // Discos suaves de sombra de contato sob cada árvore
    const aoDiscGeo = new THREE.PlaneGeometry(7.2, 7.2);
    aoDiscGeo.rotateX(-Math.PI / 2);
    const aoDiscMat = new THREE.MeshBasicMaterial({
      map: createTreeShadowDiscTexture(),
      transparent: true,
      depthWrite: false,
      polygonOffset: true,
      polygonOffsetFactor: -1,
    });
    this.treeContactShadows = new THREE.InstancedMesh(aoDiscGeo, aoDiscMat, count);
    this.group.add(this.treeContactShadows);
    this.reflectionHiddenMeshes = [...this.reflectiveMeshes, this.treeContactShadows];

    const tints = [
      new THREE.Color(0x9fc2a8), // esmeralda alpino
      new THREE.Color(0x88b0b8), // abeto azulado
      new THREE.Color(0x7ca086), // verde-floresta profundo
      new THREE.Color(0xb0cca4), // pinheiro ensolarado
    ];

    const dummy = new THREE.Object3D();
    treePositions.forEach((p, idx) => {
      const sy = p.scaleY;
      const sxz = p.scaleXZ;

      dummy.position.set(p.x, p.y + 1.4 * sy, p.z);
      dummy.rotation.set(p.tiltX, p.rot, p.tiltZ);
      dummy.scale.set(sxz, sy, sxz);
      dummy.updateMatrix();
      trunks.setMatrixAt(idx, dummy.matrix);

      dummy.position.set(p.x, p.y, p.z);
      dummy.updateMatrix();
      pineFoliageMesh.setMatrixAt(idx, dummy.matrix);
      pineFoliageMesh.setColorAt(idx, tints[p.tintIdx]);
      pineSnowMesh.setMatrixAt(idx, dummy.matrix);

      // Sombra de contato no solo
      dummy.position.set(p.x, p.y + 0.08, p.z);
      dummy.rotation.set(0, 0, 0);
      dummy.scale.set(sxz, 1, sxz);
      dummy.updateMatrix();
      this.treeContactShadows.setMatrixAt(idx, dummy.matrix);
    });

    if (pineFoliageMesh.instanceColor) pineFoliageMesh.instanceColor.needsUpdate = true;

    // Rochas nevadas firmemente cravadas na neve
    const rockGeo = new THREE.DodecahedronGeometry(2.2, 1);
    this.rockMat = new THREE.MeshStandardMaterial({
      color: 0x6f8296,
      normalMap: this.rockPBR.normalMap,
      normalScale: new THREE.Vector2(1.2, 1.2),
      roughnessMap: this.rockPBR.roughnessMap,
      roughness: 1.0,
      aoMap: this.rockPBR.aoMap,
      aoMapIntensity: 0.9,
      envMapIntensity: 0.35,
      flatShading: true,
    });
    const rockCount = 58;
    const rocks = new THREE.InstancedMesh(rockGeo, this.rockMat, rockCount);
    rocks.castShadow = true;
    rocks.receiveShadow = true;

    let rIdx = 0;
    let rAttempts = 0;
    while (rIdx < rockCount && rAttempts < 650) {
      rAttempts++;
      const angle = rand() * Math.PI * 2;
      const radius = 32 + rand() * 260;
      const x = 55 + Math.cos(angle) * radius;
      const z = -10 + Math.sin(angle) * radius;
      if (Math.hypot(x - this.lakeCenter.x, z - this.lakeCenter.y) < this.lakeRadius + 2.5) continue;
      const info = this.getTrackInfoAt(x, z, -1);
      if (info.distFromCenter < this.wallHalfWidth + 8) continue;

      const s = 0.7 + rand() * 1.9;
      const y = this.sampleTerrainHeight(x, z) - s * 0.42; // Enterrada na neve
      dummy.position.set(x, y, z);
      dummy.rotation.set(rand(), rand() * Math.PI, rand());
      dummy.scale.set(s * 1.25, s * 0.72, s);
      dummy.updateMatrix();
      rocks.setMatrixAt(rIdx, dummy.matrix);
      rIdx++;
    }
    rocks.count = rIdx;
    this.group.add(rocks);
  }

  buildMountains() {
    // Cordilheira alpina contínua 360° em 2 anéis sobrepostos (ZERO bases flutuando!)
    const buildRing = (innerR, outerR, segsA, segsR, heightAmp, seed, tintDark) => {
      const positions = [];
      const colors = [];
      const indices = [];

      const rockCol = new THREE.Color(tintDark);
      const snowCol = new THREE.Color(0xf2f7fd);
      const midCol = new THREE.Color(0x9cb4cf);
      const tmp = new THREE.Color();

      for (let ri = 0; ri <= segsR; ri++) {
        const rv = ri / segsR; // 0 interno (enterrado), 0.45..0.65 crista, 1 externo (enterrado)
        const r = THREE.MathUtils.lerp(innerR, outerR, rv);
        const profile = Math.sin(rv * Math.PI); // 0 nas bordas, 1 no pico
        const peakCurve = Math.pow(profile, 0.85);

        for (let ai = 0; ai <= segsA; ai++) {
          const av = ai / segsA;
          const ang = av * Math.PI * 2;
          const x = 55 + Math.cos(ang) * r;
          const z = -10 + Math.sin(ang) * r;

          const n1 = ridgedFbm2D(Math.cos(ang) * 2.2 + seed, Math.sin(ang) * 2.2 - seed, 4, seed * 31 + 17);
          const n2 = fbm2D(Math.cos(ang) * 5.0 - seed, Math.sin(ang) * 5.0 + seed, 3, 2.0, 0.5, seed * 53 + 7);
          const peakH = (0.35 + n1 * 0.95 + n2 * 0.35) * heightAmp * peakCurve;

          // Bordas sempre enterradas em -45 m para nunca flutuar em nenhum ângulo
          const y = ri === 0 || ri === segsR ? -45 : -12 + peakH;
          positions.push(x, y, z);

          // Cor por altitude: base rochosa -> encosta azulada -> cume nevado
          const altNorm = THREE.MathUtils.clamp((y + 5) / (heightAmp * 0.95), 0, 1);
          if (altNorm > 0.56 + (n2 - 0.5) * 0.22) {
            tmp.copy(midCol).lerp(snowCol, THREE.MathUtils.clamp((altNorm - 0.48) * 2.4, 0, 1));
          } else {
            tmp.copy(rockCol).lerp(midCol, THREE.MathUtils.clamp(altNorm * 1.4, 0, 1));
          }
          colors.push(tmp.r, tmp.g, tmp.b);
        }
      }

      const row = segsA + 1;
      for (let ri = 0; ri < segsR; ri++) {
        for (let ai = 0; ai < segsA; ai++) {
          const a = ri * row + ai;
          const b = a + 1;
          const c = (ri + 1) * row + ai;
          const d = c + 1;
          indices.push(a, c, b, b, c, d);
        }
      }

      const geo = new THREE.BufferGeometry();
      geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
      geo.setAttribute('color', new THREE.Float32BufferAttribute(colors, 3));
      geo.setIndex(indices);
      geo.computeVertexNormals();

      const mat = new THREE.MeshStandardMaterial({
        vertexColors: true,
        roughness: 0.9,
        metalness: 0.02,
        envMapIntensity: 0.32,
        flatShading: true,
        side: THREE.DoubleSide,
      });

      const mesh = new THREE.Mesh(geo, mat);
      this.group.add(mesh);
      return mesh;
    };

    // Anel intermediário (vales e cristas próximas)
    buildRing(285, 425, 72, 6, 92, 11, 0x4b6482);
    // Anel distante (picos alpinos imponentes)
    buildRing(390, 560, 84, 6, 175, 29, 0x3f5674);
  }

  buildCheckpoints() {
    const count = 10;
    this.checkpoints = [];
    for (let i = 1; i <= count; i++) {
      const t = (i / (count + 1)) * 0.96 + 0.02;
      this.checkpoints.push(Math.floor(t * this.sampleCount) % this.sampleCount);
    }
  }

  applyGraphicsSettings(settings) {
    const useNormal = Boolean(settings.normalMap && settings.proceduralNoise);
    const useRough = Boolean(settings.roughnessMap);
    const useAO = Boolean(settings.ao);
    const useNoise = Boolean(settings.proceduralNoise);

    const updateMat = (mat, maps, baseRough, normalStr) => {
      if (!mat) return;
      mat.normalMap = useNormal ? maps.normalMap : null;
      if (mat.normalScale) mat.normalScale.set(normalStr, normalStr);
      mat.roughnessMap = useRough ? maps.roughnessMap : null;
      mat.roughness = useRough ? 1.0 : baseRough;
      if (maps.aoMap) {
        mat.aoMap = useAO ? maps.aoMap : null;
      }
      if (maps.map) {
        mat.map = useNoise ? maps.map : null;
        if (!useNoise) mat.color.setHex(mat === this.roadMat ? 0xd0dcea : 0xeaf2fb);
        else mat.color.setHex(0xffffff);
      }
      mat.needsUpdate = true;
    };

    updateMat(this.roadMat, this.roadPBR, 0.72, 1.05);
    updateMat(this.terrainMat, this.snowPBR, 0.88, 0.95);
    updateMat(this.bankMat, this.snowPBR, 0.88, 0.85);
    updateMat(this.rockMat, this.rockPBR, 0.88, 1.2);
    if (this.pineMat) {
      this.pineMat.normalMap = useNormal ? this.pinePBR.normalMap : null;
      this.pineMat.roughnessMap = useRough ? this.pinePBR.roughnessMap : null;
      this.pineMat.roughness = useRough ? 1.0 : 0.88;
      this.pineMat.needsUpdate = true;
    }
    if (this.treeContactShadows) {
      this.treeContactShadows.visible = useAO;
    }

    this.sssUniforms.uSssStrength.value = settings.lightScattering ? 1.0 : 0.0;

    if (this.roadGlazeMesh) {
      this.roadGlazeMesh.visible = Boolean(settings.planarReflection);
    }
  }

  getStartTransform() {
    const idx = (this.sampleCount - 3) % this.sampleCount;
    const s = this.samples[idx];
    const yaw = Math.atan2(s.tangent.x, s.tangent.z);
    return {
      idx,
      position: new THREE.Vector3(s.pos.x, s.pos.y + 0.08, s.pos.z),
      yaw,
      tangent: s.tangent.clone(),
    };
  }

  getTrackInfoAt(x, z, hintIdx = -1) {
    const n = this.sampleCount;
    let bestIdx = 0;
    let bestDistSq = Infinity;

    const checkRange = (start, count) => {
      for (let k = 0; k < count; k++) {
        const i = (start + k + n) % n;
        const p = this.samples[i].pos;
        const dx = x - p.x;
        const dz = z - p.z;
        const dSq = dx * dx + dz * dz;
        if (dSq < bestDistSq) {
          bestDistSq = dSq;
          bestIdx = i;
        }
      }
    };

    if (hintIdx >= 0 && hintIdx < n) {
      checkRange(hintIdx - 18, 37);
      if (bestDistSq > 45 * 45) {
        checkRange(0, n);
      }
    } else {
      checkRange(0, n);
    }

    const s = this.samples[bestIdx];
    const dx = x - s.pos.x;
    const dz = z - s.pos.z;
    const signedOffset = dx * s.right.x + dz * s.right.z;
    const distFromCenter = Math.hypot(dx, dz);

    return {
      idx: bestIdx,
      t: s.t,
      point: s.pos,
      tangent: s.tangent,
      tangent3D: s.tangent3D,
      right: s.right,
      signedOffset,
      distFromCenter,
      height: s.pos.y,
      curvature: s.curvature,
      onRoad: Math.abs(signedOffset) <= this.roadHalfWidth,
    };
  }

  getMinimapPoints(step = 3) {
    const out = [];
    for (let i = 0; i < this.sampleCount; i += step) {
      const p = this.samples[i].pos;
      out.push({ x: p.x, z: p.z });
    }
    return out;
  }
}
