import * as THREE from 'three';
import { fbm2D } from './noise.js';

function evalAtmosphericColor(dx, dy, dz, sunDir) {
  const cosTheta = dx * sunDir.x + dy * sunDir.y + dz * sunDir.z;
  const zenith = Math.max(0.0, dy);
  const horizonFactor = Math.pow(1.0 - zenith, 3.0);

  // Zênite azul-cobalto profundo -> horizonte cristalino
  let r = 0.05 + horizonFactor * 0.50;
  let g = 0.19 + horizonFactor * 0.53;
  let b = 0.56 + horizonFactor * 0.42;

  // Dispersão de Mie (halo dourado solar) + leve alpenglow no lado oposto
  const mie = Math.pow(Math.max(0.0, cosTheta), 10.0) * 0.58 + Math.pow(Math.max(0.0, cosTheta), 72.0) * 2.2;
  const sunDisc = Math.pow(Math.max(0.0, cosTheta), 1100.0) * 12.0;
  const horizonWarm = Math.exp(-Math.abs(dy - 0.04) * 7.2) * Math.max(0.0, cosTheta * 0.5 + 0.5) * 0.52;
  const antiSun = Math.exp(-Math.abs(dy - 0.05) * 6.0) * Math.max(0.0, -cosTheta * 0.5 + 0.5) * 0.18;

  r += mie * 1.06 + horizonWarm * 1.05 + antiSun * 0.92 + sunDisc * 1.1;
  g += mie * 0.86 + horizonWarm * 0.72 + antiSun * 0.62 + sunDisc * 0.96;
  b += mie * 0.58 + horizonWarm * 0.46 + antiSun * 0.78 + sunDisc * 0.78;

  // Duas camadas de nuvens procedurais (cumulus baixos + cirros altos)
  if (dy > 0.02) {
    const cu = dx / (dy + 0.22) * 1.45;
    const cv = dz / (dy + 0.22) * 1.45;
    const cLow = fbm2D(cu + 3.4, cv - 1.9, 4, 2.08, 0.52, 907);
    const lowMask = Math.max(0.0, (cLow - 0.50) / 0.30) * Math.min(1.0, (dy - 0.02) * 3.8);
    const cLight = 0.68 + Math.max(0.0, cosTheta) * 0.85;
    r = r * (1.0 - lowMask * 0.7) + cLight * 0.98 * lowMask * 0.7;
    g = g * (1.0 - lowMask * 0.7) + cLight * 0.96 * lowMask * 0.7;
    b = b * (1.0 - lowMask * 0.7) + cLight * 1.02 * lowMask * 0.7;

    const cHigh = fbm2D(cu * 2.2 - 5.1, cv * 1.5 + 2.7, 3, 2.1, 0.5, 1301);
    const highMask = Math.max(0.0, (cHigh - 0.56) / 0.28) * Math.min(1.0, (dy - 0.08) * 3.0);
    r += highMask * 0.22;
    g += highMask * 0.23;
    b += highMask * 0.26;
  } else {
    // Hemisfério inferior: rebote luminoso azulado da neve alpina
    const t = Math.min(1.0, -dy * 2.8);
    r = r * (1.0 - t) + 0.28 * t;
    g = g * (1.0 - t) + 0.40 * t;
    b = b * (1.0 - t) + 0.58 * t;
  }

  return [Math.max(0, r), Math.max(0, g), Math.max(0, b)];
}

export function createAlpineHDRI(renderer, sunDir) {
  const width = 512;
  const height = 256;
  const data = new Uint16Array(width * height * 4);
  const toHalf = THREE.DataUtils.toHalfFloat;

  for (let y = 0; y < height; y++) {
    const v = (y + 0.5) / height;
    const phi = (v - 0.5) * Math.PI;
    const cosPhi = Math.cos(phi);
    const dy = Math.sin(phi);

    for (let x = 0; x < width; x++) {
      const u = (x + 0.5) / width;
      const theta = u * Math.PI * 2.0;
      const dx = Math.cos(theta) * cosPhi;
      const dz = Math.sin(theta) * cosPhi;

      const [r, g, b] = evalAtmosphericColor(dx, dy, dz, sunDir);
      const idx = (y * width + x) * 4;
      data[idx] = toHalf(Math.min(60000, r));
      data[idx + 1] = toHalf(Math.min(60000, g));
      data[idx + 2] = toHalf(Math.min(60000, b));
      data[idx + 3] = toHalf(1.0);
    }
  }

  const hdrTex = new THREE.DataTexture(data, width, height, THREE.RGBAFormat, THREE.HalfFloatType);
  hdrTex.mapping = THREE.EquirectangularReflectionMapping;
  hdrTex.colorSpace = THREE.LinearSRGBColorSpace;
  hdrTex.magFilter = THREE.LinearFilter;
  hdrTex.minFilter = THREE.LinearFilter;
  hdrTex.needsUpdate = true;

  const pmrem = new THREE.PMREMGenerator(renderer);
  pmrem.compileEquirectangularShader();
  const envRT = pmrem.fromEquirectangular(hdrTex);
  pmrem.dispose();

  return {
    envMap: envRT.texture,
    hdrTex,
    dispose() {
      envRT.dispose();
      hdrTex.dispose();
    },
  };
}

