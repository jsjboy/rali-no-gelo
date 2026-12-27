import * as THREE from 'three';

function hash2D(ix, iy, seed = 1337) {
  let n = Math.imul(ix, 374761393) + Math.imul(iy, 668265263) + Math.imul(seed, 1442695041);
  n = (n ^ (n >>> 13)) | 0;
  n = Math.imul(n, 1274126177);
  return ((n ^ (n >>> 16)) >>> 0) / 4294967296;
}

function fade(t) {
  return t * t * t * (t * (t * 6 - 15) + 10);
}

function lerp(a, b, t) {
  return a + (b - a) * t;
}

function clamp01(v) {
  return v < 0 ? 0 : v > 1 ? 1 : v;
}

export function valueNoise2D(x, y, seed = 1337) {
  const ix = Math.floor(x);
  const iy = Math.floor(y);
  const fx = fade(x - ix);
  const fy = fade(y - iy);

  const v00 = hash2D(ix, iy, seed);
  const v10 = hash2D(ix + 1, iy, seed);
  const v01 = hash2D(ix, iy + 1, seed);
  const v11 = hash2D(ix + 1, iy + 1, seed);

  return lerp(lerp(v00, v10, fx), lerp(v01, v11, fx), fy);
}

export function fbm2D(x, y, octaves = 4, lacunarity = 2.0, gain = 0.5, seed = 1337) {
  let sum = 0;
  let amp = 0.5;
  let freq = 1.0;
  let norm = 0;
  for (let i = 0; i < octaves; i++) {
    sum += amp * valueNoise2D(x * freq, y * freq, seed + i * 97);
    norm += amp;
    freq *= lacunarity;
    amp *= gain;
  }
  return norm > 0 ? sum / norm : 0;
}

export function ridgedFbm2D(x, y, octaves = 4, seed = 4242) {
  let sum = 0;
  let amp = 0.5;
  let freq = 1.0;
  let norm = 0;
  for (let i = 0; i < octaves; i++) {
    const n = valueNoise2D(x * freq, y * freq, seed + i * 131);
    const ridge = 1.0 - Math.abs(n * 2.0 - 1.0);
    sum += amp * ridge * ridge;
    norm += amp;
    freq *= 2.05;
    amp *= 0.5;
  }
  return norm > 0 ? sum / norm : 0;
}

export function domainWarp2D(x, y, seed = 777) {
  const qx = fbm2D(x, y, 3, 2.0, 0.5, seed) - 0.5;
  const qy = fbm2D(x + 5.2, y + 1.3, 3, 2.0, 0.5, seed + 53) - 0.5;
  return fbm2D(x + qx * 2.1, y + qy * 2.1, 4, 2.0, 0.5, seed + 199);
}

export function tileableNoise2D(u, v, periodX, periodY = periodX, seed = 1337) {
  const px = Math.max(1, Math.round(periodX));
  const py = Math.max(1, Math.round(periodY));
  const x = ((u % 1) + 1) % 1 * px;
  const y = ((v % 1) + 1) % 1 * py;

  const ix = Math.floor(x);
  const iy = Math.floor(y);
  const fx = fade(x - ix);
  const fy = fade(y - iy);

  const ix0 = ((ix % px) + px) % px;
  const ix1 = (ix0 + 1) % px;
  const iy0 = ((iy % py) + py) % py;
  const iy1 = (iy0 + 1) % py;

  const v00 = hash2D(ix0, iy0, seed);
  const v10 = hash2D(ix1, iy0, seed);
  const v01 = hash2D(ix0, iy1, seed);
  const v11 = hash2D(ix1, iy1, seed);

  return lerp(lerp(v00, v10, fx), lerp(v01, v11, fx), fy);
}

export function tileableFbm2D(u, v, basePeriod, octaves = 4, seed = 1337, periodY = basePeriod) {
  let sum = 0;
  let amp = 0.5;
  let norm = 0;
  let px = basePeriod;
  let py = periodY;
  for (let i = 0; i < octaves; i++) {
    sum += amp * tileableNoise2D(u, v, px, py, seed + i * 79);
    norm += amp;
    px *= 2;
    py *= 2;
    amp *= 0.5;
  }
  return norm > 0 ? sum / norm : 0;
}

