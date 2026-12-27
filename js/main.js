import { RallyGame } from './game.js';
import { DEFAULT_CAR_CUSTOM } from './car.js';
import {
  fetchRankings,
  saveScore,
  formatTime,
  formatDiff,
  getLastNick,
  setLastNick,
  getCarCustomization,
  saveCarCustomization,
} from './storage.js';

const canvas = document.getElementById('game-canvas');
const minimap = document.getElementById('minimap');

const startScreen = document.getElementById('start-screen');
const startForm = document.getElementById('start-form');
const nickInput = document.getElementById('nick-input');
const nickError = document.getElementById('nick-error');
const btnOpenRanking = document.getElementById('btn-open-ranking');
const playersCountChip = document.getElementById('players-count-chip');

const hud = document.getElementById('hud');
const hudNick = document.getElementById('hud-nick');
const hudLap = document.getElementById('hud-lap');
const hudTimer = document.getElementById('hud-timer');
const hudAlert = document.getElementById('hud-alert');
const hudTurn = document.getElementById('hud-turn');
const countdownBanner = document.getElementById('countdown-banner');
const driftBadge = document.getElementById('drift-badge');
const offroadBadge = document.getElementById('offroad-badge');
const hudSpeed = document.getElementById('hud-speed');
const hudGear = document.getElementById('hud-gear');
const hudRpm = document.getElementById('hud-rpm');

const btnMute = document.getElementById('btn-mute');
const btnCam = document.getElementById('btn-cam');
const btnReset = document.getElementById('btn-reset');
const btnGraphicsHud = document.getElementById('btn-graphics-hud');
const btnMenu = document.getElementById('btn-menu');

const btnOpenGraphics = document.getElementById('btn-open-graphics');
const graphicsPanel = document.getElementById('graphics-panel');
const btnCloseGraphics = document.getElementById('btn-close-graphics');
const btnGfxBalanced = document.getElementById('btn-gfx-balanced');
const btnGfxUltra = document.getElementById('btn-gfx-ultra');
const btnGfxPerf = document.getElementById('btn-gfx-perf');
const gfxFpsEl = document.getElementById('gfx-fps');
const gfxList = document.getElementById('gfx-list');

const btnOpenCustomize = document.getElementById('btn-open-customize');
const customizePanel = document.getElementById('customize-panel');
const btnCloseCustomize = document.getElementById('btn-close-customize');
const btnCustomReset = document.getElementById('btn-custom-reset');
const btnCustomDone = document.getElementById('btn-custom-done');
const pickerPrimary = document.getElementById('picker-primary');
const pickerAccent = document.getElementById('picker-accent');
const swatchesPrimary = document.getElementById('swatches-primary');
const swatchesAccent = document.getElementById('swatches-accent');
const swatchesRim = document.getElementById('swatches-rim');
const liveryStyles = document.getElementById('livery-styles');
const startCard = startScreen.querySelector('.start-card');

const rankingScreen = document.getElementById('ranking-screen');
const rankingBadge = document.getElementById('ranking-badge');
const rankingTitle = document.getElementById('ranking-title');
const finishSummary = document.getElementById('finish-summary');
const summaryPos = document.getElementById('summary-pos');
const summaryNick = document.getElementById('summary-nick');
const summaryTime = document.getElementById('summary-time');
const summaryLaps = document.getElementById('summary-laps');
const rankingBody = document.getElementById('ranking-body');
const rankingEmpty = document.getElementById('ranking-empty');
const storageNote = document.getElementById('storage-note');
const btnPlayAgain = document.getElementById('btn-play-again');
const btnChangePilot = document.getElementById('btn-change-pilot');

let currentNick = getLastNick();
if (currentNick) {
  nickInput.value = currentNick;
}

let lastFinishedRun = null;

function sanitizeNickInput(raw) {
  return String(raw || '').replace(/\s+/g, ' ').trim().slice(0, 24);
}

