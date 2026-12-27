import * as THREE from 'three';
import { RallyTrack } from './track.js';
import { RallyCar } from './car.js';
import { RallyAudio } from './audio.js';
import { createAlpineHDRI, createAtmosphericSkyDome } from './hdriSky.js';
import { PlanarReflector } from './planarReflection.js';
import { RallyPostProcessor } from './postprocess.js';

export const TOTAL_LAPS = 2;

const CAMERA_NAMES = ['Perseguição', 'Próxima', 'Capô'];

export const DEFAULT_GRAPHICS = {
  proceduralNoise: true,
  roughnessMap: true,
  normalMap: true,
  ao: true,
  hdriSky: true,
  softShadows: true,
  planarReflection: true,
  lightScattering: true,
  volumetricLight: true,
  motionBlur: true,
  colorGrading: true,
  bloom: true,
};

function createSnowflakeTexture() {
  const canvas = document.createElement('canvas');
  canvas.width = 32;
  canvas.height = 32;
  const ctx = canvas.getContext('2d');
  const g = ctx.createRadialGradient(16, 16, 1, 16, 16, 15);
  g.addColorStop(0, 'rgba(255,255,255,0.95)');
  g.addColorStop(0.55, 'rgba(235,245,255,0.55)');
  g.addColorStop(1, 'rgba(255,255,255,0)');
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, 32, 32);
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

export class RallyGame {
  constructor(canvas, minimapCanvas, callbacks = {}) {
    this.canvas = canvas;
    this.minimapCanvas = minimapCanvas;
    this.minimapCtx = minimapCanvas ? minimapCanvas.getContext('2d') : null;
    this.callbacks = callbacks;

    this.audio = new RallyAudio();
    this.state = 'MENU'; // MENU | COUNTDOWN | RACING | FINISHED
    this.cameraMode = 0; // 0 chase, 1 close, 2 hood
    this.playerNick = 'Piloto';
    this.isMobile =
      (typeof window !== 'undefined' &&
        (window.matchMedia?.('(pointer: coarse)').matches ||
          'ontouchstart' in window ||
          navigator.maxTouchPoints > 0)) ||
      /iPhone|iPad|iPod|Android/i.test(navigator.userAgent || '');

    this.menuShowcaseCustomizing = false;
    this.qualityPreset = 'balanced';
    this.fps = 60;
    this._fpsFrames = 0;
    this._fpsAccum = 0;
    this.graphicsSettings = {
      ...DEFAULT_GRAPHICS,
      // No mobile, desabilita apenas SSAO por padrão para manter fluidez (pode ligar no painel Gráficos)
      ao: !this.isMobile,
    };

    // Sol alpino baixo visível à frente da largada (ideal para God Rays e dispersão Mie)
    this.sunDir = new THREE.Vector3(0.45, 0.24, 0.86).normalize();

    this.input = {
      forward: false,
      backward: false,
      left: false,
      right: false,
      handbrake: false,
    };

    // Estado da corrida
    this.countdownTimer = 0;
    this.lastCountdownStep = -1;
    this.raceStartMs = 0;
    this.lapStartMs = 0;
    this.elapsedMs = 0;
    this.currentLap = 1;
    this.lapTimes = [];
    this.nextCheckpointIdx = 0;
    this.canFinishLap = false;
    this.prevTrackT = 0.99;
    this.wrongWay = false;
    this.turnWarning = null;
    this.flashBanner = null;
    this.flashBannerTimer = 0;
    this.menuOrbitAngle = 0;
    this.finishOrbitAngle = 0;
    this.goBannerTimer = 0;
    this.elapsedClock = 0;

    this.cameraPos = new THREE.Vector3(0, 6, -15);
    this.cameraLook = new THREE.Vector3(0, 1.5, 0);

    this.initScene();
    this.initSnowfall();
    this.initMinimapData();
    this.bindEvents();
    this.applyAllGraphicsSettings();

    this.lastFrameTime = performance.now();
    this.rafId = 0;
    this.animate = this.animate.bind(this);
    this.rafId = requestAnimationFrame(this.animate);
  }