export function createGrayscaleTexture(floatArray, width, height, wrapS = THREE.RepeatWrapping, wrapT = THREE.RepeatWrapping) {
  const data = new Uint8Array(width * height * 4);
  for (let i = 0; i < width * height; i++) {
    const val = Math.round(clamp01(floatArray[i]) * 255);
    const idx = i * 4;
    data[idx] = val;
    data[idx + 1] = val;
    data[idx + 2] = val;
    data[idx + 3] = 255;
  }
  const tex = new THREE.DataTexture(data, width, height, THREE.RGBAFormat);
  tex.wrapS = wrapS;
  tex.wrapT = wrapT;
  tex.magFilter = THREE.LinearFilter;
  tex.minFilter = THREE.LinearMipmapLinearFilter;
  tex.generateMipmaps = true;
  tex.colorSpace = THREE.LinearSRGBColorSpace;
  tex.needsUpdate = true;
  return tex;
}

export function createNormalMapFromHeight(
  heightArray,
  width,
  height,
  strength = 2.4,
  wrapS = THREE.RepeatWrapping,
  wrapT = THREE.RepeatWrapping
) {
  const data = new Uint8Array(width * height * 4);

  const sample = (x, y) => {
    const sx = wrapS === THREE.RepeatWrapping ? ((x % width) + width) % width : Math.max(0, Math.min(width - 1, x));
    const sy = wrapT === THREE.RepeatWrapping ? ((y % height) + height) % height : Math.max(0, Math.min(height - 1, y));
    return heightArray[sy * width + sx];
  };

  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      // Filtro de Sobel 3x3 para derivadas suaves
      const tl = sample(x - 1, y - 1);
      const t = sample(x, y - 1);
      const tr = sample(x + 1, y - 1);
      const l = sample(x - 1, y);
      const r = sample(x + 1, y);
      const bl = sample(x - 1, y + 1);
      const b = sample(x, y + 1);
      const br = sample(x + 1, y + 1);

      const dX = (tr + 2 * r + br) - (tl + 2 * l + bl);
      const dY = (bl + 2 * b + br) - (tl + 2 * t + tr);

      let nx = -dX * strength;
      let ny = -dY * strength;
      let nz = 1.0;
      const len = Math.hypot(nx, ny, nz) || 1.0;
      nx /= len;
      ny /= len;
      nz /= len;

      const idx = (y * width + x) * 4;
      data[idx] = Math.round(clamp01(nx * 0.5 + 0.5) * 255);
      data[idx + 1] = Math.round(clamp01(ny * 0.5 + 0.5) * 255);
      data[idx + 2] = Math.round(clamp01(nz * 0.5 + 0.5) * 255);
      data[idx + 3] = 255;
    }
  }

  const tex = new THREE.DataTexture(data, width, height, THREE.RGBAFormat);
  tex.wrapS = wrapS;
  tex.wrapT = wrapT;
  tex.magFilter = THREE.LinearFilter;
  tex.minFilter = THREE.LinearMipmapLinearFilter;
  tex.generateMipmaps = true;
  tex.colorSpace = THREE.LinearSRGBColorSpace;
  tex.needsUpdate = true;
  return tex;
}