function updatePlayersChip(count, source) {
  if (count === 0) {
    playersCountChip.textContent = 'Nenhum tempo ainda';
  } else if (count === 1) {
    playersCountChip.textContent = '1 tempo registrado';
  } else {
    playersCountChip.textContent = `${count} tempos registrados`;
  }
  storageNote.textContent =
    source === 'server'
      ? 'Ranking salvo no servidor (compartilhado).'
      : 'Ranking salvo localmente neste navegador.';
}

function renderRankingTable(rankings, highlightId = null) {
  rankingBody.textContent = '';
  if (!rankings.length) {
    rankingEmpty.classList.remove('hidden');
    return;
  }
  rankingEmpty.classList.add('hidden');

  const bestTime = Number(rankings[0].timeMs) || 0;
  let highlightedRow = null;

  rankings.forEach((item, index) => {
    const pos = index + 1;
    const tr = document.createElement('tr');
    if (highlightId && item.id === highlightId) {
      tr.classList.add('current-run');
      highlightedRow = tr;
    }

    const tdPos = document.createElement('td');
    tdPos.className = `col-pos ${pos <= 3 ? `pos-${pos}` : ''}`;
    if (pos <= 3) {
      const icon = document.createElement('i');
      icon.className = pos === 1 ? 'fa-solid fa-trophy pos-icon' : 'fa-solid fa-medal pos-icon';
      tdPos.appendChild(icon);
    }
    tdPos.appendChild(document.createTextNode(`${pos}º`));

    const tdNick = document.createElement('td');
    tdNick.className = 'col-nick';
    tdNick.textContent = item.nick;

    const tdTime = document.createElement('td');
    tdTime.className = 'col-time';
    tdTime.textContent = formatTime(item.timeMs);

    const tdDiff = document.createElement('td');
    tdDiff.className = 'col-diff';
    tdDiff.textContent = formatDiff(Number(item.timeMs) - bestTime);

    tr.append(tdPos, tdNick, tdTime, tdDiff);
    rankingBody.appendChild(tr);
  });

  if (highlightedRow) {
    requestAnimationFrame(() => {
      highlightedRow.scrollIntoView({ behavior: 'smooth', block: 'center' });
    });
  }
}

async function openRankingModal({ isPostRace = false, result = null } = {}) {
  startScreen.classList.add('hidden');
  hud.classList.add('hidden');
  hud.setAttribute('aria-hidden', 'true');
  rankingScreen.classList.remove('hidden');

  if (isPostRace && result) {
    rankingBadge.textContent = 'CORRIDA CONCLUÍDA!';
    rankingTitle.textContent = 'RANKING GERAL';
    btnPlayAgain.classList.remove('hidden');
    finishSummary.classList.remove('hidden');

    summaryNick.textContent = result.nick;
    summaryTime.textContent = formatTime(result.timeMs);

    if (Array.isArray(result.lapTimes) && result.lapTimes.length > 0) {
      summaryLaps.classList.remove('hidden');
      summaryLaps.textContent = result.lapTimes
        .map((lt, idx) => `Volta ${idx + 1}: ${formatTime(lt)}`)
        .join('  •  ');
    } else {
      summaryLaps.classList.add('hidden');
    }

    const saved = await saveScore(result.nick, result.timeMs, result.lapTimes);
    updatePlayersChip(saved.rankings.length, saved.source);

    const posIndex = saved.rankings.findIndex((r) => r.id === saved.entry?.id);
    summaryPos.textContent = posIndex >= 0 ? `#${posIndex + 1}` : '—';
    renderRankingTable(saved.rankings, saved.entry?.id || null);
  } else {
    rankingBadge.textContent = 'CLASSIFICAÇÃO GERAL';
    rankingTitle.textContent = 'RANKING DE PILOTOS';
    btnPlayAgain.classList.add('hidden');
    finishSummary.classList.add('hidden');
    summaryLaps.classList.add('hidden');

    const { rankings, source } = await fetchRankings();
    updatePlayersChip(rankings.length, source);
    renderRankingTable(rankings, null);
  }
}

function showStartScreen() {
  rankingScreen.classList.add('hidden');
  hud.classList.add('hidden');
  hud.setAttribute('aria-hidden', 'true');
  startScreen.classList.remove('hidden');
  game.returnToMenu();
  nickInput.focus();
  refreshInitialRankingsCount();
}

