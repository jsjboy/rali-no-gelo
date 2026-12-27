import * as THREE from 'three';

export class PlanarReflector {
  constructor(renderer, planeY = 0.055, size = 512) {
    this.planeY = planeY;
    this.size = size;
    this.enabled = true;
    this.frameSkip = 2; // Atualiza a cada 2 frames no modo equilibrado
    this.frameCounter = 0;
    this.maxDistance = 185; // Ignora passagem quando longe da largada/lago

    const isWebGL2 = Boolean(renderer.capabilities?.isWebGL2);
    const useHalfFloat =
      isWebGL2 &&
      Boolean(
        renderer.extensions?.get('EXT_color_buffer_float') ||
          renderer.extensions?.get('EXT_color_buffer_half_float')
      );
    this.rt = new THREE.WebGLRenderTarget(size, size, {
      minFilter: THREE.LinearFilter,
      magFilter: THREE.LinearFilter,
      type: useHalfFloat ? THREE.HalfFloatType : THREE.UnsignedByteType,
      depthBuffer: true,
      stencilBuffer: false,
    });

    this.mirrorCamera = new THREE.PerspectiveCamera();
    this.mirrorViewProj = new THREE.Matrix4();
    this.clipPlane = new THREE.Plane(new THREE.Vector3(0, 1, 0), -planeY + 0.015);
    this.materials = [];

    this._camDir = new THREE.Vector3();
    this._lookTarget = new THREE.Vector3();
  }

  createIceMaterial({ iceNormalMap, sunDir, isRoadGlaze = false }) {
    const uniforms = {
      tReflection: { value: this.rt.texture },
      tNormal: { value: iceNormalMap },
      uMirrorViewProj: { value: this.mirrorViewProj },
      uSunDir: { value: sunDir.clone().normalize() },
      uNormalStrength: { value: isRoadGlaze ? 0.018 : 0.03 },
      uTime: { value: 0 },
      uIsRoadGlaze: { value: isRoadGlaze ? 1.0 : 0.0 },
      uEnabled: { value: 1.0 },
    };

    const mat = new THREE.ShaderMaterial({
      uniforms,
      transparent: isRoadGlaze,
      depthWrite: !isRoadGlaze,
      polygonOffset: isRoadGlaze,
      polygonOffsetFactor: isRoadGlaze ? -2 : 0,
      polygonOffsetUnits: isRoadGlaze ? -2 : 0,
      vertexShader: /* glsl */ `
        uniform mat4 uMirrorViewProj;
        varying vec4 vMirrorClip;
        varying vec3 vWorldPos;
        varying vec2 vUv;

        void main() {
          vUv = uv;
          vec4 worldPos = modelMatrix * vec4(position, 1.0);
          vWorldPos = worldPos.xyz;
          vMirrorClip = uMirrorViewProj * worldPos;
          gl_Position = projectionMatrix * viewMatrix * worldPos;
        }
      `,
      fragmentShader: /* glsl */ `
        uniform sampler2D tReflection;
        uniform sampler2D tNormal;
        uniform vec3 uSunDir;
        uniform float uNormalStrength;
        uniform float uTime;
        uniform float uIsRoadGlaze;
        uniform float uEnabled;

        varying vec4 vMirrorClip;
        varying vec3 vWorldPos;
        varying vec2 vUv;

        float hash21(vec2 p) {
          p = fract(p * vec2(127.1, 311.7));
          p += dot(p, p + 34.12);
          return fract(p.x * p.y);
        }

        float noise2(vec2 p) {
          vec2 i = floor(p);
          vec2 f = fract(p);
          f = f * f * (3.0 - 2.0 * f);
          return mix(
            mix(hash21(i), hash21(i + vec2(1.0, 0.0)), f.x),
            mix(hash21(i + vec2(0.0, 1.0)), hash21(i + vec2(1.0, 1.0)), f.x),
            f.y
          );
        }

        void main() {
          vec2 projUv = (vMirrorClip.xy / max(0.0001, vMirrorClip.w)) * 0.5 + 0.5;
          vec3 nSample = texture2D(tNormal, vWorldPos.xz * 0.085 + vec2(uTime * 0.001, 0.0)).xyz * 2.0 - 1.0;
          vec3 normal = normalize(vec3(nSample.x * 0.45, 1.0, nSample.y * 0.45));

          vec2 reflUv = clamp(projUv + nSample.xy * uNormalStrength, 0.004, 0.996);
          vec3 reflColor = texture2D(tReflection, reflUv).rgb;

          vec3 viewDir = normalize(cameraPosition - vWorldPos);
          float ndotv = clamp(dot(normal, viewDir), 0.0, 1.0);
          float fresnel = 0.08 + 0.86 * pow(1.0 - ndotv, 3.6);

          // Profundidade glacial do lago / gelo negro da pista
          float patchN = noise2(vWorldPos.xz * 0.06) * 0.6 + noise2(vWorldPos.xz * 0.19) * 0.4;
          vec3 deepIce = mix(vec3(0.07, 0.18, 0.30), vec3(0.20, 0.38, 0.54), patchN);

          // Brilho especular solar (Blinn-Phong)
          vec3 halfVec = normalize(normalize(uSunDir) + viewDir);
          float spec = pow(max(0.0, dot(normal, halfVec)), 140.0) * 1.85;

          vec3 col = mix(deepIce, reflColor, fresnel * uEnabled) + vec3(1.0, 0.95, 0.86) * spec;

          if (uIsRoadGlaze > 0.5) {
            // Máscara nas bordas longitudinais e faixas de gelo nos trilhos
            float endFade = smoothstep(0.0, 0.18, vUv.y) * smoothstep(1.0, 0.82, vUv.y);
            float trackL = exp(-pow((vUv.x - 0.30) / 0.11, 2.0));
            float trackR = exp(-pow((vUv.x - 0.70) / 0.11, 2.0));
            float centerIce = smoothstep(0.45, 0.85, patchN) * 0.55;
            float glazeMask = clamp((max(trackL, trackR) * 0.82 + centerIce) * endFade, 0.0, 1.0);
            float alpha = glazeMask * (0.28 + fresnel * 0.48) * uEnabled;
            gl_FragColor = vec4(col, alpha);
          } else {
            // Margem nevada orgânica do lago congelado
            float crack = pow(1.0 - abs(noise2(vWorldPos.xz * 0.16) * 2.0 - 1.0), 10.0);
            col += vec3(0.55, 0.72, 0.88) * crack * 0.25;
            gl_FragColor = vec4(col, 1.0);
          }
        }
      `,
    });

    this.materials.push(mat);
    return mat;
  }