  initScene() {
    this.renderer = new THREE.WebGLRenderer({
      canvas: this.canvas,
      antialias: false, // Pipeline HDR renderiza para sceneRT; desativa MSAA desperdiçado no backbuffer
      powerPreference: 'high-performance',
    });
    this.renderer.setPixelRatio(this.getTargetPixelRatio());
    this.renderer.setSize(window.innerWidth, window.innerHeight);
    this.renderer.shadowMap.enabled = true;
    this.renderer.shadowMap.type = THREE.PCFShadowMap; // Sombras suaves com shadow.radius
    // Tone mapping e sRGB são feitos pelo pipeline HDR em RallyPostProcessor
    this.renderer.toneMapping = THREE.NoToneMapping;
    this.renderer.localClippingEnabled = false;

    this.scene = new THREE.Scene();
    this.scene.background = new THREE.Color(0x8db8e2);
    this.scene.fog = new THREE.FogExp2(0xc8dff5, 0.00055);

    this.camera = new THREE.PerspectiveCamera(
      62,
      window.innerWidth / window.innerHeight,
      0.2,
      900
    );

    // Céu HDRI (IBL real) + cúpula atmosférica Rayleigh/Mie
    this.hdri = createAlpineHDRI(this.renderer, this.sunDir);
    this.scene.environment = this.hdri.envMap;

    this.skyDome = createAtmosphericSkyDome(this.sunDir);
    this.scene.add(this.skyDome.mesh);

    // Iluminação alpina calibrada para sombras longas e nítidas das árvores na neve
    const hemi = new THREE.HemisphereLight(0x78b2ef, 0x2d4868, 0.38);
    this.scene.add(hemi);

    this.sun = new THREE.DirectionalLight(0xfff0d4, 2.35);
    this.sun.position.copy(this.sunDir).multiplyScalar(155);
    this.sun.castShadow = true;
    const shadowRes = 1024;
    this.sun.shadow.mapSize.width = shadowRes;
    this.sun.shadow.mapSize.height = shadowRes;
    this.sun.shadow.radius = 3.2;
    this.sun.shadow.camera.near = 15;
    this.sun.shadow.camera.far = 360;
    const d = 92;
    this.sun.shadow.camera.left = -d;
    this.sun.shadow.camera.right = d;
    this.sun.shadow.camera.top = d;
    this.sun.shadow.camera.bottom = -d;
    this.sun.shadow.bias = -0.00035;
    this.sun.shadow.normalBias = 0.045;
    this.scene.add(this.sun);
    this.scene.add(this.sun.target);

    // Reflexo planar em tempo real (y = 0.055) — 256px / skip 2 no modo Equilibrado
    this.reflector = new PlanarReflector(this.renderer, 0.055, 256);

    // Pista e Carro
    this.track = new RallyTrack(this.scene, this.reflector, this.sunDir);
    this.car = new RallyCar(this.scene, this.track);

    // Pipeline HDR de pós-processamento
    this.postProcessor = new RallyPostProcessor(this.renderer, this.scene, this.camera);
  }