function startNewRace(nick) {
  currentNick = nick;
  setLastNick(nick);
  hudNick.textContent = nick;

  startScreen.classList.add('hidden');
  rankingScreen.classList.add('hidden');
  hud.classList.remove('hidden');
  hud.setAttribute('aria-hidden', 'false');

  game.startRace(nick);
}

const game = new RallyGame(canvas, minimap, {
  onMuteChange(muted) {
    btnMute.textContent = '';
    const icon = document.createElement('i');
    icon.className = muted ? 'fa-solid fa-volume-xmark' : 'fa-solid fa-volume-high';
    btnMute.appendChild(icon);
    btnMute.classList.toggle('is-muted', muted);
  },
  onRaceFinished(result) {
    lastFinishedRun = result;
    // Pequeno respiro para a câmera comemorativa e som de chegada
    setTimeout(() => {
      if (game.state === 'FINISHED') {
        openRankingModal({ isPostRace: true, result });
      }
    }, 900);
  },
  onTelemetry(t) {
    if (gfxFpsEl && !graphicsPanel.classList.contains('hidden')) {
      const fps = Number(t.fps) || 0;
      gfxFpsEl.textContent = `${fps} FPS`;
      gfxFpsEl.classList.toggle('warn', fps >= 25 && fps < 45);
      gfxFpsEl.classList.toggle('low', fps > 0 && fps < 25);
    }

    if (t.state !== 'RACING' && t.state !== 'COUNTDOWN') return;

    hudTimer.textContent = formatTime(t.elapsedMs);
    hudLap.textContent = `${t.currentLap} / ${t.totalLaps}`;
    hudSpeed.textContent = String(t.speedKmh);
    hudGear.textContent = String(t.gear);
    hudRpm.style.width = `${Math.round(Math.min(1, Math.max(0.08, t.rpmNorm)) * 100)}%`;

    driftBadge.classList.toggle('hidden', !t.isDrifting);
    offroadBadge.classList.toggle('hidden', !t.offRoad);

    if (t.countdownText) {
      countdownBanner.textContent = t.countdownText;
      countdownBanner.classList.remove('hidden');
      countdownBanner.classList.toggle('go', t.countdownText === 'VAI!');
    } else {
      countdownBanner.classList.add('hidden');
    }

    if (t.wrongWay) {
      hudAlert.textContent = '';
      const icon = document.createElement('i');
      icon.className = 'fa-solid fa-triangle-exclamation';
      hudAlert.append(icon, document.createTextNode('DIREÇÃO ERRADA!'));
      hudAlert.classList.remove('hidden', 'info');
    } else if (t.flashBanner) {
      hudAlert.textContent = t.flashBanner;
      hudAlert.classList.remove('hidden');
      hudAlert.classList.add('info');
    } else {
      hudAlert.classList.add('hidden');
    }

    if (t.turnWarning) {
      hudTurn.textContent = '';
      const icon = document.createElement('i');
      icon.className = t.turnWarning.dir === 'left' ? 'fa-solid fa-angles-left' : 'fa-solid fa-angles-right';
      const label = t.turnWarning.sharp ? 'CURVA FECHADA' : 'CURVA';
      hudTurn.append(icon, document.createTextNode(label));
      hudTurn.classList.remove('hidden');
    } else {
      hudTurn.classList.add('hidden');
    }
  },
});

async function refreshInitialRankingsCount() {
  const { rankings, source } = await fetchRankings();
  updatePlayersChip(rankings.length, source);
}

// Eventos de UI
startForm.addEventListener('submit', (e) => {
  e.preventDefault();
  const clean = sanitizeNickInput(nickInput.value);
  if (!clean) {
    nickError.textContent = 'Digite seu nick para iniciar a corrida.';
    nickInput.focus();
    return;
  }
  nickError.textContent = '';
  startNewRace(clean);
});

nickInput.addEventListener('input', () => {
  if (nickError.textContent) nickError.textContent = '';
});