export function createRoadPBRMaps(size = 512) {
  const albedo = new Uint8Array(size * size * 4);
  const height = new Float32Array(size * size);
  const roughness = new Float32Array(size * size);
  const ao = new Float32Array(size * size);

  const trackCenters = [0.27, 0.39, 0.61, 0.73];

  for (let y = 0; y < size; y++) {
    const v = y / size;
    for (let x = 0; x < size; x++) {
      const u = x / size;
      const i = y * size + x;

      // Ruído contínuo ao longo da estrada (eixo V periódico)
      const nCoarse = tileableFbm2D(u, v, 6, 4, 101, 6);
      const nFine = tileableFbm2D(u * 2.0, v, 14, 3, 211, 16);
      const groove = tileableFbm2D(u * 3.0, v, 24, 2, 307, 6);

      // Perfil dos trilhos de pneu compactados/gelados
      let trackFactor = 0;
      for (const tc of trackCenters) {
        const d = (u - tc) / 0.056;
        trackFactor = Math.max(trackFactor, Math.exp(-d * d * 2.2));
      }

      // Centro elevado levemente com neve solta
      const centerRidge = Math.exp(-Math.pow((u - 0.5) / 0.095, 2));
      const edgeSnow = Math.pow(Math.max(0, Math.abs(u - 0.5) * 2.0 - 0.72) / 0.28, 1.5);

      const h = clamp01(
        0.56 +
          centerRidge * 0.16 +
          edgeSnow * 0.26 -
          trackFactor * 0.30 +
          (nCoarse - 0.5) * 0.18 +
          (nFine - 0.5) * 0.09 +
          (groove - 0.5) * (trackFactor * 0.12)
      );
      height[i] = h;

      // Rugosidade: trilhos com gelo liso (0.14–0.28) vs neve fofa (0.76–0.94)
      roughness[i] = clamp01(
        lerp(0.76, 0.18, trackFactor) +
          edgeSnow * 0.16 +
          (nCoarse - 0.5) * 0.16 +
          (nFine - 0.5) * 0.08
      );

      // AO mais escuro no fundo dos trilhos e bordas compactadas
      ao[i] = clamp01(0.98 - trackFactor * 0.28 - (1.0 - h) * 0.22);

      // Cor base: neve compactada azul-clara, trilhos gelados mais escuros, faixas laranja nas bordas
      let r = lerp(218, 146, trackFactor) + (nCoarse - 0.5) * 18 + centerRidge * 18 + edgeSnow * 18;
      let g = lerp(230, 168, trackFactor) + (nCoarse - 0.5) * 16 + centerRidge * 16 + edgeSnow * 16;
      let b = lerp(244, 194, trackFactor) + (nCoarse - 0.5) * 14 + centerRidge * 14 + edgeSnow * 14;

      // Marcações laterais laranja-vermelhas intermitentes de rally
      const stripeOn = (v * 8) % 1 < 0.55;
      if (stripeOn && (u < 0.042 || u > 0.958)) {
        r = 232;
        g = 86;
        b = 46;
        roughness[i] = 0.55;
      }

      const idx = i * 4;
      albedo[idx] = Math.round(Math.max(0, Math.min(255, r)));
      albedo[idx + 1] = Math.round(Math.max(0, Math.min(255, g)));
      albedo[idx + 2] = Math.round(Math.max(0, Math.min(255, b)));
      albedo[idx + 3] = 255;
    }
  }

  const map = new THREE.DataTexture(albedo, size, size, THREE.RGBAFormat);
  map.wrapS = THREE.ClampToEdgeWrapping;
  map.wrapT = THREE.RepeatWrapping;
  map.magFilter = THREE.LinearFilter;
  map.minFilter = THREE.LinearMipmapLinearFilter;
  map.generateMipmaps = true;
  map.anisotropy = 8;
  map.colorSpace = THREE.SRGBColorSpace;
  map.needsUpdate = true;

  const normalMap = createNormalMapFromHeight(height, size, size, 3.1, THREE.ClampToEdgeWrapping, THREE.RepeatWrapping);
  const roughnessMap = createGrayscaleTexture(roughness, size, size, THREE.ClampToEdgeWrapping, THREE.RepeatWrapping);
  const aoMap = createGrayscaleTexture(ao, size, size, THREE.ClampToEdgeWrapping, THREE.RepeatWrapping);

  return { map, normalMap, roughnessMap, aoMap };
}

