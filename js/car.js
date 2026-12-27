import * as THREE from 'three';
import {
  createCarMicroRoughnessMap,
  createSoftTrackMarkTexture,
} from './noise.js';

export const DEFAULT_CAR_CUSTOM = {
  primaryColor: '#0c3e98',
  accentColor: '#ff5722',
  rimColor: '#f4f7fa',
  liveryStyle: 0, // 0: Faixas WRC, 1: Faixa Central, 2: Bicolor, 3: Sólida
};

function createSnowParticleTexture() {
  const canvas = document.createElement('canvas');
  canvas.width = 64;
  canvas.height = 64;
  const ctx = canvas.getContext('2d');
  const g = ctx.createRadialGradient(32, 32, 1, 32, 32, 30);
  g.addColorStop(0.0, 'rgba(225, 238, 252, 0.72)');
  g.addColorStop(0.45, 'rgba(215, 232, 248, 0.34)');
  g.addColorStop(1.0, 'rgba(215, 232, 248, 0.0)');
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, 64, 64);
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

function createContactShadowTexture() {
  const canvas = document.createElement('canvas');
  canvas.width = 128;
  canvas.height = 256;
  const ctx = canvas.getContext('2d');
  ctx.clearRect(0, 0, 128, 256);

  ctx.save();
  ctx.translate(64, 128);
  ctx.scale(1, 2.05);
  const g = ctx.createRadialGradient(0, 0, 14, 0, 0, 56);
  g.addColorStop(0, 'rgba(4, 12, 26, 0.76)');
  g.addColorStop(0.55, 'rgba(6, 18, 36, 0.44)');
  g.addColorStop(1, 'rgba(6, 18, 36, 0.0)');
  ctx.fillStyle = g;
  ctx.beginPath();
  ctx.arc(0, 0, 56, 0, Math.PI * 2);
  ctx.fill();
  ctx.restore();

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

function createPlateTexture() {
  const canvas = document.createElement('canvas');
  canvas.width = 256;
  canvas.height = 64;
  const ctx = canvas.getContext('2d');
  ctx.fillStyle = '#f8fafc';
  ctx.fillRect(0, 0, 256, 64);
  ctx.fillStyle = '#0f4c9c';
  ctx.fillRect(0, 0, 34, 64);
  ctx.strokeStyle = '#0f172a';
  ctx.lineWidth = 4;
  ctx.strokeRect(2, 2, 252, 60);
  ctx.fillStyle = '#0f172a';
  ctx.font = '900 36px "Segoe UI", Arial, sans-serif';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText('WRC 26', 142, 34);
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

function createVolumetricBeamMaterial() {
  return new THREE.ShaderMaterial({
    transparent: true,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
    side: THREE.DoubleSide,
    uniforms: {
      uColor: { value: new THREE.Color(0xfff4d4) },
      uOpacity: { value: 0.14 },
    },
    vertexShader: /* glsl */ `
      varying vec2 vUv;
      varying vec3 vNormalView;
      varying vec3 vViewPos;
      void main() {
        vUv = uv;
        vec4 mvPos = modelViewMatrix * vec4(position, 1.0);
        vViewPos = -mvPos.xyz;
        vNormalView = normalize(normalMatrix * normal);
        gl_Position = projectionMatrix * mvPos;
      }
    `,
    fragmentShader: /* glsl */ `
      uniform vec3 uColor;
      uniform float uOpacity;
      varying vec2 vUv;
      varying vec3 vNormalView;
      varying vec3 vViewPos;
      void main() {
        float distFade = smoothstep(0.0, 0.75, vUv.y) * smoothstep(1.0, 0.88, vUv.y);
        float edge = abs(dot(normalize(vNormalView), normalize(vViewPos)));
        float softEdge = pow(edge, 1.6);
        float alpha = distFade * softEdge * uOpacity;
        gl_FragColor = vec4(uColor * alpha * 1.4, alpha);
      }
    `,
  });
}

function injectCarLiveryShader(material, liveryUniforms) {
  material.onBeforeCompile = (shader) => {
    shader.uniforms.uPrimaryColor = liveryUniforms.uPrimaryColor;
    shader.uniforms.uAccentColor = liveryUniforms.uAccentColor;
    shader.uniforms.uLiveryStyle = liveryUniforms.uLiveryStyle;

    shader.vertexShader = shader.vertexShader
      .replace(
        '#include <common>',
        /* glsl */ `
        #include <common>
        varying vec3 vCarLocalPos;
        `
      )
      .replace(
        '#include <begin_vertex>',
        /* glsl */ `
        #include <begin_vertex>
        vCarLocalPos = position;
        `
      );

    shader.fragmentShader = shader.fragmentShader
      .replace(
        '#include <common>',
        /* glsl */ `
        #include <common>
        uniform vec3 uPrimaryColor;
        uniform vec3 uAccentColor;
        uniform float uLiveryStyle;
        varying vec3 vCarLocalPos;
        `
      )
      .replace(
        '#include <color_fragment>',
        /* glsl */ `
        #include <color_fragment>
        vec3 baseCol = uPrimaryColor;
        vec3 whiteCol = vec3(0.95, 0.97, 1.0);
        vec3 liveryCol = baseCol;
        vec3 lp = vCarLocalPos;

        if (uLiveryStyle < 0.5) {
          // 0: Faixas WRC diagonais limpas nas laterais + acento no capô
          float diag = lp.z + (lp.y - 0.75) * 1.45;
          float sideMask = smoothstep(0.68, 0.78, abs(lp.x));
          float bandWhite = smoothstep(-0.34, -0.31, diag) * (1.0 - smoothstep(-0.12, -0.09, diag));
          float bandAccent = smoothstep(-0.08, -0.05, diag) * (1.0 - smoothstep(0.16, 0.19, diag));
          float hoodStripe = smoothstep(0.55, 0.85, lp.z) * (1.0 - smoothstep(0.28, 0.31, abs(lp.x)));
          liveryCol = mix(liveryCol, whiteCol, bandWhite * sideMask * 0.95);
          liveryCol = mix(liveryCol, uAccentColor, max(bandAccent * sideMask, hoodStripe * 0.92));
        } else if (uLiveryStyle < 1.5) {
          // 1: Faixa Central dupla esportiva de ponta a ponta
          float ax = abs(lp.x);
          float mainStripe = 1.0 - smoothstep(0.26, 0.28, ax);
          float pinStripe = smoothstep(0.32, 0.335, ax) * (1.0 - smoothstep(0.38, 0.395, ax));
          liveryCol = mix(liveryCol, whiteCol, mainStripe * 0.95);
          liveryCol = mix(liveryCol, uAccentColor, pinStripe * 0.98);
        } else if (uLiveryStyle < 2.5) {
          // 2: Bicolor esportivo (frente/parte inferior na cor de destaque + filete branco)
          float split = lp.y + lp.z * 0.16 - 0.78;
          float lowerMask = 1.0 - smoothstep(-0.01, 0.01, split);
          float pinWhite = smoothstep(-0.055, -0.04, split) * (1.0 - smoothstep(-0.01, 0.005, split));
          liveryCol = mix(liveryCol, uAccentColor, lowerMask);
          liveryCol = mix(liveryCol, whiteCol, pinWhite * 0.95);
        }
        // 3: Cor sólida metálica pura

        diffuseColor.rgb = liveryCol;
        `
      );
  };
}

export class RallyCar {
  constructor(scene, track) {
    this.scene = scene;
    this.track = track;

    this.root = new THREE.Group();
    this.slopeGroup = new THREE.Group();
    this.bodyPivot = new THREE.Group();
    this.root.add(this.slopeGroup);
    this.slopeGroup.add(this.bodyPivot);
    this.scene.add(this.root);

    this.wheels = [];
    this.frontWheelSteerGroups = [];
    this.brakeLightMat = null;
    this.reverseLightMat = null;
    this.backfireFlames = [];
    this.backfireTimer = 0;
    this.lastGear = 1;

    this.paintMaterials = [];
    this.headlightBeams = [];
    this.contactShadow = null;
    this.microRoughnessMap = createCarMicroRoughnessMap(256);

    this.customization = { ...DEFAULT_CAR_CUSTOM };
    this.liveryUniforms = {
      uPrimaryColor: { value: new THREE.Color(DEFAULT_CAR_CUSTOM.primaryColor) },
      uAccentColor: { value: new THREE.Color(DEFAULT_CAR_CUSTOM.accentColor) },
      uLiveryStyle: { value: DEFAULT_CAR_CUSTOM.liveryStyle },
    };

    this.position = new THREE.Vector3();
    this.velocity = new THREE.Vector3();
    this.yaw = 0;
    this.steerAngle = 0;
    this.wheelSpin = 0;
    this.trackIdx = 0;
    this.lastTrackInfo = null;

    this.speed = 0;
    this.speedKmh = 0;
    this.forwardSpeed = 0;
    this.lateralSpeed = 0;
    this.driftIntensity = 0;
    this.offRoad = false;
    this.gear = 1;
    this.rpmNorm = 0.2;
    this.isBraking = false;
    this.isReversing = false;
    this.isDrifting = false;

    this.bodyRoll = 0;
    this.bodyPitch = 0;
    this.groundPitch = 0;

    this.buildModel();
    this.buildSnowParticles();
    this.buildSkidMarks();
    this.applyCustomization(this.customization);
    this.resetToStart();
  }

  buildModel() {
    this.bodyMainMat = new THREE.MeshStandardMaterial({
      color: 0xffffff,
      roughnessMap: this.microRoughnessMap,
      roughness: 1.0,
      metalness: 0.62,
      envMapIntensity: 1.55,
    });
    injectCarLiveryShader(this.bodyMainMat, this.liveryUniforms);

    this.bodySolidMat = new THREE.MeshStandardMaterial({
      color: DEFAULT_CAR_CUSTOM.primaryColor,
      roughnessMap: this.microRoughnessMap,
      roughness: 1.0,
      metalness: 0.66,
      envMapIntensity: 1.55,
    });

    this.accentMat = new THREE.MeshStandardMaterial({
      color: DEFAULT_CAR_CUSTOM.accentColor,
      roughnessMap: this.microRoughnessMap,
      roughness: 1.0,
      metalness: 0.35,
      envMapIntensity: 1.25,
    });

    this.rimMat = new THREE.MeshStandardMaterial({
      color: DEFAULT_CAR_CUSTOM.rimColor,
      roughness: 0.24,
      metalness: 0.45,
      envMapIntensity: 1.4,
    });

    this.paintMaterials.push(this.bodyMainMat, this.bodySolidMat, this.accentMat);

    const carbonMat = new THREE.MeshStandardMaterial({
      color: 0x151b23,
      roughness: 0.45,
      metalness: 0.42,
      envMapIntensity: 0.85,
    });

    // Vidros na cor preta profunda brilhante (sem parecer espelho azul/branco)
    const glassMat = new THREE.MeshStandardMaterial({
      color: 0x05070a,
      roughness: 0.08,
      metalness: 0.16,
      envMapIntensity: 0.65,
      side: THREE.DoubleSide,
    });

    const trimBlackMat = new THREE.MeshStandardMaterial({
      color: 0x090b0f,
      roughness: 0.6,
      metalness: 0.2,
    });

    const headlightMat = new THREE.MeshStandardMaterial({
      color: 0xfff8e1,
      emissive: 0xfff3c4,
      emissiveIntensity: 3.4,
      roughness: 0.1,
    });
    this.brakeLightMat = new THREE.MeshStandardMaterial({
      color: 0x991b1b,
      emissive: 0xef4444,
      emissiveIntensity: 0.8,
      roughness: 0.18,
    });
    this.reverseLightMat = new THREE.MeshStandardMaterial({
      color: 0xdbeafe,
      emissive: 0xffffff,
      emissiveIntensity: 0.0,
      roughness: 0.2,
    });
    const chromeMat = new THREE.MeshStandardMaterial({
      color: 0xdbe4ee,
      metalness: 0.94,
      roughness: 0.14,
      envMapIntensity: 1.8,
    });

    // Sombra de contato (AO sob o chassi)
    this.contactShadow = new THREE.Mesh(
      new THREE.PlaneGeometry(2.85, 5.25),
      new THREE.MeshBasicMaterial({
        map: createContactShadowTexture(),
        transparent: true,
        depthWrite: false,
        polygonOffset: true,
        polygonOffsetFactor: -3,
      })
    );
    this.contactShadow.rotation.x = -Math.PI / 2;
    this.contactShadow.position.set(0, 0.075, 0);
    this.slopeGroup.add(this.contactShadow);

    // Chassi e assoalho em fibra de carbono
    const underbody = new THREE.Mesh(new THREE.BoxGeometry(1.94, 0.22, 4.3), carbonMat);
    underbody.position.set(0, 0.38, 0);
    underbody.castShadow = true;
    underbody.receiveShadow = true;
    this.bodyPivot.add(underbody);

    // Carroceria hatchback WRC esculpida com ExtrudeGeometry chanfrada
    // rotateY(-PI/2) mapeia (x_shape, y_shape, z_ext) -> (-z_ext, y_shape, +x_shape)
    const profile = new THREE.Shape();
    profile.moveTo(-2.06, 0.44);
    profile.lineTo(2.04, 0.42);  // assoalho
    profile.lineTo(2.14, 0.62);  // nariz dianteiro
    profile.lineTo(2.02, 0.88);  // ponta do capô
    profile.lineTo(1.06, 1.06);  // base do para-brisa
    profile.lineTo(0.42, 1.56);  // topo dianteiro do teto
    profile.lineTo(-0.98, 1.58); // topo traseiro do teto
    profile.lineTo(-1.86, 1.06); // rampa traseira hatchback contínua
    profile.lineTo(-2.12, 0.72); // para-choque traseiro
    profile.closePath();

    const hullWidth = 1.82;
    const hullGeo = new THREE.ExtrudeGeometry(profile, {
      depth: hullWidth,
      bevelEnabled: true,
      bevelThickness: 0.12,
      bevelSize: 0.07,
      bevelSegments: 3,
    });
    hullGeo.translate(0, 0, -hullWidth / 2);
    hullGeo.rotateY(-Math.PI / 2);
    hullGeo.computeVertexNormals();

    const hull = new THREE.Mesh(hullGeo, this.bodyMainMat);
    hull.castShadow = true;
    hull.receiveShadow = true;
    this.bodyPivot.add(hull);

    // Saias laterais em carbono
    [-1.02, 1.02].forEach((x) => {
      const skirt = new THREE.Mesh(new THREE.BoxGeometry(0.14, 0.16, 2.2), carbonMat);
      skirt.position.set(x, 0.36, 0);
      skirt.castShadow = true;
      this.bodyPivot.add(skirt);
    });

    // Para-lamas alargados (widebody fenders)
    const fenderGeo = new THREE.BoxGeometry(0.24, 0.44, 1.06);
    [
      [-1.02, 0.68, 1.34],
      [1.02, 0.68, 1.34],
      [-1.04, 0.7, -1.34],
      [1.04, 0.7, -1.34],
    ].forEach(([x, y, z]) => {
      const f = new THREE.Mesh(fenderGeo, this.bodySolidMat);
      f.position.set(x, y, z);
      f.castShadow = true;
      f.receiveShadow = true;
      this.bodyPivot.add(f);
    });

    // Acentos nos arcos de roda
    const lipGeo = new THREE.BoxGeometry(0.26, 0.08, 0.92);
    [
      [-1.02, 0.88, 1.34],
      [1.02, 0.88, 1.34],
      [-1.04, 0.9, -1.34],
      [1.04, 0.9, -1.34],
    ].forEach(([x, y, z]) => {
      const lip = new THREE.Mesh(lipGeo, this.accentMat);
      lip.position.set(x, y, z);
      this.bodyPivot.add(lip);
    });

    // --- VIDROS PRETOS POSICIONADOS SOBRE AS FACES CHANFRADAS (sem z-fighting) ---
    // Para-brisa dianteiro (de (z=1.06, y=1.06) até (z=0.42, y=1.56), normal (y=0.788, z=0.616))
    const frontGlassFrame = new THREE.Mesh(new THREE.BoxGeometry(1.68, 0.74, 0.025), trimBlackMat);
    frontGlassFrame.position.set(0, 1.380, 0.794);
    frontGlassFrame.rotation.x = -0.907;
    this.bodyPivot.add(frontGlassFrame);

    const windshield = new THREE.Mesh(new THREE.BoxGeometry(1.60, 0.68, 0.028), glassMat);
    windshield.position.set(0, 1.386, 0.799);
    windshield.rotation.x = -0.907;
    this.bodyPivot.add(windshield);

    // Vidro traseiro hatchback (de (z=-0.98, y=1.58) até (z=-1.86, y=1.06), normal (y=0.861, z=-0.509))
    const rearGlassFrame = new THREE.Mesh(new THREE.BoxGeometry(1.66, 0.82, 0.025), trimBlackMat);
    rearGlassFrame.position.set(0, 1.396, -1.464);
    rearGlassFrame.rotation.x = 1.037;
    this.bodyPivot.add(rearGlassFrame);

    const rearGlass = new THREE.Mesh(new THREE.BoxGeometry(1.56, 0.74, 0.028), glassMat);
    rearGlass.position.set(0, 1.403, -1.470);
    rearGlass.rotation.x = 1.037;
    this.bodyPivot.add(rearGlass);

    // Vidros laterais (mesma transformação rotateY(-PI/2) do chassi, em x = ±1.042)
    const sideWinShape = new THREE.Shape();
    sideWinShape.moveTo(-1.56, 1.12);
    sideWinShape.lineTo(0.84, 1.11);
    sideWinShape.lineTo(0.36, 1.49);
    sideWinShape.lineTo(-0.96, 1.50);
    sideWinShape.closePath();

    const sideWinGeo = new THREE.ShapeGeometry(sideWinShape);
    sideWinGeo.rotateY(-Math.PI / 2);

    const leftWin = new THREE.Mesh(sideWinGeo, glassMat);
    leftWin.position.x = 1.042;
    this.bodyPivot.add(leftWin);

    const rightWin = new THREE.Mesh(sideWinGeo, glassMat);
    rightWin.position.x = -1.042;
    this.bodyPivot.add(rightWin);

    // Coluna B preta fosca dividindo janela dianteira e traseira
    [-1.048, 1.048].forEach((x) => {
      const bPillar = new THREE.Mesh(new THREE.BoxGeometry(0.025, 0.42, 0.11), trimBlackMat);
      bPillar.position.set(x, 1.30, -0.24);
      this.bodyPivot.add(bPillar);
    });

    // Retrovisores aerodinâmicos
    [-1.08, 1.08].forEach((x) => {
      const arm = new THREE.Mesh(new THREE.BoxGeometry(0.22, 0.05, 0.08), carbonMat);
      arm.position.set(x, 1.08, 0.72);
      this.bodyPivot.add(arm);
      const housing = new THREE.Mesh(new THREE.BoxGeometry(0.18, 0.12, 0.18), this.accentMat);
      housing.position.set(x * 1.07, 1.1, 0.68);
      housing.castShadow = true;
      this.bodyPivot.add(housing);
    });

    // Scoop de ar no teto + antena shark-fin + entradas no capô
    const roofScoop = new THREE.Mesh(new THREE.BoxGeometry(0.48, 0.14, 0.62), carbonMat);
    roofScoop.position.set(0, 1.69, 0.08);
    roofScoop.castShadow = true;
    this.bodyPivot.add(roofScoop);

    const fin = new THREE.Mesh(new THREE.BoxGeometry(0.05, 0.18, 0.28), this.accentMat);
    fin.position.set(0, 1.71, -0.78);
    fin.rotation.x = -0.3;
    this.bodyPivot.add(fin);

    const hoodVent = new THREE.Mesh(new THREE.BoxGeometry(0.86, 0.06, 0.42), carbonMat);
    hoodVent.position.set(0, 1.07, 1.38);
    hoodVent.rotation.x = 0.18;
    this.bodyPivot.add(hoodVent);

    // Para-barros vermelhos de rally
    const mudMat = new THREE.MeshStandardMaterial({ color: 0xe11d48, roughness: 0.68 });
    [
      [-0.98, 0.34, -1.82],
      [0.98, 0.34, -1.82],
      [-0.96, 0.34, 0.86],
      [0.96, 0.34, 0.86],
    ].forEach(([x, y, z]) => {
      const flap = new THREE.Mesh(new THREE.BoxGeometry(0.4, 0.34, 0.05), mudMat);
      flap.position.set(x, y, z);
      this.bodyPivot.add(flap);
    });

    // Aerofólio traseiro WRC multi-elemento com suportes swan-neck
    const strutGeo = new THREE.BoxGeometry(0.08, 0.48, 0.32);
    [-0.56, 0.56].forEach((x) => {
      const s = new THREE.Mesh(strutGeo, carbonMat);
      s.position.set(x, 1.58, -1.52);
      s.rotation.x = -0.32;
      s.castShadow = true;
      this.bodyPivot.add(s);
    });
    const mainWing = new THREE.Mesh(new THREE.BoxGeometry(1.98, 0.09, 0.44), this.accentMat);
    mainWing.position.set(0, 1.76, -1.78);
    mainWing.rotation.x = 0.16;
    mainWing.castShadow = true;
    this.bodyPivot.add(mainWing);

    const upperFlap = new THREE.Mesh(new THREE.BoxGeometry(1.94, 0.05, 0.18), carbonMat);
    upperFlap.position.set(0, 1.84, -1.94);
    upperFlap.rotation.x = 0.38;
    this.bodyPivot.add(upperFlap);

    [-1.0, 1.0].forEach((x) => {
      const ep = new THREE.Mesh(new THREE.BoxGeometry(0.06, 0.36, 0.6), this.bodySolidMat);
      ep.position.set(x, 1.74, -1.82);
      ep.castShadow = true;
      this.bodyPivot.add(ep);
    });

    // Difusor traseiro com 4 aletas verticais
    const diffuser = new THREE.Mesh(new THREE.BoxGeometry(1.82, 0.24, 0.28), carbonMat);
    diffuser.position.set(0, 0.4, -2.14);
    this.bodyPivot.add(diffuser);
    [-0.6, -0.2, 0.2, 0.6].forEach((x) => {
      const f = new THREE.Mesh(new THREE.BoxGeometry(0.05, 0.24, 0.32), carbonMat);
      f.position.set(x, 0.4, -2.16);
      this.bodyPivot.add(f);
    });

    // Escapamento duplo cromado + chamas de backfire
    const flameMat = new THREE.MeshBasicMaterial({
      color: 0xff9800,
      transparent: true,
      opacity: 0.9,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
    });
    [-0.44, 0.44].forEach((x) => {
      const pipe = new THREE.Mesh(new THREE.CylinderGeometry(0.075, 0.085, 0.32, 12), chromeMat);
      pipe.rotation.x = Math.PI / 2;
      pipe.position.set(x, 0.42, -2.26);
      this.bodyPivot.add(pipe);

      const flame = new THREE.Mesh(new THREE.ConeGeometry(0.09, 0.52, 8), flameMat);
      flame.rotation.x = -Math.PI / 2;
      flame.position.set(x, 0.42, -2.56);
      flame.visible = false;
      this.bodyPivot.add(flame);
      this.backfireFlames.push(flame);
    });

    // Placa traseira "WRC 26"
    const plate = new THREE.Mesh(
      new THREE.PlaneGeometry(0.68, 0.17),
      new THREE.MeshStandardMaterial({ map: createPlateTexture(), roughness: 0.4 })
    );
    plate.rotation.y = Math.PI;
    plate.position.set(0, 0.72, -2.21);
    this.bodyPivot.add(plate);

    // Lanternas traseiras LED em barra C + luz de ré
    [-0.7, 0.7].forEach((x) => {
      const bar = new THREE.Mesh(new THREE.BoxGeometry(0.52, 0.12, 0.06), this.brakeLightMat);
      bar.position.set(x, 0.92, -2.16);
      this.bodyPivot.add(bar);
      const vert = new THREE.Mesh(new THREE.BoxGeometry(0.1, 0.24, 0.06), this.brakeLightMat);
      vert.position.set(x + Math.sign(x) * 0.21, 0.84, -2.16);
      this.bodyPivot.add(vert);
    });
    const centerBrake = new THREE.Mesh(new THREE.BoxGeometry(0.58, 0.05, 0.05), this.brakeLightMat);
    centerBrake.position.set(0, 1.56, -1.56);
    this.bodyPivot.add(centerBrake);

    const revLight = new THREE.Mesh(new THREE.BoxGeometry(0.28, 0.08, 0.05), this.reverseLightMat);
    revLight.position.set(0, 0.56, -2.21);
    this.bodyPivot.add(revLight);

    // Frente esportiva: splitter, grade com intercooler, faróis LED e barra auxiliar
    const splitter = new THREE.Mesh(new THREE.BoxGeometry(2.08, 0.07, 0.42), carbonMat);
    splitter.position.set(0, 0.34, 2.08);
    this.bodyPivot.add(splitter);

    const grille = new THREE.Mesh(new THREE.BoxGeometry(1.18, 0.26, 0.08), carbonMat);
    grille.position.set(0, 0.56, 2.16);
    this.bodyPivot.add(grille);

    const intercooler = new THREE.Mesh(new THREE.BoxGeometry(0.84, 0.18, 0.05), chromeMat);
    intercooler.position.set(0, 0.55, 2.18);
    this.bodyPivot.add(intercooler);

    const beamGeo = new THREE.CylinderGeometry(0.22, 1.55, 11.0, 16, 1, true);
    beamGeo.translate(0, -5.5, 0);
    beamGeo.rotateX(-Math.PI / 2);
    const beamMat = createVolumetricBeamMaterial();

    [-0.68, 0.68].forEach((x) => {
      const hl = new THREE.Mesh(new THREE.BoxGeometry(0.44, 0.15, 0.08), headlightMat);
      hl.position.set(x, 0.78, 2.12);
      this.bodyPivot.add(hl);

      const beam = new THREE.Mesh(beamGeo, beamMat);
      beam.position.set(x, 0.78, 2.18);
      beam.rotation.x = 0.06;
      this.bodyPivot.add(beam);
      this.headlightBeams.push(beam);
    });

    const podBar = new THREE.Mesh(new THREE.BoxGeometry(1.16, 0.12, 0.22), carbonMat);
    podBar.position.set(0, 0.99, 2.02);
    this.bodyPivot.add(podBar);
    [-0.4, -0.135, 0.135, 0.4].forEach((x) => {
      const lamp = new THREE.Mesh(new THREE.CylinderGeometry(0.105, 0.105, 0.12, 12), headlightMat);
      lamp.rotation.x = Math.PI / 2;
      lamp.position.set(x, 0.99, 2.11);
      this.bodyPivot.add(lamp);
    });

    // 4 Rodas de rally com aro vazado, raios visíveis, cubo central colorido, discos e pinças
    const tireGeo = new THREE.CylinderGeometry(0.415, 0.415, 0.36, 22);
    tireGeo.rotateZ(Math.PI / 2);
    const tireMat = new THREE.MeshStandardMaterial({ color: 0x14171c, roughness: 0.92 });

    const barrelGeo = new THREE.CylinderGeometry(0.25, 0.25, 0.34, 18);
    barrelGeo.rotateZ(Math.PI / 2);
    const barrelMat = new THREE.MeshStandardMaterial({ color: 0x1e2530, roughness: 0.55, metalness: 0.5 });

    const rimLipGeo = new THREE.TorusGeometry(0.26, 0.032, 8, 22);
    rimLipGeo.rotateY(Math.PI / 2);

    const hubGeo = new THREE.CylinderGeometry(0.075, 0.075, 0.39, 10);
    hubGeo.rotateZ(Math.PI / 2);

    const discGeo = new THREE.CylinderGeometry(0.2, 0.2, 0.05, 16);
    discGeo.rotateZ(Math.PI / 2);
    const discMat = new THREE.MeshStandardMaterial({ color: 0x94a3b8, metalness: 0.9, roughness: 0.28 });
    const caliperMat = new THREE.MeshStandardMaterial({ color: 0xef4444, roughness: 0.35 });
    const spokeGeo = new THREE.BoxGeometry(0.055, 0.49, 0.055);

    const wheelCoords = [
      { x: -0.98, y: 0.415, z: 1.34, front: true },
      { x: 0.98, y: 0.415, z: 1.34, front: true },
      { x: -1.0, y: 0.415, z: -1.34, front: false },
      { x: 1.0, y: 0.415, z: -1.34, front: false },
    ];

    wheelCoords.forEach((wc) => {
      const steerGroup = new THREE.Group();
      steerGroup.position.set(wc.x, wc.y, wc.z);
      const outerX = Math.sign(wc.x) * 0.165;

      const spinGroup = new THREE.Group();
      const tire = new THREE.Mesh(tireGeo, tireMat);
      tire.castShadow = true;
      const barrel = new THREE.Mesh(barrelGeo, barrelMat);
      const lip = new THREE.Mesh(rimLipGeo, this.rimMat);
      lip.position.x = outerX;
      const hub = new THREE.Mesh(hubGeo, this.accentMat);
      const disc = new THREE.Mesh(discGeo, discMat);
      disc.position.x = Math.sign(wc.x) * 0.06;
      spinGroup.add(tire, barrel, lip, hub, disc);

      for (let s = 0; s < 5; s++) {
        const spoke = new THREE.Mesh(spokeGeo, this.rimMat);
        spoke.position.x = outerX;
        spoke.rotation.x = (s * Math.PI) / 5;
        spinGroup.add(spoke);
      }

      const caliper = new THREE.Mesh(new THREE.BoxGeometry(0.11, 0.14, 0.16), caliperMat);
      caliper.position.set(Math.sign(wc.x) * 0.065, 0.08, -0.14);
      steerGroup.add(spinGroup, caliper);
      this.slopeGroup.add(steerGroup);

      this.wheels.push(spinGroup);
      if (wc.front) this.frontWheelSteerGroups.push(steerGroup);
    });
  }

  applyCustomization(custom = {}) {
    this.customization = {
      primaryColor: custom.primaryColor || DEFAULT_CAR_CUSTOM.primaryColor,
      accentColor: custom.accentColor || DEFAULT_CAR_CUSTOM.accentColor,
      rimColor: custom.rimColor || DEFAULT_CAR_CUSTOM.rimColor,
      liveryStyle: Number.isFinite(Number(custom.liveryStyle))
        ? Math.max(0, Math.min(3, Math.round(Number(custom.liveryStyle))))
        : DEFAULT_CAR_CUSTOM.liveryStyle,
    };

    this.liveryUniforms.uPrimaryColor.value.set(this.customization.primaryColor);
    this.liveryUniforms.uAccentColor.value.set(this.customization.accentColor);
    this.liveryUniforms.uLiveryStyle.value = this.customization.liveryStyle;

    if (this.bodySolidMat) this.bodySolidMat.color.set(this.customization.primaryColor);
    if (this.accentMat) this.accentMat.color.set(this.customization.accentColor);
    if (this.rimMat) this.rimMat.color.set(this.customization.rimColor);
  }

  getCustomization() {
    return { ...this.customization };
  }

  applyGraphicsSettings(settings) {
    const useRough = Boolean(settings.roughnessMap);
    const useHDRI = Boolean(settings.hdriSky);
    this.paintMaterials.forEach((mat, idx) => {
      mat.roughnessMap = useRough ? this.microRoughnessMap : null;
      mat.roughness = useRough ? 1.0 : idx < 2 ? 0.24 : 0.3;
      mat.envMapIntensity = useHDRI ? (idx < 2 ? 1.55 : 1.25) : 0.22;
      mat.needsUpdate = true;
    });
    if (this.contactShadow) {
      this.contactShadow.visible = Boolean(settings.ao);
    }
    this.headlightBeams.forEach((beam) => {
      beam.visible = Boolean(settings.volumetricLight);
    });
  }

  buildSnowParticles() {
    this.particleCount = 240;
    this.particlePos = new Float32Array(this.particleCount * 3);
    this.particleVel = [];
    this.particleLife = new Float32Array(this.particleCount);
    this.particleCursor = 0;

    for (let i = 0; i < this.particleCount; i++) {
      this.particlePos[i * 3 + 1] = -999;
      this.particleVel.push(new THREE.Vector3());
      this.particleLife[i] = 0;
    }

    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(this.particlePos, 3));

    const mat = new THREE.PointsMaterial({
      map: createSnowParticleTexture(),
      color: 0xd0e0f2,
      size: 1.9,
      transparent: true,
      opacity: 0.42,
      depthWrite: false,
    });
    this.particlesMesh = new THREE.Points(geo, mat);
    this.particlesMesh.frustumCulled = false;
    this.scene.add(this.particlesMesh);
  }

  buildSkidMarks() {
    this.skidCount = 260;
    this.skidCursor = 0;
    this.skidAccum = 0;
    const geo = new THREE.PlaneGeometry(0.46, 1.55);
    geo.rotateX(-Math.PI / 2);
    const mat = new THREE.MeshBasicMaterial({
      map: createSoftTrackMarkTexture(),
      transparent: true,
      opacity: 0.28,
      depthWrite: false,
      polygonOffset: true,
      polygonOffsetFactor: -2,
    });
    this.skidMesh = new THREE.InstancedMesh(geo, mat, this.skidCount);
    this.skidMesh.frustumCulled = false;
    const hidden = new THREE.Matrix4().makeTranslation(0, -999, 0);
    for (let i = 0; i < this.skidCount; i++) {
      this.skidMesh.setMatrixAt(i, hidden);
    }
    this.scene.add(this.skidMesh);
  }

  resetToStart() {
    const start = this.track.getStartTransform();
    this.position.copy(start.position);
    this.velocity.set(0, 0, 0);
    this.yaw = start.yaw;
    this.steerAngle = 0;
    this.trackIdx = start.idx;
    this.speed = 0;
    this.speedKmh = 0;
    this.forwardSpeed = 0;
    this.lateralSpeed = 0;
    this.driftIntensity = 0;
    this.isDrifting = false;
    this.isReversing = false;
    this.bodyRoll = 0;
    this.bodyPitch = 0;
    this.gear = 1;
    this.lastGear = 1;
    this.backfireTimer = 0;
    this.rpmNorm = 0.2;
    this.lastTrackInfo = this.track.getTrackInfoAt(this.position.x, this.position.z, this.trackIdx);

    const hidden = new THREE.Matrix4().makeTranslation(0, -999, 0);
    for (let i = 0; i < this.skidCount; i++) {
      this.skidMesh.setMatrixAt(i, hidden);
    }
    this.skidMesh.instanceMatrix.needsUpdate = true;

    this.syncVisuals(0);
  }

  repositionOnTrack() {
    const info = this.track.getTrackInfoAt(this.position.x, this.position.z, this.trackIdx);
    this.position.set(info.point.x, info.height + 0.08, info.point.z);
    this.velocity.set(0, 0, 0);
    this.yaw = Math.atan2(info.tangent.x, info.tangent.z);
    this.steerAngle = 0;
    this.trackIdx = info.idx;
    this.lastTrackInfo = info;
    this.syncVisuals(0);
  }

  spawnSnowParticle(x, y, z, vx, vy, vz, life) {
    const i = this.particleCursor;
    this.particleCursor = (this.particleCursor + 1) % this.particleCount;
    this.particlePos[i * 3] = x;
    this.particlePos[i * 3 + 1] = y;
    this.particlePos[i * 3 + 2] = z;
    this.particleVel[i].set(vx, vy, vz);
    this.particleLife[i] = life;
  }

  addSkidMark(x, y, z, yaw) {
    if (!this._skidDummy) this._skidDummy = new THREE.Object3D();
    const dummy = this._skidDummy;
    dummy.position.set(x, y + 0.068, z);
    dummy.rotation.set(0, yaw, 0);
    dummy.scale.set(1, 1, 1);
    dummy.updateMatrix();
    this.skidMesh.setMatrixAt(this.skidCursor, dummy.matrix);
    this.skidCursor = (this.skidCursor + 1) % this.skidCount;
    this.skidMesh.instanceMatrix.needsUpdate = true;
  }

  update(dt, input, canDrive, onBump) {
    const safeDt = Math.min(0.05, Math.max(0.001, dt));

    let fx = Math.sin(this.yaw);
    let fz = Math.cos(this.yaw);
    let rx = -Math.cos(this.yaw);
    let rz = Math.sin(this.yaw);

    let vFwd = this.velocity.x * fx + this.velocity.z * fz;
    let vLat = this.velocity.x * rx + this.velocity.z * rz;

    const throttle = canDrive && input.forward ? 1 : 0;
    const braking = canDrive && input.backward ? 1 : 0;
    const handbrake = canDrive && input.handbrake;
    const steerInput = canDrive ? (input.left ? 1 : 0) - (input.right ? 1 : 0) : 0;

    this.steerAngle = THREE.MathUtils.lerp(this.steerAngle, steerInput * 0.56, safeDt * 10);
    this.isBraking = braking > 0 && vFwd > 1;
    this.isReversing = vFwd < -0.5;

    const maxForwardSpeed = this.offRoad ? 34 : 47.5;
    const maxReverseSpeed = 16;

    if (throttle > 0) {
      const accel = (this.offRoad ? 20 : 28) * (1 - THREE.MathUtils.clamp(vFwd / maxForwardSpeed, 0, 1) * 0.58);
      vFwd += accel * safeDt;
    }
    if (braking > 0) {
      if (vFwd > 1.2) {
        vFwd -= 34 * safeDt;
      } else {
        vFwd -= 16 * safeDt;
      }
    }
    if (handbrake && vFwd > 0) {
      vFwd -= 12 * safeDt;
    }

    const dragFactor = this.offRoad ? 1.55 : 0.42;
    if (throttle === 0 && braking === 0) {
      vFwd *= Math.max(0, 1 - (dragFactor + 0.35) * safeDt);
    } else if (this.offRoad) {
      vFwd *= Math.max(0, 1 - 0.85 * safeDt);
    }
    vFwd = THREE.MathUtils.clamp(vFwd, -maxReverseSpeed, maxForwardSpeed);

    const absFwd = Math.abs(vFwd);
    const speedFactor = THREE.MathUtils.clamp(absFwd / 7.5, 0, 1);
    const highSpeedTrim = 1 - THREE.MathUtils.clamp((absFwd - 22) / 55, 0, 0.32);
    const turnDir = vFwd >= -0.2 ? 1 : -1;
    const baseTurnRate = handbrake ? 3.25 : 2.38;
    const yawRate = steerInput * baseTurnRate * speedFactor * highSpeedTrim * turnDir;
    this.yaw += yawRate * safeDt;

    fx = Math.sin(this.yaw);
    fz = Math.cos(this.yaw);
    rx = -Math.cos(this.yaw);
    rz = Math.sin(this.yaw);

    const lateralGrip = handbrake ? 1.35 : this.offRoad ? 2.4 : 3.95;
    vLat *= Math.max(0, 1 - lateralGrip * safeDt);

    this.velocity.x = fx * vFwd + rx * vLat;
    this.velocity.z = fz * vFwd + rz * vLat;

    this.position.x += this.velocity.x * safeDt;
    this.position.z += this.velocity.z * safeDt;

    const info = this.track.getTrackInfoAt(this.position.x, this.position.z, this.trackIdx);
    this.trackIdx = info.idx;
    this.offRoad = !info.onRoad;

    const limit = this.track.wallHalfWidth - 1.55;
    if (Math.abs(info.signedOffset) > limit) {
      const sign = Math.sign(info.signedOffset);
      const pushBack = Math.abs(info.signedOffset) - limit;
      this.position.x -= info.right.x * sign * pushBack;
      this.position.z -= info.right.z * sign * pushBack;

      const outVel = this.velocity.x * info.right.x * sign + this.velocity.z * info.right.z * sign;
      if (outVel > 0) {
        this.velocity.x -= info.right.x * sign * outVel * 1.25;
        this.velocity.z -= info.right.z * sign * outVel * 1.25;
        this.velocity.multiplyScalar(0.84);

        if (outVel > 3.5 && typeof onBump === 'function') {
          onBump(Math.min(1, outVel / 18));
        }
        for (let k = 0; k < 5; k++) {
          this.spawnSnowParticle(
            this.position.x + info.right.x * sign * 0.9,
            info.height + 0.5,
            this.position.z + info.right.z * sign * 0.9,
            (Math.random() - 0.5) * 8 - info.right.x * sign * 4,
            2.5 + Math.random() * 4.5,
            (Math.random() - 0.5) * 8 - info.right.z * sign * 4,
            0.5 + Math.random() * 0.35
          );
        }
      }
    }

    const updatedInfo = this.track.getTrackInfoAt(this.position.x, this.position.z, this.trackIdx);
    this.lastTrackInfo = updatedInfo;

    // Acompanhar altura real do acostamento/talude de neve para evitar clipping
    let bankHeight = 0;
    const edgeExcess = Math.abs(updatedInfo.signedOffset) - (this.track.roadHalfWidth - 0.85);
    if (edgeExcess > 0) {
      bankHeight = Math.min(1.25, edgeExcess * 0.44);
    }
    this.position.y = THREE.MathUtils.lerp(
      this.position.y,
      updatedInfo.height + bankHeight + 0.06,
      Math.min(1, safeDt * 20)
    );

    this.forwardSpeed = vFwd;
    this.lateralSpeed = vLat;
    this.speed = Math.hypot(this.velocity.x, this.velocity.z);
    this.speedKmh = Math.round(this.speed * 3.6);
    this.driftIntensity = THREE.MathUtils.clamp(
      (Math.abs(vLat) - 2.0) / 10.5 + (handbrake && this.speed > 5 ? 0.35 : 0),
      0,
      1
    );
    this.isDrifting = this.driftIntensity > 0.25 && this.speed > 7;

    if (vFwd < -0.5) {
      this.gear = 'R';
      this.rpmNorm = THREE.MathUtils.clamp(Math.abs(vFwd) / 15 + 0.15, 0.15, 1);
    } else {
      const kmh = this.speedKmh;
      if (kmh < 28) {
        this.gear = 1;
        this.rpmNorm = 0.22 + (kmh / 28) * 0.72;
      } else if (kmh < 56) {
        this.gear = 2;
        this.rpmNorm = 0.38 + ((kmh - 28) / 28) * 0.58;
      } else if (kmh < 86) {
        this.gear = 3;
        this.rpmNorm = 0.42 + ((kmh - 56) / 30) * 0.54;
      } else if (kmh < 118) {
        this.gear = 4;
        this.rpmNorm = 0.46 + ((kmh - 86) / 32) * 0.5;
      } else if (kmh < 148) {
        this.gear = 5;
        this.rpmNorm = 0.5 + ((kmh - 118) / 30) * 0.46;
      } else {
        this.gear = 6;
        this.rpmNorm = 0.54 + Math.min(0.46, ((kmh - 148) / 34) * 0.46);
      }
      if (!canDrive && input.forward) {
        this.rpmNorm = Math.min(0.95, this.rpmNorm + 0.45);
      }
    }

    if (this.gear !== this.lastGear && typeof this.gear === 'number' && this.speedKmh > 25) {
      this.backfireTimer = 0.12;
    }
    this.lastGear = this.gear;
    if (this.backfireTimer > 0) this.backfireTimer -= safeDt;

    const targetRoll = THREE.MathUtils.clamp(-vLat * 0.011 - steerInput * speedFactor * 0.032, -0.14, 0.14);
    const targetPitch = THREE.MathUtils.clamp(
      (braking ? 0.055 : 0) - (throttle ? 0.04 : 0),
      -0.06,
      0.065
    );
    this.bodyRoll = THREE.MathUtils.lerp(this.bodyRoll, targetRoll, safeDt * 8);
    this.bodyPitch = THREE.MathUtils.lerp(this.bodyPitch, targetPitch, safeDt * 8);

    const fwdDot = fx * updatedInfo.tangent3D.x + fz * updatedInfo.tangent3D.z;
    const targetGroundPitch = -Math.asin(THREE.MathUtils.clamp(updatedInfo.tangent3D.y * fwdDot, -0.35, 0.35));
    this.groundPitch = THREE.MathUtils.lerp(this.groundPitch, targetGroundPitch, safeDt * 8);

    this.wheelSpin += (vFwd / 0.415) * safeDt;

    if (this.speed > 4) {
      const rate = this.offRoad || this.isDrifting ? 3 : 1;
      for (let i = 0; i < rate; i++) {
        if (Math.random() > 0.35 || this.isDrifting) {
          const side = Math.random() > 0.5 ? 0.96 : -0.96;
          const wx = this.position.x - fx * 1.48 + rx * side;
          const wz = this.position.z - fz * 1.48 + rz * side;
          const spread = 1.4 + this.driftIntensity * 3.2;
          this.spawnSnowParticle(
            wx,
            this.position.y + 0.18,
            wz,
            -fx * (1.2 + Math.random() * 2.5) + (Math.random() - 0.5) * spread,
            0.9 + Math.random() * 2.1 + this.driftIntensity * 1.6,
            -fz * (1.2 + Math.random() * 2.5) + (Math.random() - 0.5) * spread,
            0.46 + Math.random() * 0.4
          );
        }
      }

      this.skidAccum += this.speed * safeDt;
      if (this.skidAccum > 0.55) {
        this.skidAccum = 0;
        [-0.98, 0.98].forEach((side) => {
          this.addSkidMark(
            this.position.x - fx * 1.38 + rx * side,
            updatedInfo.height,
            this.position.z - fz * 1.38 + rz * side,
            this.yaw
          );
        });
      }
    }

    this.updateParticles(safeDt);
    this.syncVisuals(safeDt);
  }

  updateParticles(dt) {
    const pos = this.particlePos;
    for (let i = 0; i < this.particleCount; i++) {
      if (this.particleLife[i] <= 0) {
        pos[i * 3 + 1] = -999;
        continue;
      }
      this.particleLife[i] -= dt;
      const v = this.particleVel[i];
      v.y -= 4.8 * dt;
      pos[i * 3] += v.x * dt;
      pos[i * 3 + 1] += v.y * dt;
      pos[i * 3 + 2] += v.z * dt;
    }
    this.particlesMesh.geometry.attributes.position.needsUpdate = true;
  }

  syncVisuals() {
    this.root.position.copy(this.position);
    this.root.rotation.y = this.yaw;

    this.slopeGroup.rotation.x = this.groundPitch;
    this.bodyPivot.rotation.z = this.bodyRoll;
    this.bodyPivot.rotation.x = this.bodyPitch;

    this.frontWheelSteerGroups.forEach((g) => {
      g.rotation.y = this.steerAngle;
    });
    this.wheels.forEach((w) => {
      w.rotation.x = this.wheelSpin;
    });

    if (this.brakeLightMat) {
      this.brakeLightMat.emissiveIntensity = this.isBraking ? 4.4 : 0.8;
    }
    if (this.reverseLightMat) {
      this.reverseLightMat.emissiveIntensity = this.isReversing ? 3.2 : 0.0;
    }
    const showFlame = this.backfireTimer > 0;
    this.backfireFlames.forEach((f) => {
      f.visible = showFlame;
      if (showFlame) f.scale.set(0.9 + Math.random() * 0.4, 0.8 + Math.random() * 0.6, 0.9 + Math.random() * 0.4);
    });
  }
}