btnOpenRanking.addEventListener('click', () => {
  openRankingModal({ isPostRace: false });
});

btnPlayAgain.addEventListener('click', () => {
  const nick = currentNick || lastFinishedRun?.nick || 'Piloto';
  startNewRace(nick);
});

btnChangePilot.addEventListener('click', () => {
  showStartScreen();
});

btnMute.addEventListener('click', () => {
  game.toggleMute();
});

btnCam.addEventListener('click', () => {
  game.cycleCamera();
});

btnReset.addEventListener('click', () => {
  if (game.state === 'RACING') game.repositionCar();
});

btnMenu.addEventListener('click', () => {
  showStartScreen();
});

// Detecção confiável de dispositivo touch (inclui iPhone/iPad/Android)
const isTouchDevice =
  window.matchMedia?.('(pointer: coarse)').matches ||
  window.matchMedia?.('(hover: none)').matches ||
  'ontouchstart' in window ||
  navigator.maxTouchPoints > 0;
if (isTouchDevice) {
  document.documentElement.classList.add('is-touch-device');
}

// Bloqueio completo de zoom no iOS Safari (pinça, gestos, double-tap e múltiplos toques rápidos)
['gesturestart', 'gesturechange', 'gestureend'].forEach((evt) => {
  document.addEventListener(evt, (e) => e.preventDefault(), { passive: false });
});

document.addEventListener(
  'touchstart',
  (e) => {
    const target = e.target;
    // Mantém click nativo funcionando em .icon-btn/botões (eles já usam touch-action: none/manipulation)
    const isGameArea = target?.closest?.('.touch-controls, #game-canvas');
    if (e.touches.length > 1 || isGameArea) {
      e.preventDefault();
    }
  },
  { passive: false }
);

let lastTouchEndMs = 0;
document.addEventListener(
  'touchend',
  (e) => {
    const target = e.target;
    const now = Date.now();
    const isGameArea = target?.closest?.('.touch-controls, #game-canvas');
    const isFormField = target?.closest?.('input, textarea, select, button, label');
    if (isGameArea || (!isFormField && now - lastTouchEndMs < 320)) {
      e.preventDefault();
    }
    lastTouchEndMs = now;
  },
  { passive: false }
);

document.addEventListener('dblclick', (e) => {
  if (!e.target?.closest?.('input, textarea')) {
    e.preventDefault();
  }
});

// Controles multi-touch por pointerId (permite acelerar + drift + deslizar direção juntos)
const touchSteerPad = document.getElementById('touch-steer-pad');
const touchLeftBtn = document.getElementById('touch-left');
const touchRightBtn = document.getElementById('touch-right');

function unlockMobileAudio() {
  game.audio.ensureContext();
}

if (touchSteerPad && touchLeftBtn && touchRightBtn) {
  const steerPointers = new Map(); // pointerId -> 'left' | 'right'

  const updateSteerState = () => {
    let hasLeft = false;
    let hasRight = false;
    steerPointers.forEach((dir) => {
      if (dir === 'left') hasLeft = true;
      if (dir === 'right') hasRight = true;
    });
    game.setInputKey('left', hasLeft);
    game.setInputKey('right', hasRight);
    touchLeftBtn.classList.toggle('pressed', hasLeft);
    touchRightBtn.classList.toggle('pressed', hasRight);
  };

  const getSteerDir = (clientX) => {
    const rect = touchSteerPad.getBoundingClientRect();
    const rel = (clientX - rect.left) / Math.max(1, rect.width);
    return rel < 0.5 ? 'left' : 'right';
  };

  touchSteerPad.addEventListener('pointerdown', (e) => {
    e.preventDefault();
    unlockMobileAudio();
    try {
      touchSteerPad.setPointerCapture(e.pointerId);
    } catch {
      // Ignora caso pointerId já tenha sido solto
    }
    steerPointers.set(e.pointerId, getSteerDir(e.clientX));
    updateSteerState();
  });

  touchSteerPad.addEventListener('pointermove', (e) => {
    if (!steerPointers.has(e.pointerId)) return;
    e.preventDefault();
    steerPointers.set(e.pointerId, getSteerDir(e.clientX));
    updateSteerState();
  });

  const endSteer = (e) => {
    if (!steerPointers.has(e.pointerId)) return;
    steerPointers.delete(e.pointerId);
    updateSteerState();
  };

  touchSteerPad.addEventListener('pointerup', endSteer);
  touchSteerPad.addEventListener('pointercancel', endSteer);
  touchSteerPad.addEventListener('lostpointercapture', endSteer);
  touchSteerPad.addEventListener('contextmenu', (e) => e.preventDefault());
}