export function createSnowPBRMaps(size = 512) {
  const albedo = new Uint8Array(size * size * 4);
  const height = new Float32Array(size * size);
  const roughness = new Float32Array(size * size);
  const ao = new Float32Array(size * size);

  for (let y = 0; y < size; y++) {
    const v = y / size;
    for (let x = 0; x < size; x++) {
      const u = x / size;
      const i = y * size + x;

      // Ondulações de vento sastrugi + micro-cristais
      const windWave = Math.sin((u * 3.0 + v * 1.0) * Math.PI * 2 + tileableFbm2D(u, v, 4, 3, 501) * 3.2) * 0.5 + 0.5;
      const nMed = tileableFbm2D(u, v, 6, 4, 613);
      const nFine = tileableFbm2D(u, v, 20, 3, 733);
      const sparkle = hash2D(x, y, 991) > 0.992 ? 1.0 : 0.0;

      const h = clamp01(0.32 + windWave * 0.28 + nMed * 0.28 + nFine * 0.12);
      height[i] = h;

      // Crostas geladas mais reflexivas nos topos varridos pelo vento
      const iceCrust = Math.max(0, (windWave * 0.6 + nMed * 0.4) - 0.48) * 1.8;
      roughness[i] = clamp01(0.84 - iceCrust * 0.42 - sparkle * 0.55 + (nFine - 0.5) * 0.1);
      ao[i] = clamp01(0.76 + h * 0.24);

      const shade = 216 + h * 34;
      const idx = i * 4;
      albedo[idx] = Math.round(Math.min(255, shade + sparkle * 30));
      albedo[idx + 1] = Math.round(Math.min(255, shade + 6 + sparkle * 30));
      albedo[idx + 2] = Math.round(Math.min(255, shade + 18 + sparkle * 25));
      albedo[idx + 3] = 255;
    }
  }

  const map = new THREE.DataTexture(albedo, size, size, THREE.RGBAFormat);
  map.wrapS = THREE.RepeatWrapping;
  map.wrapT = THREE.RepeatWrapping;
  map.repeat.set(22, 22);
  map.magFilter = THREE.LinearFilter;
  map.minFilter = THREE.LinearMipmapLinearFilter;
  map.generateMipmaps = true;
  map.colorSpace = THREE.SRGBColorSpace;
  map.needsUpdate = true;

  const normalMap = createNormalMapFromHeight(height, size, size, 2.5);
  normalMap.repeat.set(22, 22);
  const roughnessMap = createGrayscaleTexture(roughness, size, size);
  roughnessMap.repeat.set(22, 22);
  const aoMap = createGrayscaleTexture(ao, size, size);
  aoMap.repeat.set(22, 22);

  return { map, normalMap, roughnessMap, aoMap };
}

export function createRockPBRMaps(size = 256) {
  const height = new Float32Array(size * size);
  const roughness = new Float32Array(size * size);
  const ao = new Float32Array(size * size);

  for (let y = 0; y < size; y++) {
    const v = y / size;
    for (let x = 0; x < size; x++) {
      const u = x / size;
      const i = y * size + x;
      const base = tileableFbm2D(u, v, 5, 4, 821);
      const cracks = 1.0 - Math.abs(tileableFbm2D(u, v, 10, 3, 919) * 2.0 - 1.0);
      const h = clamp01(base * 0.72 + cracks * 0.28);
      height[i] = h;
      roughness[i] = clamp01(0.68 + (1.0 - h) * 0.28);
      ao[i] = clamp01(0.55 + h * 0.45);
    }
  }

  return {
    normalMap: createNormalMapFromHeight(height, size, size, 3.6),
    roughnessMap: createGrayscaleTexture(roughness, size, size),
    aoMap: createGrayscaleTexture(ao, size, size),
  };
}