export function createAtmosphericSkyDome(sunDir) {
  const uniforms = {
    uSunDir: { value: sunDir.clone().normalize() },
    uTime: { value: 0 },
    uEnableScattering: { value: 1.0 },
    uEnableHDRI: { value: 1.0 },
  };

  const mat = new THREE.ShaderMaterial({
    uniforms,
    side: THREE.BackSide,
    depthWrite: false,
    fog: false,
    vertexShader: /* glsl */ `
      varying vec3 vWorldDir;
      void main() {
        vec4 worldPos = modelMatrix * vec4(position, 1.0);
        vWorldDir = normalize(position);
        gl_Position = projectionMatrix * viewMatrix * worldPos;
      }
    `,
    fragmentShader: /* glsl */ `
      uniform vec3 uSunDir;
      uniform float uTime;
      uniform float uEnableScattering;
      uniform float uEnableHDRI;
      varying vec3 vWorldDir;

      float hash21(vec2 p) {
        p = fract(p * vec2(123.34, 456.21));
        p += dot(p, p + 45.32);
        return fract(p.x * p.y);
      }

      float vnoise(vec2 p) {
        vec2 i = floor(p);
        vec2 f = fract(p);
        f = f * f * (3.0 - 2.0 * f);
        float a = hash21(i);
        float b = hash21(i + vec2(1.0, 0.0));
        float c = hash21(i + vec2(0.0, 1.0));
        float d = hash21(i + vec2(1.0, 1.0));
        return mix(mix(a, b, f.x), mix(c, d, f.x), f.y);
      }

      float fbm(vec2 p) {
        float s = 0.0;
        float a = 0.5;
        for (int i = 0; i < 4; i++) {
          s += a * vnoise(p);
          p = p * 2.05 + vec2(7.1, 3.4);
          a *= 0.5;
        }
        return s;
      }

      void main() {
        vec3 dir = normalize(vWorldDir);
        vec3 sunN = normalize(uSunDir);
        float zenith = clamp(dir.y, 0.0, 1.0);
        float horizon = pow(1.0 - zenith, 3.0);
        float cosTheta = dot(dir, sunN);

        // Céu neutro fallback
        vec3 flatSky = mix(vec3(0.62, 0.75, 0.88), vec3(0.24, 0.44, 0.72), zenith);

        // Dispersão Rayleigh alpina (zênite cobalto -> horizonte cristalino)
        vec3 rayleigh = mix(
          vec3(0.05, 0.19, 0.56),
          vec3(0.56, 0.74, 0.96),
          horizon
        );
        vec3 sky = mix(flatSky, rayleigh, uEnableHDRI);

        // Dispersão de Mie + alpenglow rosado sutil no horizonte oposto
        float g = 0.78;
        float miePhase = (1.0 - g * g) / pow(max(0.1, 1.0 + g * g - 2.0 * g * cosTheta), 1.5);
        vec3 mieColor = vec3(1.0, 0.80, 0.54) * (miePhase * 0.11 + pow(max(0.0, cosTheta), 16.0) * 0.34);
        float horizonWarm = exp(-abs(dir.y - 0.03) * 8.0) * max(0.0, cosTheta * 0.5 + 0.5);
        float alpenglow = exp(-abs(dir.y - 0.05) * 6.5) * max(0.0, -cosTheta * 0.5 + 0.5);
        sky += (mieColor + vec3(1.0, 0.72, 0.46) * horizonWarm * 0.44 + vec3(0.86, 0.62, 0.82) * alpenglow * 0.16) * uEnableScattering;

        // Nuvens em 2 camadas (cumulus baixos com sombra direcional + cirros altos)
        if (dir.y > 0.015) {
          vec2 uvLow = dir.xz / (dir.y + 0.20) * 1.35 + vec2(uTime * 0.008, uTime * 0.003);
          float nLow = fbm(uvLow);
          float nShade = fbm(uvLow + sunN.xz * 0.18);
          float lowMask = smoothstep(0.45, 0.78, nLow) * smoothstep(0.015, 0.19, dir.y);
          float lit = clamp(0.48 + (nLow - nShade) * 2.4 + pow(max(0.0, cosTheta), 5.0) * 0.65, 0.25, 1.35);
          vec3 cloudDark = vec3(0.46, 0.56, 0.72);
          vec3 cloudBright = mix(vec3(0.95, 0.96, 1.0), vec3(1.16, 0.98, 0.80), max(0.0, cosTheta) * uEnableScattering);
          vec3 cloudLow = mix(cloudDark, cloudBright, clamp(lit, 0.0, 1.0));
          sky = mix(sky, cloudLow, lowMask * 0.72);

          // Cirros altos leves
          vec2 uvHigh = dir.xz / (dir.y + 0.30) * 2.8 + vec2(uTime * 0.016, -uTime * 0.004);
          float nHigh = fbm(uvHigh * vec2(1.6, 0.75));
          float highMask = smoothstep(0.56, 0.86, nHigh) * smoothstep(0.08, 0.34, dir.y);
          sky = mix(sky, vec3(0.96, 0.97, 1.04) * (0.9 + max(0.0, cosTheta) * 0.25), highMask * 0.34);
        }

        // Disco solar HDR equilibrado (para God Rays e Bloom sem lavar a cena)
        float sunGlow = smoothstep(0.9960, 0.9993, cosTheta);
        float sunCore = smoothstep(0.9992, 0.99985, cosTheta);
        float sunBoost = mix(1.2, 6.2, uEnableHDRI);
        sky += vec3(1.0, 0.92, 0.76) * (sunGlow * 1.45 + sunCore * sunBoost);

        if (dir.y < 0.0) {
          float bt = clamp(-dir.y * 4.0, 0.0, 1.0);
          sky = mix(sky, vec3(0.36, 0.48, 0.64), bt);
        }

        gl_FragColor = vec4(sky, 1.0);
      }
    `,
  });

  const mesh = new THREE.Mesh(new THREE.SphereGeometry(620, 32, 20), mat);
  mesh.frustumCulled = false;
  return { mesh, uniforms };
}