document.querySelectorAll('.touch-pedals .touch-btn[data-key]').forEach((btn) => {
  const key = btn.getAttribute('data-key');
  const activePointers = new Set();

  const sync = () => {
    const active = activePointers.size > 0;
    game.setInputKey(key, active);
    btn.classList.toggle('pressed', active);
  };

  btn.addEventListener('pointerdown', (e) => {
    e.preventDefault();
    unlockMobileAudio();
    try {
      btn.setPointerCapture(e.pointerId);
    } catch {
      // Ignora se pointer capture falhar
    }
    activePointers.add(e.pointerId);
    sync();
  });

  const release = (e) => {
    if (!activePointers.has(e.pointerId)) return;
    activePointers.delete(e.pointerId);
    sync();
  };

  btn.addEventListener('pointerup', release);
  btn.addEventListener('pointercancel', release);
  btn.addEventListener('lostpointercapture', release);
  btn.addEventListener('contextmenu', (e) => e.preventDefault());
});

// Evita teclas/pedais presos quando o iPhone troca de app ou bloqueia tela
window.addEventListener('blur', () => {
  document.querySelectorAll('.touch-btn.pressed').forEach((b) => b.classList.remove('pressed'));
});
document.addEventListener('visibilitychange', () => {
  if (document.hidden) {
    game.clearInput();
    document.querySelectorAll('.touch-btn.pressed').forEach((b) => b.classList.remove('pressed'));
  }
});

window.addEventListener('keydown', (e) => {
  const tag = document.activeElement?.tagName;
  if (e.code === 'Escape') {
    if (!customizePanel.classList.contains('hidden')) {
      closeCustomizePanel();
      return;
    }
    if (!graphicsPanel.classList.contains('hidden')) {
      graphicsPanel.classList.add('hidden');
      return;
    }
    if (!rankingScreen.classList.contains('hidden')) {
      showStartScreen();
    }
  } else if (e.code === 'KeyG' && tag !== 'INPUT' && tag !== 'TEXTAREA' && !e.repeat) {
    graphicsPanel.classList.toggle('hidden');
  }
});

// Lista dos 12 recursos gráficos configuráveis ao vivo
const GRAPHICS_ITEMS = [
  { key: 'proceduralNoise', name: '1. Ruído procedural', desc: 'Relevo fBM, sastrugi na neve, veios de gelo e nuvens' },
  { key: 'roughnessMap', name: '2. Mapa de rugosidade', desc: 'Trilhos gelados brilhantes vs neve fofa e lataria' },
  { key: 'normalMap', name: '3. Mapa de normais', desc: 'Ranhuras de pneu, ondulações de vento e rochas' },
  { key: 'ao', name: '4. Oclusão de ambiente', desc: 'aoMap nos sulcos + SSAO em tela + sombra do chassi' },
  { key: 'hdriSky', name: '5. Céu HDRI', desc: 'IBL 16-bit HalfFloat refletido no carro e gelo' },
  { key: 'softShadows', name: '6. Sombras suaves', desc: 'PCFShadowMap 2048px com penumbra suave' },
  { key: 'planarReflection', name: '7. Reflexo planar', desc: 'Lago congelado e gelo negro espelhado na largada' },
  { key: 'lightScattering', name: '8. Dispersão de luz', desc: 'Rayleigh/Mie atmosférico e SSS translúcido na neve' },
  { key: 'volumetricLight', name: '9. Luz volumétrica', desc: 'God rays solares e feixes nos faróis do carro' },
  { key: 'motionBlur', name: '10. Desfoque de movimento', desc: 'Blur direcional + radial em alta velocidade' },
  { key: 'colorGrading', name: '11. Correção de cor', desc: 'ACES Filmic, grading alpino, vibrance e vinheta' },
  { key: 'bloom', name: '12. Brilho HDR (Bloom)', desc: 'Halo luminoso no sol, faróis, freio e pórtico' },
];

