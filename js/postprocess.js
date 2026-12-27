import * as THREE from 'three';

const FULLSCREEN_VERT = /* glsl */ `
  varying vec2 vUv;
  void main() {
    vUv = uv;
    gl_Position = vec4(position.xy, 0.0, 1.0);
  }
`;

export class RallyPostProcessor {
  constructor(renderer, scene, camera) {
    this.renderer = renderer;
    this.scene = scene;
    this.camera = camera;

    this.isWebGL2 = Boolean(renderer.capabilities?.isWebGL2);
    const canRenderHalfFloat =
      this.isWebGL2 &&
      Boolean(
        renderer.extensions?.get('EXT_color_buffer_float') ||
          renderer.extensions?.get('EXT_color_buffer_half_float')
      );
    this.texType = canRenderHalfFloat ? THREE.HalfFloatType : THREE.UnsignedByteType;

    this.settings = {
      ao: true,
      lightScattering: true,
      volumetricLight: true,
      motionBlur: true,
      bloom: true,
      colorGrading: true,
    };

    const size = new THREE.Vector2();
    renderer.getSize(size);
    this.width = Math.max(1, Math.floor(size.x * renderer.getPixelRatio()));
    this.height = Math.max(1, Math.floor(size.y * renderer.getPixelRatio()));

    this.prevViewProj = new THREE.Matrix4();
    this.currViewProj = new THREE.Matrix4();
    this.invViewProj = new THREE.Matrix4();
    this.invProj = new THREE.Matrix4();
    this.hasPrevFrame = false;

    this._sunWorld = new THREE.Vector3();
    this._sunClip = new THREE.Vector4();
    this._camDir = new THREE.Vector3();

    this.quadScene = new THREE.Scene();
    this.quadCamera = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1);
    this.quadGeo = new THREE.PlaneGeometry(2, 2);
    this.quadMesh = new THREE.Mesh(this.quadGeo, null);
    this.quadMesh.frustumCulled = false;
    this.quadScene.add(this.quadMesh);