  setEnabled(enabled) {
    this.enabled = Boolean(enabled);
    for (const mat of this.materials) {
      mat.uniforms.uEnabled.value = this.enabled ? 1.0 : 0.0;
    }
  }

  setResolution(size) {
    const target = Math.max(128, Math.round(size));
    if (target === this.size) return;
    this.size = target;
    this.rt.setSize(target, target);
    this.frameCounter = 0;
  }

  setFrameSkip(skip) {
    this.frameSkip = Math.max(1, Math.round(skip));
  }

  updateTime(t) {
    for (const mat of this.materials) {
      mat.uniforms.uTime.value = t;
    }
  }

  render(renderer, scene, mainCamera, hiddenMeshes = []) {
    if (!this.enabled) return;

    // Pula renderização do reflexo quando o carro/câmera está longe da reta de largada e do lago
    const dStart = Math.hypot(mainCamera.position.x, mainCamera.position.z);
    const dLake = Math.hypot(mainCamera.position.x + 58, mainCamera.position.z - 38);
    if (Math.min(dStart, dLake) > this.maxDistance) return;

    this.frameCounter++;
    if (this.frameSkip > 1 && this.frameCounter % this.frameSkip !== 1) return;

    const py = this.planeY;
    this.mirrorCamera.fov = mainCamera.fov;
    this.mirrorCamera.aspect = mainCamera.aspect;
    this.mirrorCamera.near = mainCamera.near;
    this.mirrorCamera.far = mainCamera.far;
    this.mirrorCamera.updateProjectionMatrix();

    mainCamera.getWorldDirection(this._camDir);
    this._lookTarget.copy(mainCamera.position).addScaledVector(this._camDir, 12);

    this.mirrorCamera.position.set(
      mainCamera.position.x,
      2 * py - mainCamera.position.y,
      mainCamera.position.z
    );
    this._lookTarget.y = 2 * py - this._lookTarget.y;
    this.mirrorCamera.up.set(0, 1, 0);
    this.mirrorCamera.lookAt(this._lookTarget);
    this.mirrorCamera.updateMatrixWorld();

    this.mirrorViewProj.multiplyMatrices(
      this.mirrorCamera.projectionMatrix,
      this.mirrorCamera.matrixWorldInverse
    );

    const prevVisibility = hiddenMeshes.map((m) => m.visible);
    hiddenMeshes.forEach((m) => {
      m.visible = false;
    });

    const prevRT = renderer.getRenderTarget();
    const prevClipping = renderer.clippingPlanes;
    const prevShadowAuto = renderer.shadowMap.autoUpdate;

    renderer.clippingPlanes = [this.clipPlane];
    renderer.shadowMap.autoUpdate = false;
    renderer.setRenderTarget(this.rt);
    renderer.clear();
    renderer.render(scene, this.mirrorCamera);

    renderer.setRenderTarget(prevRT);
    renderer.clippingPlanes = prevClipping;
    renderer.shadowMap.autoUpdate = prevShadowAuto;

    hiddenMeshes.forEach((m, i) => {
      m.visible = prevVisibility[i];
    });
  }

  dispose() {
    this.rt.dispose();
  }
}