const gfxCheckboxes = new Map();

function buildGraphicsPanel() {
  const settings = game.getGraphicsSettings();
  gfxList.textContent = '';
  GRAPHICS_ITEMS.forEach((item) => {
    const label = document.createElement('label');
    label.className = 'gfx-item';

    const meta = document.createElement('div');
    meta.className = 'gfx-meta';
    const name = document.createElement('span');
    name.className = 'gfx-name';
    name.textContent = item.name;
    const desc = document.createElement('span');
    desc.className = 'gfx-desc';
    desc.textContent = item.desc;
    meta.append(name, desc);

    const toggle = document.createElement('span');
    toggle.className = 'gfx-toggle';
    const input = document.createElement('input');
    input.type = 'checkbox';
    input.checked = Boolean(settings[item.key]);
    input.addEventListener('change', () => {
      game.setGraphicsSetting(item.key, input.checked);
    });
    const slider = document.createElement('span');
    slider.className = 'gfx-slider';
    toggle.append(input, slider);

    gfxCheckboxes.set(item.key, input);
    label.append(meta, toggle);
    gfxList.appendChild(label);
  });
}

function syncGraphicsCheckboxes() {
  const settings = game.getGraphicsSettings();
  gfxCheckboxes.forEach((input, key) => {
    input.checked = Boolean(settings[key]);
  });
}

btnOpenGraphics.addEventListener('click', () => {
  graphicsPanel.classList.toggle('hidden');
});

btnGraphicsHud.addEventListener('click', () => {
  graphicsPanel.classList.toggle('hidden');
});

btnCloseGraphics.addEventListener('click', () => {
  graphicsPanel.classList.add('hidden');
});

function setPresetActive(activeBtn) {
  [btnGfxBalanced, btnGfxUltra, btnGfxPerf].forEach((b) => {
    if (!b) return;
    b.classList.toggle('btn-primary', b === activeBtn);
    b.classList.toggle('btn-secondary', b !== activeBtn);
  });
}

if (btnGfxBalanced) {
  btnGfxBalanced.addEventListener('click', () => {
    game.applyGraphicsPreset('balanced');
    syncGraphicsCheckboxes();
    setPresetActive(btnGfxBalanced);
  });
}

btnGfxUltra.addEventListener('click', () => {
  game.applyGraphicsPreset('ultra');
  syncGraphicsCheckboxes();
  setPresetActive(btnGfxUltra);
});

btnGfxPerf.addEventListener('click', () => {
  game.applyGraphicsPreset('performance');
  syncGraphicsCheckboxes();
  setPresetActive(btnGfxPerf);
});

buildGraphicsPanel();

// --- Personalização ao vivo do carro ---
const PRIMARY_PALETTE = [
  { hex: '#0c3e98', name: 'Azul WRC' },
  { hex: '#c81e1e', name: 'Vermelho Rally' },
  { hex: '#eab308', name: 'Amarelo Turbo' },
  { hex: '#059669', name: 'Verde Esmeralda' },
  { hex: '#111827', name: 'Preto Obsidian' },
  { hex: '#e5e7eb', name: 'Branco Neve' },
  { hex: '#ea580c', name: 'Laranja Alpino' },
  { hex: '#6d28d9', name: 'Roxo Neon' },
];

const ACCENT_PALETTE = [
  { hex: '#ff5722', name: 'Laranja Racing' },
  { hex: '#38bdf8', name: 'Azul Gelo' },
  { hex: '#facc15', name: 'Amarelo Ouro' },
  { hex: '#ef4444', name: 'Vermelho Vivo' },
  { hex: '#22c55e', name: 'Verde Lima' },
  { hex: '#f8fafc', name: 'Branco Puro' },
];