export function createIceNormalMap(size = 256) {
  const height = new Float32Array(size * size);

  for (let y = 0; y < size; y++) {
    const v = y / size;
    for (let x = 0; x < size; x++) {
      const u = x / size;
      const i = y * size + x;
      const ripple = tileableFbm2D(u, v, 4, 4, 1117);
      const fractureRaw = tileableFbm2D(u, v, 8, 3, 1277);
      const fracture = Math.pow(1.0 - Math.abs(fractureRaw * 2.0 - 1.0), 8.0);
      height[i] = clamp01(ripple * 0.65 - fracture * 0.45 + 0.25);
    }
  }

  const normalMap = createNormalMapFromHeight(height, size, size, 1.55);
  normalMap.repeat.set(3, 3);
  return normalMap;
}

export function createCarMicroRoughnessMap(size = 256) {
  const roughness = new Float32Array(size * size);
  for (let y = 0; y < size; y++) {
    const v = y / size;
    for (let x = 0; x < size; x++) {
      const u = x / size;
      const i = y * size + x;
      // Pintura automotiva lustrosa com micro-sujeira de neve perto das bordas
      const speck = tileableFbm2D(u, v, 8, 3, 1451);
      const frost = Math.max(0, speck - 0.68) * 1.4;
      roughness[i] = clamp01(0.16 + frost * 0.36);
    }
  }
  return createGrayscaleTexture(roughness, size, size);
}

export function createPineFoliagePBRMaps(size = 256) {
  const albedo = new Uint8Array(size * size * 4);
  const height = new Float32Array(size * size);
  const roughness = new Float32Array(size * size);

  for (let y = 0; y < size; y++) {
    const v = y / size;
    for (let x = 0; x < size; x++) {
      const u = x / size;
      const i = y * size + x;

      // Agulhas de pinheiro alongadas radial/verticalmente + variação orgânica
      const needles = tileableFbm2D(u * 2.5, v * 0.9, 12, 4, 2111, 8);
      const clumps = tileableFbm2D(u, v, 6, 3, 2237);
      const fine = hash2D(x, y, 2347);
      const h = clamp01(needles * 0.55 + clumps * 0.32 + fine * 0.13);
      height[i] = h;

      // Salpicos leves de geada nas pontas superiores
      const frost = Math.max(0, (h - 0.66) * 2.2) * (0.45 + v * 0.55);
      roughness[i] = clamp01(lerp(0.86, 0.38, frost) + (fine - 0.5) * 0.08);

      const baseR = lerp(22, 54, h) + frost * 165;
      const baseG = lerp(52, 108, h) + frost * 145;
      const baseB = lerp(38, 76, h) + frost * 168;

      const idx = i * 4;
      albedo[idx] = Math.round(Math.max(0, Math.min(255, baseR)));
      albedo[idx + 1] = Math.round(Math.max(0, Math.min(255, baseG)));
      albedo[idx + 2] = Math.round(Math.max(0, Math.min(255, baseB)));
      albedo[idx + 3] = 255;
    }
  }

  const map = new THREE.DataTexture(albedo, size, size, THREE.RGBAFormat);
  map.wrapS = THREE.RepeatWrapping;
  map.wrapT = THREE.RepeatWrapping;
  map.repeat.set(2, 2);
  map.magFilter = THREE.LinearFilter;
  map.minFilter = THREE.LinearMipmapLinearFilter;
  map.generateMipmaps = true;
  map.colorSpace = THREE.SRGBColorSpace;
  map.needsUpdate = true;

  const normalMap = createNormalMapFromHeight(height, size, size, 3.2);
  normalMap.repeat.set(2, 2);
  const roughnessMap = createGrayscaleTexture(roughness, size, size);
  roughnessMap.repeat.set(2, 2);

  return { map, normalMap, roughnessMap };
}