  initSnowfall() {
    this.snowCount = this.isMobile ? 320 : 480;
    this.snowSpread = 95;
    this.snowHeight = 52;
    const positions = new Float32Array(this.snowCount * 3);
    this.snowSpeeds = new Float32Array(this.snowCount);
    this.snowDrifts = new Float32Array(this.snowCount);

    for (let i = 0; i < this.snowCount; i++) {
      positions[i * 3] = (Math.random() - 0.5) * this.snowSpread;
      positions[i * 3 + 1] = Math.random() * this.snowHeight;
      positions[i * 3 + 2] = (Math.random() - 0.5) * this.snowSpread;
      this.snowSpeeds[i] = 4.2 + Math.random() * 5.2;
      this.snowDrifts[i] = (Math.random() - 0.5) * 3.0;
    }

    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(positions, 3));
    const mat = new THREE.PointsMaterial({
      map: createSnowflakeTexture(),
      color: 0xffffff,
      size: 0.72,
      transparent: true,
      opacity: 0.8,
      depthWrite: false,
    });
    this.snowPoints = new THREE.Points(geo, mat);
    this.snowPoints.frustumCulled = false;
    this.scene.add(this.snowPoints);
  }

  initMinimapData() {
    this.minimapPts = this.track.getMinimapPoints(3);
    let minX = Infinity, maxX = -Infinity, minZ = Infinity, maxZ = -Infinity;
    for (const p of this.minimapPts) {
      if (p.x < minX) minX = p.x;
      if (p.x > maxX) maxX = p.x;
      if (p.z < minZ) minZ = p.z;
      if (p.z > maxZ) maxZ = p.z;
    }
    this.mapBounds = { minX, maxX, minZ, maxZ };
    this.buildMinimapCache();
  }

  buildMinimapCache() {
    if (!this.minimapCanvas) return;
    const w = this.minimapCanvas.width;
    const h = this.minimapCanvas.height;
    const off = document.createElement('canvas');
    off.width = w;
    off.height = h;
    const ctx = off.getContext('2d');

    const { minX, maxX, minZ, maxZ } = this.mapBounds;
    const pad = 16;
    const spanX = Math.max(1, maxX - minX);
    const spanZ = Math.max(1, maxZ - minZ);
    const scale = Math.min((w - pad * 2) / spanX, (h - pad * 2) / spanZ);
    const offsetX = (w - spanX * scale) / 2;
    const offsetY = (h - spanZ * scale) / 2;

    this._mapProj = { w, h, minX, minZ, scale, offsetX, offsetY };
    const toMap = (x, z) => ({
      mx: w - (offsetX + (x - minX) * scale),
      my: h - (offsetY + (z - minZ) * scale),
    });

    ctx.beginPath();
    this.minimapPts.forEach((p, idx) => {
      const { mx, my } = toMap(p.x, p.z);
      if (idx === 0) ctx.moveTo(mx, my);
      else ctx.lineTo(mx, my);
    });
    ctx.closePath();
    ctx.strokeStyle = 'rgba(15, 23, 42, 0.55)';
    ctx.lineWidth = 9;
    ctx.lineJoin = 'round';
    ctx.stroke();

    ctx.strokeStyle = 'rgba(226, 238, 252, 0.92)';
    ctx.lineWidth = 5;
    ctx.stroke();

    const p0 = toMap(this.track.samples[0].pos.x, this.track.samples[0].pos.z);
    ctx.fillStyle = '#ff5722';
    ctx.beginPath();
    ctx.arc(p0.mx, p0.my, 4.5, 0, Math.PI * 2);
    ctx.fill();

    this.minimapBgCanvas = off;
  }

  getTargetPixelRatio() {
    const raw = window.devicePixelRatio || 1;
    if (this.qualityPreset === 'ultra') {
      return Math.min(raw, this.isMobile ? 1.5 : 1.75);
    }
    if (this.qualityPreset === 'performance') {
      return 1.0;
    }
    // Equilibrado: 1.0 em telas grandes / até 1.25 em telas compactas
    return window.innerWidth >= 1400 ? 1.0 : Math.min(raw, 1.25);
  }

  getFps() {
    return Math.round(this.fps);
  }

  bindEvents() {
    this.onResize = () => {
      const w = window.innerWidth;
      const h = window.innerHeight;
      this.camera.aspect = w / h;
      this.camera.updateProjectionMatrix();
      this.renderer.setSize(w, h);
      this.postProcessor.resize(w, h);
    };
    this.onOrientationChange = () => {
      setTimeout(this.onResize, 120);
    };
    window.addEventListener('resize', this.onResize);
    window.addEventListener('orientationchange', this.onOrientationChange);

    this.onKeyDown = (e) => {
      const tag = document.activeElement?.tagName;
      if (tag === 'INPUT' || tag === 'TEXTAREA') return;

      const code = e.code;
      if (['ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', 'Space'].includes(code)) {
        e.preventDefault();
      }
      if (code === 'KeyW' || code === 'ArrowUp') this.input.forward = true;
      if (code === 'KeyS' || code === 'ArrowDown') this.input.backward = true;
      if (code === 'KeyA' || code === 'ArrowLeft') this.input.left = true;
      if (code === 'KeyD' || code === 'ArrowRight') this.input.right = true;
      if (code === 'Space') this.input.handbrake = true;

      if (e.repeat) return;

      if (code === 'KeyC') {
        this.cycleCamera();
      } else if (code === 'KeyM') {
        this.toggleMute();
      } else if (code === 'KeyR' && this.state === 'RACING') {
        this.repositionCar();
      }
    };

    this.onKeyUp = (e) => {
      const code = e.code;
      if (code === 'KeyW' || code === 'ArrowUp') this.input.forward = false;
      if (code === 'KeyS' || code === 'ArrowDown') this.input.backward = false;
      if (code === 'KeyA' || code === 'ArrowLeft') this.input.left = false;
      if (code === 'KeyD' || code === 'ArrowRight') this.input.right = false;
      if (code === 'Space') this.input.handbrake = false;
    };

    this.onBlur = () => {
      this.clearInput();
    };

    window.addEventListener('keydown', this.onKeyDown);
    window.addEventListener('keyup', this.onKeyUp);
    window.addEventListener('blur', this.onBlur);
  }

  getGraphicsSettings() {
    return { ...this.graphicsSettings };
  }

  setGraphicsSetting(key, enabled) {
    if (!(key in this.graphicsSettings)) return;
    this.graphicsSettings[key] = Boolean(enabled);
    this.applyAllGraphicsSettings();
  }

  setCarCustomization(custom) {
    if (this.car) this.car.applyCustomization(custom);
  }

  getCarCustomization() {
    return this.car ? this.car.getCustomization() : null;
  }

  setMenuShowcaseOffset(isCustomizing) {
    this.menuShowcaseCustomizing = Boolean(isCustomizing);
  }

  applyGraphicsPreset(preset) {
    this.qualityPreset = preset;
    if (preset === 'ultra') {
      Object.keys(this.graphicsSettings).forEach((k) => {
        this.graphicsSettings[k] = true;
      });
      this.reflector.setResolution(512);
      this.reflector.setFrameSkip(1);
      this.setShadowResolution(2048);
    } else if (preset === 'balanced') {
      Object.keys(this.graphicsSettings).forEach((k) => {
        this.graphicsSettings[k] = true;
      });
      this.graphicsSettings.ao = !this.isMobile;
      this.reflector.setResolution(256);
      this.reflector.setFrameSkip(2);
      this.setShadowResolution(1024);
    } else if (preset === 'performance') {
      Object.assign(this.graphicsSettings, {
        proceduralNoise: true,
        roughnessMap: true,
        normalMap: true,
        ao: false,
        hdriSky: true,
        softShadows: true,
        planarReflection: false,
        lightScattering: false,
        volumetricLight: false,
        motionBlur: false,
        colorGrading: true,
        bloom: false,
      });
      this.reflector.setResolution(256);
      this.reflector.setFrameSkip(3);
      this.setShadowResolution(1024);
    }

    this.renderer.setPixelRatio(this.getTargetPixelRatio());
    this.postProcessor.resize(window.innerWidth, window.innerHeight);
    this.applyAllGraphicsSettings();
    return this.getGraphicsSettings();
  }

  setShadowResolution(size) {
    if (this.sun.shadow.mapSize.width === size) return;
    this.sun.shadow.mapSize.width = size;
    this.sun.shadow.mapSize.height = size;
    if (this.sun.shadow.map) {
      this.sun.shadow.map.dispose();
      this.sun.shadow.map = null;
    }
  }

  applyAllGraphicsSettings() {
    const s = this.graphicsSettings;

    // Céu HDRI e IBL
    this.scene.environment = s.hdriSky ? this.hdri.envMap : null;
    this.skyDome.uniforms.uEnableHDRI.value = s.hdriSky ? 1.0 : 0.0;
    this.skyDome.uniforms.uEnableScattering.value = s.lightScattering ? 1.0 : 0.0;

    // Sombras suaves
    this.renderer.shadowMap.enabled = s.softShadows;
    this.sun.castShadow = s.softShadows;
    this.sun.shadow.radius = s.softShadows ? 3.8 : 1.0;

    // Reflexo planar
    this.reflector.setEnabled(s.planarReflection);

    // Pista e carro
    this.track.applyGraphicsSettings(s);
    this.car.applyGraphicsSettings(s);

    // Pós-processamento
    this.postProcessor.setSetting('ao', s.ao);
    this.postProcessor.setSetting('lightScattering', s.lightScattering);
    this.postProcessor.setSetting('volumetricLight', s.volumetricLight);
    this.postProcessor.setSetting('motionBlur', s.motionBlur);
    this.postProcessor.setSetting('bloom', s.bloom);
    this.postProcessor.setSetting('colorGrading', s.colorGrading);
  }

  clearInput() {
    this.input.forward = false;
    this.input.backward = false;
    this.input.left = false;
    this.input.right = false;
    this.input.handbrake = false;
  }

  setInputKey(key, pressed) {
    if (key in this.input) this.input[key] = Boolean(pressed);
  }

  cycleCamera() {
    this.cameraMode = (this.cameraMode + 1) % CAMERA_NAMES.length;
    this.showFlash(`Câmera: ${CAMERA_NAMES[this.cameraMode]}`, 1.2);
    return CAMERA_NAMES[this.cameraMode];
  }

  toggleMute() {
    this.audio.ensureContext();
    const muted = this.audio.toggleMute();
    if (this.callbacks.onMuteChange) this.callbacks.onMuteChange(muted);
    return muted;
  }

  repositionCar() {
    this.car.repositionOnTrack();
    this.showFlash('Carro reposicionado', 1.2);
  }

  showFlash(text, duration = 1.6) {
    this.flashBanner = text;
    this.flashBannerTimer = duration;
  }

  startRace(nick) {
    this.audio.ensureContext();
    this.playerNick = nick || this.playerNick || 'Piloto';
    this.clearInput();
    this.car.resetToStart();
    this.track.setStartLightState('3');

    this.state = 'COUNTDOWN';
    this.countdownTimer = 3.0;
    this.lastCountdownStep = 3;
    this.elapsedMs = 0;
    this.currentLap = 1;
    this.lapTimes = [];
    this.nextCheckpointIdx = 0;
    this.canFinishLap = false;
    this.prevTrackT = this.car.lastTrackInfo ? this.car.lastTrackInfo.t : 0.99;
    this.wrongWay = false;
    this.turnWarning = null;
    this.flashBanner = null;
    this.flashBannerTimer = 0;
    this.goBannerTimer = 0;

    const fx = Math.sin(this.car.yaw);
    const fz = Math.cos(this.car.yaw);
    this.cameraPos.set(
      this.car.position.x - fx * 9.5,
      this.car.position.y + 4.4,
      this.car.position.z - fz * 9.5
    );
    this.cameraLook.set(
      this.car.position.x + fx * 6,
      this.car.position.y + 1.4,
      this.car.position.z + fz * 6
    );
    this.postProcessor.hasPrevFrame = false;

    this.audio.playCountdown(false);
    if (this.callbacks.onStateChange) this.callbacks.onStateChange(this.state);
  }

  returnToMenu() {
    this.state = 'MENU';
    this.clearInput();
    this.car.resetToStart();
    this.track.setStartLightState('off');
    this.audio.setEngineState(0.2, 0, 0, true);
    if (this.callbacks.onStateChange) this.callbacks.onStateChange(this.state);
  }

  updateRaceLogic(dt) {
    if (this.flashBannerTimer > 0) {
      this.flashBannerTimer -= dt;
      if (this.flashBannerTimer <= 0) this.flashBanner = null;
    }
    if (this.goBannerTimer > 0) {
      this.goBannerTimer -= dt;
    }

    if (this.state === 'COUNTDOWN') {
      this.countdownTimer -= dt;
      const step = Math.ceil(this.countdownTimer);
      if (step < this.lastCountdownStep && step >= 1) {
        this.lastCountdownStep = step;
        this.track.setStartLightState(String(step));
        this.audio.playCountdown(false);
      }
      if (this.countdownTimer <= 0) {
        this.state = 'RACING';
        const now = performance.now();
        this.raceStartMs = now;
        this.lapStartMs = now;
        this.goBannerTimer = 1.05;
        this.track.setStartLightState('go');
        this.audio.playCountdown(true);
        if (this.callbacks.onStateChange) this.callbacks.onStateChange(this.state);
      }
      return;
    }

    if (this.state !== 'RACING') return;

    const now = performance.now();
    this.elapsedMs = now - this.raceStartMs;

    const info = this.car.lastTrackInfo;
    if (!info) return;

    const fx = Math.sin(this.car.yaw);
    const fz = Math.cos(this.car.yaw);
    const alignDot = fx * info.tangent.x + fz * info.tangent.z;
    this.wrongWay = alignDot < -0.35 && this.car.speed > 4.5;

    const n = this.track.sampleCount;
    let peakCurv = 0;
    for (let offset = 10; offset <= 24; offset += 2) {
      const c = this.track.samples[(info.idx + offset) % n].curvature;
      if (Math.abs(c) > Math.abs(peakCurv)) peakCurv = c;
    }
    if (Math.abs(peakCurv) > 0.34 && !this.wrongWay) {
      this.turnWarning = {
        dir: peakCurv > 0 ? 'left' : 'right',
        sharp: Math.abs(peakCurv) > 0.56,
      };
    } else {
      this.turnWarning = null;
    }

    const checkpoints = this.track.checkpoints;
    if (this.nextCheckpointIdx < checkpoints.length) {
      const targetIdx = checkpoints[this.nextCheckpointIdx];
      let diff = Math.abs(info.idx - targetIdx);
      diff = Math.min(diff, n - diff);
      if (diff <= 14) {
        this.nextCheckpointIdx++;
        this.audio.playCheckpoint();
        if (this.nextCheckpointIdx >= checkpoints.length) {
          this.canFinishLap = true;
        }
      }
    }

    const currT = info.t;
    if (this.canFinishLap && this.prevTrackT > 0.78 && currT < 0.22) {
      const lapDuration = now - this.lapStartMs;
      this.lapTimes.push(Math.round(lapDuration));
      this.lapStartMs = now;
      this.nextCheckpointIdx = 0;
      this.canFinishLap = false;

      if (this.currentLap >= TOTAL_LAPS) {
        this.state = 'FINISHED';
        this.finishOrbitAngle = this.car.yaw + Math.PI;
        this.clearInput();
        this.audio.playFinish();
        this.track.setStartLightState('off');
        if (this.callbacks.onStateChange) this.callbacks.onStateChange(this.state);
        if (this.callbacks.onRaceFinished) {
          this.callbacks.onRaceFinished({
            nick: this.playerNick,
            timeMs: Math.round(this.elapsedMs),
            lapTimes: [...this.lapTimes],
          });
        }
      } else {
        this.currentLap++;
        this.audio.playLap();
        this.showFlash(
          this.currentLap === TOTAL_LAPS ? 'ÚLTIMA VOLTA!' : `VOLTA ${this.currentLap} / ${TOTAL_LAPS}`,
          2.0
        );
      }
    }
    this.prevTrackT = currT;
  }

  updateCamera(dt) {
    const safeDt = Math.min(0.05, dt);
    const cp = this.car.position;
    const fx = Math.sin(this.car.yaw);
    const fz = Math.cos(this.car.yaw);

    if (this.state === 'MENU') {
      const isDesktop = window.innerWidth >= 960;
      const isPortraitMobile = !isDesktop && window.innerHeight > window.innerWidth;
      // Ângulo herói 3/4 com carro inteiro visível (à direita no desktop, acima no mobile retrato)
      this.menuOrbitAngle += safeDt * 0.16;
      const baseYaw = this.car.yaw + 0.56 + Math.sin(this.menuOrbitAngle) * 0.34;
      const dist = isDesktop ? 8.4 : isPortraitMobile ? (this.menuShowcaseCustomizing ? 10.6 : 10.8) : 8.8;
      const camHeight = isPortraitMobile && this.menuShowcaseCustomizing ? 3.2 : 2.55;
      const targetPos = new THREE.Vector3(
        cp.x + Math.sin(baseYaw) * dist,
        cp.y + camHeight + Math.sin(this.menuOrbitAngle * 1.6) * 0.22,
        cp.z + Math.cos(baseYaw) * dist
      );
      this.camera.position.lerp(targetPos, Math.min(1, safeDt * 4.0));
      const leftX = -Math.cos(baseYaw);
      const leftZ = Math.sin(baseYaw);
      const lookOffset = isDesktop ? 2.55 : 0.0;
      const lookY = isPortraitMobile ? (this.menuShowcaseCustomizing ? -0.95 : -0.25) : 1.15;
      this.camera.lookAt(cp.x + leftX * lookOffset, cp.y + lookY, cp.z + leftZ * lookOffset);

      const targetMenuFov = isPortraitMobile ? 68 : 62;
      if (Math.abs(this.camera.fov - targetMenuFov) > 0.2) {
        this.camera.fov = THREE.MathUtils.lerp(this.camera.fov, targetMenuFov, safeDt * 5);
        this.camera.updateProjectionMatrix();
      }
      return;
    }

    if (this.state === 'FINISHED') {
      this.finishOrbitAngle += safeDt * 0.42;
      const dist = 11.2;
      const targetPos = new THREE.Vector3(
        cp.x + Math.sin(this.finishOrbitAngle) * dist,
        cp.y + 4.2,
        cp.z + Math.cos(this.finishOrbitAngle) * dist
      );
      this.cameraPos.lerp(targetPos, Math.min(1, safeDt * 2.8));
      this.cameraLook.lerp(new THREE.Vector3(cp.x, cp.y + 1.2, cp.z), Math.min(1, safeDt * 5));
      this.camera.position.copy(this.cameraPos);
      this.camera.lookAt(this.cameraLook);
      return;
    }

    if (this.cameraMode === 2) {
      this.camera.position.set(cp.x + fx * 0.65, cp.y + 1.62, cp.z + fz * 0.65);
      this.camera.lookAt(cp.x + fx * 26, cp.y + 1.25, cp.z + fz * 26);
      return;
    }

    const isPortrait = this.camera.aspect < 1.0;
    const baseDist = this.cameraMode === 1 ? 6.8 : 9.4;
    const dist = baseDist + (isPortrait ? 1.8 : 0);
    const height = (this.cameraMode === 1 ? 3.1 : 4.25) + (isPortrait ? 0.65 : 0);
    const speedZoom = THREE.MathUtils.clamp(this.car.speed / 45, 0, 1) * 1.4;

    const desiredPos = new THREE.Vector3(
      cp.x - fx * (dist + speedZoom),
      cp.y + height,
      cp.z - fz * (dist + speedZoom)
    );
    const desiredLook = new THREE.Vector3(
      cp.x + fx * 7.5,
      cp.y + 1.35,
      cp.z + fz * 7.5
    );

    const smoothPos = Math.min(1, safeDt * 8.2);
    const smoothLook = Math.min(1, safeDt * 12);
    this.cameraPos.lerp(desiredPos, smoothPos);
    this.cameraLook.lerp(desiredLook, smoothLook);
    this.camera.position.copy(this.cameraPos);
    this.camera.lookAt(this.cameraLook);

    const baseFov = isPortrait ? THREE.MathUtils.lerp(80, 62, Math.max(0.35, this.camera.aspect)) : 61;
    const targetFov = baseFov + THREE.MathUtils.clamp(this.car.speed / 48, 0, 1) * 11;
    this.camera.fov = THREE.MathUtils.lerp(this.camera.fov, targetFov, safeDt * 6);
    this.camera.updateProjectionMatrix();
  }

  updateSnowfall(dt) {
    const pos = this.snowPoints.geometry.attributes.position.array;
    const center = this.car.position;
    const half = this.snowSpread / 2;

    for (let i = 0; i < this.snowCount; i++) {
      let x = pos[i * 3];
      let y = pos[i * 3 + 1];
      let z = pos[i * 3 + 2];

      y -= this.snowSpeeds[i] * dt;
      x += this.snowDrifts[i] * dt;
      z += Math.sin(y * 0.15 + i) * 1.2 * dt;

      if (y < center.y - 4) y = center.y + this.snowHeight - Math.random() * 6;
      if (x - center.x > half) x -= this.snowSpread;
      if (x - center.x < -half) x += this.snowSpread;
      if (z - center.z > half) z -= this.snowSpread;
      if (z - center.z < -half) z += this.snowSpread;

      pos[i * 3] = x;
      pos[i * 3 + 1] = y;
      pos[i * 3 + 2] = z;
    }
    this.snowPoints.geometry.attributes.position.needsUpdate = true;
  }

  renderMinimap() {
    const ctx = this.minimapCtx;
    if (!ctx || !this.minimapBgCanvas || !this._mapProj) return;
    const { w, h, minX, minZ, scale, offsetX, offsetY } = this._mapProj;
    ctx.clearRect(0, 0, w, h);
    ctx.drawImage(this.minimapBgCanvas, 0, 0);

    const mx = w - (offsetX + (this.car.position.x - minX) * scale);
    const my = h - (offsetY + (this.car.position.z - minZ) * scale);
    ctx.save();
    ctx.translate(mx, my);
    // Direção do carro no minimapa: (dmx, dmy) = (-sin(yaw), -cos(yaw)).
    // A seta aponta para (0, -7) em rot=0; ctx.rotate(theta) mapeia (0, -1) -> (sin(theta), -cos(theta)).
    ctx.rotate(-this.car.yaw);
    ctx.fillStyle = '#ff5722';
    ctx.strokeStyle = '#ffffff';
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.moveTo(0, -7);
    ctx.lineTo(5.5, 5.5);
    ctx.lineTo(0, 3);
    ctx.lineTo(-5.5, 5.5);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();
    ctx.restore();
  }

  animate(now) {
    this.rafId = requestAnimationFrame(this.animate);
    const rawDt = (now - this.lastFrameTime) / 1000;
    const dt = Math.min(0.05, Math.max(0.001, rawDt));
    this.lastFrameTime = now;
    this.elapsedClock += dt;

    this._fpsFrames++;
    this._fpsAccum += rawDt;
    if (this._fpsAccum >= 0.4) {
      this.fps = this._fpsFrames / this._fpsAccum;
      this._fpsFrames = 0;
      this._fpsAccum = 0;
    }

    const canDrive = this.state === 'RACING';
    this.car.update(dt, this.input, canDrive, (strength) => {
      this.audio.playBump(strength);
    });

    this.updateRaceLogic(dt);
    this.updateCamera(dt);
    this.updateSnowfall(dt);

    // Mantém o céu centralizado na câmera e anima nuvens + vento nas árvores/bandeiras
    this.skyDome.mesh.position.copy(this.camera.position);
    this.skyDome.uniforms.uTime.value = this.elapsedClock;
    this.track.update(this.elapsedClock);

    // Atualiza sol para acompanhar sombra ampla ao redor do carro
    this.sun.position.copy(this.car.position).addScaledVector(this.sunDir, 155);
    this.sun.target.position.copy(this.car.position);

    // Som procedural do motor e derrapagem
    const isPausedAudio = this.state === 'MENU';
    const throttle = this.input.forward && (this.state === 'RACING' || this.state === 'COUNTDOWN') ? 1 : 0;
    this.audio.setEngineState(
      this.car.rpmNorm,
      throttle,
      this.state === 'RACING' ? this.car.driftIntensity : 0,
      isPausedAudio
    );

    // 1) Atualiza textura de reflexo planar (oculta lago, gelo, sombras de contato e partículas)
    this.reflector.updateTime(this.elapsedClock);
    if (!this._reflHidden) {
      const baseHidden = this.track.reflectionHiddenMeshes || this.track.reflectiveMeshes;
      this._reflHidden = [...baseHidden, this.snowPoints, this.car.particlesMesh, this.car.skidMesh];
    }
    this.reflector.render(this.renderer, this.scene, this.camera, this._reflHidden);

    // 2) Renderiza cena HDR + SSAO + Dispersão + Luz Volumétrica + Motion Blur + Bloom + Correção de Cor
    const speedNorm = this.state === 'RACING' ? THREE.MathUtils.clamp(this.car.speed / 46, 0, 1) : 0;
    const isChaseCam = this.state === 'RACING' && this.cameraMode !== 2;
    this.postProcessor.render({
      sunDir: this.sunDir,
      speedNorm,
      isChaseCam,
    });

    if (this.state === 'RACING' || this.state === 'COUNTDOWN') {
      this.renderMinimap();
    }

    if (this.callbacks.onTelemetry) {
      let countdownText = '';
      if (this.state === 'COUNTDOWN') {
        countdownText = String(Math.max(1, Math.ceil(this.countdownTimer)));
      } else if (this.goBannerTimer > 0) {
        countdownText = 'VAI!';
      }

      this.callbacks.onTelemetry({
        state: this.state,
        elapsedMs: this.elapsedMs,
        currentLap: this.currentLap,
        totalLaps: TOTAL_LAPS,
        speedKmh: this.car.speedKmh,
        gear: this.car.gear,
        rpmNorm: this.car.rpmNorm,
        isDrifting: this.car.isDrifting,
        offRoad: this.car.offRoad,
        wrongWay: this.wrongWay,
        turnWarning: this.turnWarning,
        flashBanner: this.flashBanner,
        countdownText,
        fps: Math.round(this.fps),
      });
    }
  }

  destroy() {
    cancelAnimationFrame(this.rafId);
    window.removeEventListener('resize', this.onResize);
    window.removeEventListener('orientationchange', this.onOrientationChange);
    window.removeEventListener('keydown', this.onKeyDown);
    window.removeEventListener('keyup', this.onKeyUp);
    window.removeEventListener('blur', this.onBlur);
    this.postProcessor.dispose();
    this.reflector.dispose();
    this.hdri.dispose();
    this.renderer.dispose();
  }
}
