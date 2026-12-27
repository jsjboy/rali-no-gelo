const API_URL = './api/ranking.php';
const LOCAL_KEY = 'rali_no_gelo_rankings_v1';
const LAST_NICK_KEY = 'rali_no_gelo_last_nick';
const CAR_CUSTOM_KEY = 'rali_no_gelo_car_custom_v1';

function isStaticHost() {
  if (typeof window === 'undefined' || !window.location) return false;
  const { protocol, hostname } = window.location;
  return protocol === 'file:' || hostname.endsWith('.github.io');
}

export function formatTime(ms) {
  const safe = Math.max(0, Math.round(Number(ms) || 0));
  const totalSeconds = Math.floor(safe / 1000);
  const minutes = Math.floor(totalSeconds / 60);
  const seconds = totalSeconds % 60;
  const millis = safe % 1000;
  return (
    String(minutes).padStart(2, '0') +
    ':' +
    String(seconds).padStart(2, '0') +
    '.' +
    String(millis).padStart(3, '0')
  );
}

export function formatDiff(ms) {
  const diff = Math.max(0, Math.round(Number(ms) || 0));
  if (diff === 0) return 'Líder';
  const totalSeconds = Math.floor(diff / 1000);
  const millis = diff % 1000;
  if (totalSeconds >= 60) {
    const minutes = Math.floor(totalSeconds / 60);
    const seconds = totalSeconds % 60;
    return `+${minutes}:${String(seconds).padStart(2, '0')}.${String(millis).padStart(3, '0')}`;
  }
  return `+${totalSeconds}.${String(millis).padStart(3, '0')}s`;
}

function sortRankings(list) {
  return [...list].sort((a, b) => {
    const ta = Number(a.timeMs) || Number.MAX_SAFE_INTEGER;
    const tb = Number(b.timeMs) || Number.MAX_SAFE_INTEGER;
    if (ta !== tb) return ta - tb;
    return String(a.createdAt || '').localeCompare(String(b.createdAt || ''));
  });
}

function readLocalRankings() {
  try {
    const raw = localStorage.getItem(LOCAL_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return sortRankings(
      parsed.filter(
        (item) =>
          item &&
          typeof item.nick === 'string' &&
          Number.isFinite(Number(item.timeMs))
      )
    );
  } catch {
    return [];
  }
}

function writeLocalRankings(list) {
  try {
    localStorage.setItem(LOCAL_KEY, JSON.stringify(sortRankings(list)));
  } catch {
    // Ignora erros de quota/modo privado
  }
}

function generateId() {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return crypto.randomUUID();
  }
  return `loc_${Date.now()}_${Math.random().toString(16).slice(2, 10)}`;
}

export function getLastNick() {
  try {
    return (localStorage.getItem(LAST_NICK_KEY) || '').trim();
  } catch {
    return '';
  }
}

export function setLastNick(nick) {
  try {
    localStorage.setItem(LAST_NICK_KEY, String(nick || '').trim().slice(0, 24));
  } catch {
    // Ignora erros de armazenamento
  }
}

export function getCarCustomization() {
  try {
    const raw = localStorage.getItem(CAR_CUSTOM_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw);
    if (!parsed || typeof parsed !== 'object') return null;
    return parsed;
  } catch {
    return null;
  }
}

export function saveCarCustomization(custom) {
  try {
    localStorage.setItem(CAR_CUSTOM_KEY, JSON.stringify(custom));
  } catch {
    // Ignora erros de armazenamento
  }
}

export async function fetchRankings() {
  if (isStaticHost()) {
    return { rankings: readLocalRankings(), source: 'local' };
  }
  try {
    const res = await fetch(API_URL, {
      method: 'GET',
      cache: 'no-store',
      headers: { Accept: 'application/json' },
    });
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    const data = await res.json();
    if (!data || !data.ok || !Array.isArray(data.rankings)) {
      throw new Error('Resposta inválida do servidor');
    }
    const sorted = sortRankings(data.rankings);
    writeLocalRankings(sorted);
    return { rankings: sorted, source: 'server' };
  } catch {
    return { rankings: readLocalRankings(), source: 'local' };
  }
}

export async function saveScore(nick, timeMs, lapTimes = []) {
  const cleanNick = String(nick || '').replace(/[\r\n\t]+/g, ' ').trim().slice(0, 24);
  const cleanTime = Math.round(Number(timeMs));
  const cleanLaps = Array.isArray(lapTimes)
    ? lapTimes.map((t) => Math.round(Number(t))).filter((t) => Number.isFinite(t) && t > 0)
    : [];

  if (isStaticHost()) {
    const entry = {
      id: generateId(),
      nick: cleanNick,
      timeMs: cleanTime,
      lapTimes: cleanLaps,
      createdAt: new Date().toISOString(),
    };
    const next = sortRankings([...readLocalRankings(), entry]);
    writeLocalRankings(next);
    return { entry, rankings: next, source: 'local' };
  }

  try {
    const res = await fetch(API_URL, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Accept: 'application/json',
      },
      body: JSON.stringify({
        nick: cleanNick,
        timeMs: cleanTime,
        lapTimes: cleanLaps,
      }),
    });
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    const data = await res.json();
    if (!data || !data.ok || !Array.isArray(data.rankings)) {
      throw new Error('Resposta inválida ao salvar pontuação');
    }
    const sorted = sortRankings(data.rankings);
    writeLocalRankings(sorted);
    return { entry: data.entry, rankings: sorted, source: 'server' };
  } catch {
    const entry = {
      id: generateId(),
      nick: cleanNick,
      timeMs: cleanTime,
      lapTimes: cleanLaps,
      createdAt: new Date().toISOString(),
    };
    const next = sortRankings([...readLocalRankings(), entry]);
    writeLocalRankings(next);
    return { entry, rankings: next, source: 'local' };
  }
}