export function createBarkPBRMaps(size = 128) {
  const albedo = new Uint8Array(size * size * 4);
  const height = new Float32Array(size * size);

  for (let y = 0; y < size; y++) {
    const v = y / size;
    for (let x = 0; x < size; x++) {
      const u = x / size;
      const i = y * size + x;
      const ridge = tileableFbm2D(u * 2.0, v * 0.45, 10, 4, 3119, 4);
      const cracks = 1.0 - Math.abs(tileableFbm2D(u * 3.0, v * 0.6, 14, 2, 3253, 4) * 2.0 - 1.0);
      const h = clamp01(ridge * 0.62 + cracks * 0.38);
      height[i] = h;

      const idx = i * 4;
      albedo[idx] = Math.round(lerp(52, 104, h));
      albedo[idx + 1] = Math.round(lerp(36, 72, h));
      albedo[idx + 2] = Math.round(lerp(28, 56, h));
      albedo[idx + 3] = 255;
    }
  }

  const map = new THREE.DataTexture(albedo, size, size, THREE.RGBAFormat);
  map.wrapS = THREE.RepeatWrapping;
  map.wrapT = THREE.RepeatWrapping;
  map.magFilter = THREE.LinearFilter;
  map.minFilter = THREE.LinearMipmapLinearFilter;
  map.generateMipmaps = true;
  map.colorSpace = THREE.SRGBColorSpace;
  map.needsUpdate = true;

  const normalMap = createNormalMapFromHeight(height, size, size, 3.8);
  return { map, normalMap };
}

export function createSoftTrackMarkTexture(width = 64, height = 128) {
  const data = new Uint8Array(width * height * 4);
  for (let y = 0; y < height; y++) {
    const v = y / (height - 1);
    const lenFade = Math.sin(v * Math.PI);
    const smoothLen = Math.pow(Math.max(0, lenFade), 0.7);
    for (let x = 0; x < width; x++) {
      const u = (x / (width - 1)) * 2.0 - 1.0;
      const edgeFade = Math.max(0, 1.0 - u * u);
      const tread = 0.78 + 0.22 * Math.sin(v * Math.PI * 12 + Math.abs(u) * 3.0);
      const alpha = clamp01(edgeFade * smoothLen * tread);
      const idx = (y * width + x) * 4;
      data[idx] = 88;
      data[idx + 1] = 118;
      data[idx + 2] = 152;
      data[idx + 3] = Math.round(alpha * 255);
    }
  }
  const tex = new THREE.DataTexture(data, width, height, THREE.RGBAFormat);
  tex.wrapS = THREE.ClampToEdgeWrapping;
  tex.wrapT = THREE.ClampToEdgeWrapping;
  tex.magFilter = THREE.LinearFilter;
  tex.minFilter = THREE.LinearMipmapLinearFilter;
  tex.generateMipmaps = true;
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.needsUpdate = true;
  return tex;
}

export function createCarLiveryTexture(size = 512) {
  const data = new Uint8Array(size * size * 4);
  for (let y = 0; y < size; y++) {
    const v = y / size;
    for (let x = 0; x < size; x++) {
      const u = x / size;
      // Base metálica azul-cobalto WRC
      let r = 12;
      let g = 62;
      let b = 152;

      // Faixa diagonal branca principal
      const diag = u + v * 0.55;
      if (diag > 0.62 && diag < 0.76) {
        r = 242;
        g = 248;
        b = 255;
      } else if (diag > 0.76 && diag < 0.84) {
        // Faixa laranja racing
        r = 255;
        g = 87;
        b = 34;
      } else if (diag > 0.56 && diag < 0.62) {
        // Acento azul-gelo
        r = 56;
        g = 189;
        b = 248;
      }

      // Micro granulação metálica sutil
      const flake = (hash2D(x, y, 5051) - 0.5) * 10;
      const idx = (y * size + x) * 4;
      data[idx] = Math.round(Math.max(0, Math.min(255, r + flake)));
      data[idx + 1] = Math.round(Math.max(0, Math.min(255, g + flake)));
      data[idx + 2] = Math.round(Math.max(0, Math.min(255, b + flake)));
      data[idx + 3] = 255;
    }
  }
  const tex = new THREE.DataTexture(data, size, size, THREE.RGBAFormat);
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.magFilter = THREE.LinearFilter;
  tex.minFilter = THREE.LinearMipmapLinearFilter;
  tex.generateMipmaps = true;
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.needsUpdate = true;
  return tex;
}