    this.createRenderTargets();
    this.createMaterials();
  }

  createRenderTargets() {
    const w = this.width;
    const h = this.height;
    const halfW = Math.max(1, Math.floor(w / 2));
    const halfH = Math.max(1, Math.floor(h / 2));
    const qtrW = Math.max(1, Math.floor(w / 4));
    const qtrH = Math.max(1, Math.floor(h / 4));

    const depthTexture = new THREE.DepthTexture(w, h);
    depthTexture.type = this.isWebGL2 ? THREE.UnsignedIntType : THREE.UnsignedShortType;
    depthTexture.minFilter = THREE.NearestFilter;
    depthTexture.magFilter = THREE.NearestFilter;

    this.sceneRT = new THREE.WebGLRenderTarget(w, h, {
      minFilter: THREE.LinearFilter,
      magFilter: THREE.LinearFilter,
      type: this.texType,
      depthBuffer: true,
      stencilBuffer: false,
      depthTexture,
    });

    this.fxRT = new THREE.WebGLRenderTarget(halfW, halfH, {
      minFilter: THREE.LinearFilter,
      magFilter: THREE.LinearFilter,
      type: THREE.UnsignedByteType,
      depthBuffer: false,
    });

    this.fxBlurRT = new THREE.WebGLRenderTarget(halfW, halfH, {
      minFilter: THREE.LinearFilter,
      magFilter: THREE.LinearFilter,
      type: THREE.UnsignedByteType,
      depthBuffer: false,
    });

    this.bloomRT1 = new THREE.WebGLRenderTarget(qtrW, qtrH, {
      minFilter: THREE.LinearFilter,
      magFilter: THREE.LinearFilter,
      type: this.texType,
      depthBuffer: false,
    });

    this.bloomRT2 = new THREE.WebGLRenderTarget(qtrW, qtrH, {
      minFilter: THREE.LinearFilter,
      magFilter: THREE.LinearFilter,
      type: this.texType,
      depthBuffer: false,
    });
  }

  createMaterials() {
    // 1) SSAO (canal R) + God Rays (canal G)
    this.fxMat = new THREE.ShaderMaterial({
      uniforms: {
        tDepth: { value: this.sceneRT.depthTexture },
        uInvProj: { value: this.invProj },
        uResolution: { value: new THREE.Vector2(this.fxRT.width, this.fxRT.height) },
        uCameraNear: { value: this.camera.near },
        uCameraFar: { value: this.camera.far },
        uSunScreenPos: { value: new THREE.Vector2(0.5, 0.7) },
        uSunVisible: { value: 0.0 },
        uEnableAO: { value: 1.0 },
        uEnableGodRays: { value: 1.0 },
      },
      depthTest: false,
      depthWrite: false,
      vertexShader: FULLSCREEN_VERT,
      fragmentShader: /* glsl */ `
        uniform sampler2D tDepth;
        uniform mat4 uInvProj;
        uniform vec2 uResolution;
        uniform float uCameraNear;
        uniform float uCameraFar;
        uniform vec2 uSunScreenPos;
        uniform float uSunVisible;
        uniform float uEnableAO;
        uniform float uEnableGodRays;

        varying vec2 vUv;

        float linearizeDepth(float d) {
          float z = d * 2.0 - 1.0;
          return (2.0 * uCameraNear * uCameraFar) / (uCameraFar + uCameraNear - z * (uCameraFar - uCameraNear));
        }

        vec3 getViewPos(vec2 uv, float depth) {
          vec4 ndc = vec4(uv * 2.0 - 1.0, depth * 2.0 - 1.0, 1.0);
          vec4 vp = uInvProj * ndc;
          return vp.xyz / max(0.0001, vp.w);
        }

        float hash12(vec2 p) {
          vec3 p3 = fract(vec3(p.xyx) * 0.1031);
          p3 += dot(p3, p3.yzx + 33.33);
          return fract((p3.x + p3.y) * p3.z);
        }

        void main() {
          float rawDepth = texture2D(tDepth, vUv).r;
          float linDepth = linearizeDepth(rawDepth);

          // SSAO em espaço de tela (12 amostras em disco rotacionado)
          float ao = 1.0;
          if (uEnableAO > 0.5 && rawDepth < 0.999) {
            vec3 pos = getViewPos(vUv, rawDepth);
            vec2 texel = 1.0 / uResolution;
            float dxD = texture2D(tDepth, vUv + vec2(texel.x, 0.0)).r;
            float dyD = texture2D(tDepth, vUv + vec2(0.0, texel.y)).r;
            vec3 px = getViewPos(vUv + vec2(texel.x, 0.0), dxD) - pos;
            vec3 py = getViewPos(vUv + vec2(0.0, texel.y), dyD) - pos;
            vec3 normal = normalize(cross(px, py));

            float rot = hash12(vUv * uResolution) * 6.2831853;
            float radius = clamp(1.35 / max(1.5, linDepth), 0.006, 0.036);
            float occ = 0.0;

            for (int i = 0; i < 12; i++) {
              float fi = float(i);
              float ang = rot + fi * 2.3999632; // ângulo dourado
              float r = radius * sqrt((fi + 0.5) / 12.0);
              vec2 suv = clamp(vUv + vec2(cos(ang), sin(ang)) * r, 0.002, 0.998);
              float sd = texture2D(tDepth, suv).r;
              vec3 spos = getViewPos(suv, sd);
              vec3 diff = spos - pos;
              float dist = length(diff);
              if (dist > 0.01 && dist < 4.8) {
                float dotN = max(0.0, dot(normal, diff / dist) - 0.12);
                float rangeCheck = smoothstep(0.0, 1.0, 1.8 / max(0.2, dist));
                occ += dotN * rangeCheck;
              }
            }
            ao = clamp(1.0 - (occ / 12.0) * 1.45, 0.35, 1.0);
          }

          // Volumetric Light Scattering (God Rays)
          float rays = 0.0;
          if (uEnableGodRays > 0.5 && uSunVisible > 0.01) {
            vec2 delta = (vUv - uSunScreenPos) * (0.92 / 24.0);
            vec2 ruv = vUv;
            float illum = 1.0;
            float jitter = hash12(vUv * uResolution + 13.7);
            ruv -= delta * jitter;
            for (int i = 0; i < 24; i++) {
              ruv -= delta;
              vec2 cuv = clamp(ruv, 0.001, 0.999);
              float d = texture2D(tDepth, cuv).r;
              float sky = step(0.9992, d);
              rays += sky * illum * 0.055;
              illum *= 0.94;
            }
            float distToSun = length((vUv - uSunScreenPos) * vec2(uResolution.x / max(1.0, uResolution.y), 1.0));
            float radialFade = exp(-distToSun * 1.55);
            rays = clamp(rays * radialFade * uSunVisible, 0.0, 1.0);
          }

          gl_FragColor = vec4(ao, rays, rawDepth, 1.0);
        }
      `,
    });

    // 2) Blur bilateral suave para SSAO + God Rays
    this.fxBlurMat = new THREE.ShaderMaterial({
      uniforms: {
        tFx: { value: this.fxRT.texture },
        uTexel: { value: new THREE.Vector2(1 / this.fxRT.width, 1 / this.fxRT.height) },
      },
      depthTest: false,
      depthWrite: false,
      vertexShader: FULLSCREEN_VERT,
      fragmentShader: /* glsl */ `
        uniform sampler2D tFx;
        uniform vec2 uTexel;
        varying vec2 vUv;

        void main() {
          vec4 center = texture2D(tFx, vUv);
          float sumAO = center.r * 2.0;
          float sumRays = center.g * 2.0;
          float sumW = 2.0;
          float cDepth = center.b;

          for (int y = -2; y <= 2; y++) {
            for (int x = -2; x <= 2; x++) {
              if (x == 0 && y == 0) continue;
              vec2 off = vec2(float(x), float(y)) * uTexel * 1.5;
              vec4 s = texture2D(tFx, clamp(vUv + off, 0.001, 0.999));
              float dw = exp(-abs(s.b - cDepth) * 900.0);
              float sw = exp(-float(x * x + y * y) * 0.22);
              float w = dw * sw;
              sumAO += s.r * w;
              sumRays += s.g * sw;
              sumW += w;
            }
          }
          // Normalizar god rays pelo peso espacial simples (25 taps)
          gl_FragColor = vec4(sumAO / sumW, clamp(sumRays / 14.5, 0.0, 1.0), cDepth, 1.0);
        }
      `,
    });

    // 3) Extração de brilho HDR (Bloom)
    this.bloomExtractMat = new THREE.ShaderMaterial({
      uniforms: {
        tColor: { value: this.sceneRT.texture },
        uThreshold: { value: 1.18 },
      },
      depthTest: false,
      depthWrite: false,
      vertexShader: FULLSCREEN_VERT,
      fragmentShader: /* glsl */ `
        uniform sampler2D tColor;
        uniform float uThreshold;
        varying vec2 vUv;

        void main() {
          vec3 col = texture2D(tColor, vUv).rgb;
          float luma = dot(col, vec3(0.2126, 0.7152, 0.0722));
          float soft = smoothstep(uThreshold - 0.18, uThreshold + 0.45, luma);
          vec3 bright = col * soft;
          gl_FragColor = vec4(min(bright, vec3(8.0)), 1.0);
        }
      `,
    });

    // 4) Blur gaussiano separável para Bloom
    this.bloomBlurMat = new THREE.ShaderMaterial({
      uniforms: {
        tInput: { value: null },
        uDir: { value: new THREE.Vector2(1, 0) },
      },
      depthTest: false,
      depthWrite: false,
      vertexShader: FULLSCREEN_VERT,
      fragmentShader: /* glsl */ `
        uniform sampler2D tInput;
        uniform vec2 uDir;
        varying vec2 vUv;

        void main() {
          vec3 sum = texture2D(tInput, vUv).rgb * 0.227027;
          sum += texture2D(tInput, clamp(vUv + uDir * 1.3846, 0.001, 0.999)).rgb * 0.316216;
          sum += texture2D(tInput, clamp(vUv - uDir * 1.3846, 0.001, 0.999)).rgb * 0.316216;
          sum += texture2D(tInput, clamp(vUv + uDir * 3.2307, 0.001, 0.999)).rgb * 0.070270;
          sum += texture2D(tInput, clamp(vUv - uDir * 3.2307, 0.001, 0.999)).rgb * 0.070270;
          gl_FragColor = vec4(sum, 1.0);
        }
      `,
    });

    // 5) Passagem final: Motion Blur + SSAO + Dispersão Atmosférica + God Rays + Bloom + Color Grading
    this.compositeMat = new THREE.ShaderMaterial({
      uniforms: {
        tColor: { value: this.sceneRT.texture },
        tDepth: { value: this.sceneRT.depthTexture },
        tFxBlur: { value: this.fxBlurRT.texture },
        tBloom: { value: this.bloomRT1.texture },
        uInvViewProj: { value: this.invViewProj },
        uPrevViewProj: { value: this.prevViewProj },
        uCameraNear: { value: this.camera.near },
        uCameraFar: { value: this.camera.far },
        uSunDir: { value: new THREE.Vector3(0.45, 0.24, 0.86).normalize() },
        uCameraPos: { value: new THREE.Vector3() },
        uSpeedNorm: { value: 0.0 },
        uIsChaseCam: { value: 1.0 },
        uEnableAO: { value: 1.0 },
        uEnableScattering: { value: 1.0 },
        uEnableVolumetric: { value: 1.0 },
        uEnableMotionBlur: { value: 1.0 },
        uEnableBloom: { value: 1.0 },
        uEnableColorGrade: { value: 1.0 },
      },
      depthTest: false,
      depthWrite: false,
      vertexShader: FULLSCREEN_VERT,
      fragmentShader: /* glsl */ `
        uniform sampler2D tColor;
        uniform sampler2D tDepth;
        uniform sampler2D tFxBlur;
        uniform sampler2D tBloom;
        uniform mat4 uInvViewProj;
        uniform mat4 uPrevViewProj;
        uniform float uCameraNear;
        uniform float uCameraFar;
        uniform vec3 uSunDir;
        uniform vec3 uCameraPos;
        uniform float uSpeedNorm;
        uniform float uIsChaseCam;
        uniform float uEnableAO;
        uniform float uEnableScattering;
        uniform float uEnableVolumetric;
        uniform float uEnableMotionBlur;
        uniform float uEnableBloom;
        uniform float uEnableColorGrade;

        varying vec2 vUv;

        float linearizeDepth(float d) {
          float z = d * 2.0 - 1.0;
          return (2.0 * uCameraNear * uCameraFar) / (uCameraFar + uCameraNear - z * (uCameraFar - uCameraNear));
        }

        vec3 acesFilm(vec3 x) {
          const float a = 2.51;
          const float b = 0.03;
          const float c = 2.43;
          const float d = 0.59;
          const float e = 0.14;
          return clamp((x * (a * x + b)) / (x * (c * x + d) + e), 0.0, 1.0);
        }

        void main() {
          float rawDepth = texture2D(tDepth, vUv).r;
          float linDepth = linearizeDepth(rawDepth);

          // Posição mundo para reprojeção e dispersão atmosférica
          vec4 ndc = vec4(vUv * 2.0 - 1.0, rawDepth * 2.0 - 1.0, 1.0);
          vec4 worldH = uInvViewProj * ndc;
          vec3 worldPos = worldH.xyz / max(0.0001, worldH.w);
          vec3 viewDir = normalize(worldPos - uCameraPos);

          // 1) Motion Blur direcional + radial nas bordas em alta velocidade
          vec3 col;
          if (uEnableMotionBlur > 0.5 && rawDepth < 0.999) {
            vec4 prevClip = uPrevViewProj * vec4(worldPos, 1.0);
            vec2 prevUv = (prevClip.xy / max(0.0001, prevClip.w)) * 0.5 + 0.5;
            vec2 vel = (vUv - prevUv) * 0.55;

            // Componente radial suave proporcional à velocidade do carro
            vec2 fromCenter = vUv - vec2(0.5, 0.48);
            float radialDist = length(fromCenter);
            float centerProtect = mix(1.0, smoothstep(0.14, 0.44, radialDist), uIsChaseCam);
            vec2 radialBlur = fromCenter * (uSpeedNorm * uSpeedNorm * 0.022 * centerProtect);
            vec2 blurVec = vel * centerProtect + radialBlur;
            float bLen = length(blurVec);
            if (bLen > 0.024) blurVec *= 0.024 / bLen;

            vec3 acc = vec3(0.0);
            for (int i = 0; i < 7; i++) {
              float t = (float(i) / 6.0) - 0.5;
              acc += texture2D(tColor, clamp(vUv + blurVec * t, 0.001, 0.999)).rgb;
            }
            col = acc / 7.0;
          } else {
            col = texture2D(tColor, vUv).rgb;
          }

          // 2) Oclusão de Ambiente (SSAO) atenuada à distância
          vec2 fx = texture2D(tFxBlur, vUv).rg;
          if (uEnableAO > 0.5 && rawDepth < 0.999) {
            float aoFade = 1.0 - smoothstep(45.0, 220.0, linDepth);
            float ao = mix(1.0, fx.r, aoFade * 0.78);
            col *= ao;
          }

          // 3) Dispersão de Luz Atmosférica (Rayleigh + Mie)
          if (uEnableScattering > 0.5 && rawDepth < 0.9995) {
            float cosSun = max(0.0, dot(viewDir, normalize(uSunDir)));
            float scatterAmt = (1.0 - exp(-linDepth * 0.0017)) * 0.62;
            vec3 rayleighFog = vec3(0.56, 0.74, 0.95);
            vec3 mieFog = vec3(1.0, 0.84, 0.62) * pow(cosSun, 5.5) * 0.58;
            col = mix(col, rayleighFog + mieFog, clamp(scatterAmt, 0.0, 0.62));
          }

          // 4) Luz Volumétrica (God Rays)
          if (uEnableVolumetric > 0.5) {
            vec3 godRayColor = vec3(1.0, 0.90, 0.72);
            col += godRayColor * fx.g * 0.58;
          }

          // 5) HDR Bloom
          if (uEnableBloom > 0.5) {
            vec3 bloom = texture2D(tBloom, vUv).rgb;
            col += bloom * 0.34;
          }

          // 6) Correção de cor (ACES Filmic + Split-toning alpino + contraste + vibrance + vinheta)
          if (uEnableColorGrade > 0.5) {
            col *= 1.06; // Exposição
            col = acesFilm(col);

            float luma = dot(col, vec3(0.2126, 0.7152, 0.0722));
            // Split-toning: sombras azul-gelo frias / realces solares quentes
            vec3 shadowTint = vec3(0.92, 0.98, 1.08);
            vec3 highTint = vec3(1.06, 1.01, 0.94);
            col *= mix(shadowTint, highTint, smoothstep(0.18, 0.88, luma));

            // Contraste S-curve sutil
            col = mix(col, col * col * (3.0 - 2.0 * col), 0.16);

            // Vibrance seletiva (realça o azul/laranja do carro sem saturar a neve)
            float maxC = max(col.r, max(col.g, col.b));
            float minC = min(col.r, min(col.g, col.b));
            float sat = maxC - minC;
            float gLuma = dot(col, vec3(0.2126, 0.7152, 0.0722));
            col = mix(vec3(gLuma), col, 1.0 + (1.0 - sat) * 0.22);

            // Vinheta suave
            float vDist = length((vUv - 0.5) * vec2(1.18, 1.08));
            float vignette = 1.0 - smoothstep(0.56, 1.02, vDist) * 0.22;
            col *= vignette;
          } else {
            // Tone mapping neutro simples quando Correção de Cor estiver desligada
            col = col / (col + vec3(1.0));
          }

          // Linear -> sRGB
          col = pow(max(col, vec3(0.0)), vec3(1.0 / 2.2));
          gl_FragColor = vec4(col, 1.0);
        }
      `,
    });
  }

  resize(width, height) {
    const dpr = this.renderer.getPixelRatio();
    this.width = Math.max(1, Math.floor(width * dpr));
    this.height = Math.max(1, Math.floor(height * dpr));
    const halfW = Math.max(1, Math.floor(this.width / 2));
    const halfH = Math.max(1, Math.floor(this.height / 2));
    const qtrW = Math.max(1, Math.floor(this.width / 4));
    const qtrH = Math.max(1, Math.floor(this.height / 4));

    this.sceneRT.setSize(this.width, this.height);
    this.fxRT.setSize(halfW, halfH);
    this.fxBlurRT.setSize(halfW, halfH);
    this.bloomRT1.setSize(qtrW, qtrH);
    this.bloomRT2.setSize(qtrW, qtrH);

    this.fxMat.uniforms.uResolution.value.set(halfW, halfH);
    this.fxBlurMat.uniforms.uTexel.value.set(1 / halfW, 1 / halfH);
  }

  setSetting(key, value) {
    if (key in this.settings) {
      this.settings[key] = Boolean(value);
    }
  }

  render({ sunDir, speedNorm = 0, isChaseCam = true }) {
    const r = this.renderer;
    const cam = this.camera;

    cam.updateMatrixWorld();
    this.currViewProj.multiplyMatrices(cam.projectionMatrix, cam.matrixWorldInverse);
    this.invViewProj.copy(this.currViewProj).invert();
    this.invProj.copy(cam.projectionMatrix).invert();

    if (!this.hasPrevFrame) {
      this.prevViewProj.copy(this.currViewProj);
      this.hasPrevFrame = true;
    }

    // Projeção do sol na tela para God Rays
    this._sunWorld.copy(cam.position).addScaledVector(sunDir, 500);
    this._sunClip.set(this._sunWorld.x, this._sunWorld.y, this._sunWorld.z, 1.0);
    this._sunClip.applyMatrix4(this.currViewProj);
    const sunScreenX = (this._sunClip.x / Math.max(0.0001, this._sunClip.w)) * 0.5 + 0.5;
    const sunScreenY = (this._sunClip.y / Math.max(0.0001, this._sunClip.w)) * 0.5 + 0.5;
    cam.getWorldDirection(this._camDir);
    const sunDot = this._camDir.dot(sunDir);
    const sunVisible = this._sunClip.w > 0 ? THREE.MathUtils.clamp((sunDot - 0.12) / 0.55, 0, 1) : 0;

    // 1) Cena HDR + Depth
    r.setRenderTarget(this.sceneRT);
    r.clear();
    r.render(this.scene, cam);

    // 2) SSAO + God Rays (half res)
    this.fxMat.uniforms.tDepth.value = this.sceneRT.depthTexture;
    this.fxMat.uniforms.uCameraNear.value = cam.near;
    this.fxMat.uniforms.uCameraFar.value = cam.far;
    this.fxMat.uniforms.uSunScreenPos.value.set(sunScreenX, sunScreenY);
    this.fxMat.uniforms.uSunVisible.value = sunVisible;
    this.fxMat.uniforms.uEnableAO.value = this.settings.ao ? 1.0 : 0.0;
    this.fxMat.uniforms.uEnableGodRays.value = this.settings.volumetricLight ? 1.0 : 0.0;
    this.quadMesh.material = this.fxMat;
    r.setRenderTarget(this.fxRT);
    r.render(this.quadScene, this.quadCamera);

    // 3) Blur bilateral em SSAO + God Rays
    if (this.settings.ao || this.settings.volumetricLight) {
      this.quadMesh.material = this.fxBlurMat;
      r.setRenderTarget(this.fxBlurRT);
      r.render(this.quadScene, this.quadCamera);
    }

    // 4) HDR Bloom (quarter res)
    if (this.settings.bloom) {
      this.bloomExtractMat.uniforms.tColor.value = this.sceneRT.texture;
      this.quadMesh.material = this.bloomExtractMat;
      r.setRenderTarget(this.bloomRT1);
      r.render(this.quadScene, this.quadCamera);

      this.bloomBlurMat.uniforms.tInput.value = this.bloomRT1.texture;
      this.bloomBlurMat.uniforms.uDir.value.set(1 / this.bloomRT1.width, 0);
      this.quadMesh.material = this.bloomBlurMat;
      r.setRenderTarget(this.bloomRT2);
      r.render(this.quadScene, this.quadCamera);

      this.bloomBlurMat.uniforms.tInput.value = this.bloomRT2.texture;
      this.bloomBlurMat.uniforms.uDir.value.set(0, 1 / this.bloomRT2.height);
      this.quadMesh.material = this.bloomBlurMat;
      r.setRenderTarget(this.bloomRT1);
      r.render(this.quadScene, this.quadCamera);
    }

    // 5) Composição final para a tela
    const cu = this.compositeMat.uniforms;
    cu.tColor.value = this.sceneRT.texture;
    cu.tDepth.value = this.sceneRT.depthTexture;
    cu.uCameraNear.value = cam.near;
    cu.uCameraFar.value = cam.far;
    cu.uSunDir.value.copy(sunDir);
    cu.uCameraPos.value.copy(cam.position);
    cu.uSpeedNorm.value = speedNorm;
    cu.uIsChaseCam.value = isChaseCam ? 1.0 : 0.0;
    cu.uEnableAO.value = this.settings.ao ? 1.0 : 0.0;
    cu.uEnableScattering.value = this.settings.lightScattering ? 1.0 : 0.0;
    cu.uEnableVolumetric.value = this.settings.volumetricLight ? 1.0 : 0.0;
    cu.uEnableMotionBlur.value = this.settings.motionBlur ? 1.0 : 0.0;
    cu.uEnableBloom.value = this.settings.bloom ? 1.0 : 0.0;
    cu.uEnableColorGrade.value = this.settings.colorGrading ? 1.0 : 0.0;

    this.quadMesh.material = this.compositeMat;
    r.setRenderTarget(null);
    r.render(this.quadScene, this.quadCamera);

    // Salva matriz ViewProj atual para o motion blur do próximo frame
    this.prevViewProj.copy(this.currViewProj);
  }

  dispose() {
    this.sceneRT.dispose();
    this.fxRT.dispose();
    this.fxBlurRT.dispose();
    this.bloomRT1.dispose();
    this.bloomRT2.dispose();
    this.quadGeo.dispose();
  }
}