const RIM_PALETTE = [
  { hex: '#f4f7fa', name: 'Branco Rally' },
  { hex: '#d4af37', name: 'Dourado WRC' },
  { hex: '#1f2937', name: 'Preto Fosco' },
  { hex: '#94a3b8', name: 'Prata Metálico' },
  { hex: '#b45309', name: 'Bronze' },
];

const LIVERY_OPTIONS = [
  { id: 0, label: 'Faixas WRC' },
  { id: 1, label: 'Faixa Central' },
  { id: 2, label: 'Bicolor' },
  { id: 3, label: 'Sólida' },
];

let carCustom = { ...DEFAULT_CAR_CUSTOM, ...(getCarCustomization() || {}) };

function applyCarCustomAndSave() {
  game.setCarCustomization(carCustom);
  saveCarCustomization(carCustom);
  syncCustomizeUI();
}

function renderSwatches(container, palette, currentVal, onSelect) {
  container.textContent = '';
  palette.forEach((p) => {
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = 'swatch-btn';
    btn.style.backgroundColor = p.hex;
    btn.title = p.name;
    btn.setAttribute('aria-label', p.name);
    if (String(currentVal).toLowerCase() === p.hex.toLowerCase()) {
      btn.classList.add('active');
    }
    btn.addEventListener('click', () => onSelect(p.hex));
    container.appendChild(btn);
  });
}

function renderLiveryStyles() {
  liveryStyles.textContent = '';
  LIVERY_OPTIONS.forEach((opt) => {
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = 'style-btn';
    btn.textContent = opt.label;
    if (Number(carCustom.liveryStyle) === opt.id) {
      btn.classList.add('active');
    }
    btn.addEventListener('click', () => {
      carCustom.liveryStyle = opt.id;
      applyCarCustomAndSave();
    });
    liveryStyles.appendChild(btn);
  });
}

function syncCustomizeUI() {
  pickerPrimary.value = carCustom.primaryColor;
  pickerAccent.value = carCustom.accentColor;
  renderSwatches(swatchesPrimary, PRIMARY_PALETTE, carCustom.primaryColor, (hex) => {
    carCustom.primaryColor = hex;
    applyCarCustomAndSave();
  });
  renderSwatches(swatchesAccent, ACCENT_PALETTE, carCustom.accentColor, (hex) => {
    carCustom.accentColor = hex;
    applyCarCustomAndSave();
  });
  renderSwatches(swatchesRim, RIM_PALETTE, carCustom.rimColor, (hex) => {
    carCustom.rimColor = hex;
    applyCarCustomAndSave();
  });
  renderLiveryStyles();
}

function openCustomizePanel() {
  graphicsPanel.classList.add('hidden');
  startCard.classList.add('hidden');
  customizePanel.classList.remove('hidden');
  game.setMenuShowcaseOffset(true);
  syncCustomizeUI();
}

function closeCustomizePanel() {
  customizePanel.classList.add('hidden');
  game.setMenuShowcaseOffset(false);
  if (game.state === 'MENU') {
    startCard.classList.remove('hidden');
  }
}

pickerPrimary.addEventListener('input', () => {
  carCustom.primaryColor = pickerPrimary.value;
  applyCarCustomAndSave();
});

pickerAccent.addEventListener('input', () => {
  carCustom.accentColor = pickerAccent.value;
  applyCarCustomAndSave();
});

btnOpenCustomize.addEventListener('click', openCustomizePanel);
btnCloseCustomize.addEventListener('click', closeCustomizePanel);
btnCustomDone.addEventListener('click', closeCustomizePanel);
btnCustomReset.addEventListener('click', () => {
  carCustom = { ...DEFAULT_CAR_CUSTOM };
  applyCarCustomAndSave();
});

// Aplica personalização salva ao carregar o jogo
game.setCarCustomization(carCustom);
syncCustomizeUI();

// Carrega contagem de tempos inicial
refreshInitialRankingsCount();
