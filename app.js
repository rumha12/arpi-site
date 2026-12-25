'use strict';

/* Старые WebView (Android 7–9) не знают replaceChildren — добавляем.
   Так приложение запускается на старых телефонах без обновления WebView. */
if (!Element.prototype.replaceChildren) {
  Element.prototype.replaceChildren = function () {
    while (this.firstChild) this.removeChild(this.firstChild);
    for (let i = 0; i < arguments.length; i++) {
      const node = arguments[i];
      this.appendChild(node instanceof Node ? node : document.createTextNode(String(node)));
    }
  };
}
if (!Element.prototype.replaceWith) {
  Element.prototype.replaceWith = function () {
    const parent = this.parentNode;
    if (!parent) return;
    const frag = document.createDocumentFragment();
    for (let i = 0; i < arguments.length; i++) {
      const node = arguments[i];
      frag.appendChild(node instanceof Node ? node : document.createTextNode(String(node)));
    }
    parent.replaceChild(frag, this);
  };
}

/* ============================================================
   ARPI — клиент
   ============================================================ */
const $ = (sel, root = document) => root.querySelector(sel);
const $$ = (sel, root = document) => Array.from(root.querySelectorAll(sel));

const state = {
  user: null,
  view: 'home',
  channels: [],
  dms: [],
  groups: [],
  users: [],
  posts: [],
  pinnedPostIds: new Set(),
  pendingPostAnimations: new Set(),
  media: [],
  discover: [],
  active: null,
  role: null,
  messages: [],
  lastDay: '',
  replyTo: null,
  seen: new Set(),
  search: '',
  folder: 'all',
  authMode: 'login',
  authAvatar: '',
  sse: null,
  sseEnabled: true,
  sseErrors: 0,
  pollTimer: null,
  msgSig: '',
  listSig: '',
  myStickers: [],
  stickersLoaded: false,
  displayMode: 'default',
};

const VIEW_META = {
  home: { title: 'Главная', sub: 'Лента постов ARPI' },
  chats: { title: 'Чаты', sub: 'Личные переписки и закрытые группы' },
  channels: { title: 'Каналы', sub: 'Ваши каналы' },
  discover: { title: 'Обзор', sub: 'Публичные каналы' },
  users: { title: 'Юзеры', sub: 'Все пользователи' },
  media: { title: 'Медиатека', sub: 'Файлы, фото и голосовые из чатов' },
  shorts: { title: 'Shorts', sub: 'Короткие вертикальные видео' },
};

/* ------------------------------------------------------------ настройки */
const PREFS_KEY = 'arpi.prefs.v1';
const DEFAULT_PREFS = {
  theme: 'dark', glass: true, animations: true, displayMode: 'default',
  notify: true, ring: true, font: 'system', fontScale: 100,
  palette: 'auto', iconShape: 'squircle', iconRadius: 28, wallpaper: 'forest',
};
const WALLPAPER_INFO = [
  { id: 'forest', label: 'Лес', css: 'radial-gradient(circle at 20% 10%, #2e7d32, transparent 60%), linear-gradient(160deg,#0b140b,#142a16)' },
  { id: 'emerald', label: 'Изумруд', css: 'radial-gradient(circle at 80% 10%, #00897b, transparent 60%), linear-gradient(160deg,#081a15,#123a2e)' },
  { id: 'mint', label: 'Мята', css: 'radial-gradient(circle at 20% 80%, #a5d6a7, transparent 60%), linear-gradient(160deg,#0f2418,#1d3b28)' },
  { id: 'ocean', label: 'Океан', css: 'radial-gradient(circle at 75% 15%, #1e88e5, transparent 60%), linear-gradient(160deg,#081322,#102a3d)' },
  { id: 'lavender', label: 'Лаванда', css: 'radial-gradient(circle at 80% 10%, #7e57c2, transparent 60%), linear-gradient(160deg,#140d24,#2a1b3d)' },
  { id: 'sunset', label: 'Закат', css: 'radial-gradient(circle at 85% 15%, #ff7043, transparent 60%), linear-gradient(160deg,#24100c,#3d1f1a)' },
  { id: 'graphite', label: 'Графит', css: 'radial-gradient(circle at 20% 10%, #546e7a, transparent 60%), linear-gradient(160deg,#0d1012,#1c2226)' },
];
const WALLPAPER_IDS = new Set(WALLPAPER_INFO.map((w) => w.id));
const FONT_STACKS = {
  system: '-apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, "Helvetica Neue", Arial, sans-serif',
  round: '"Nunito", "Varela Round", "Segoe UI", Roboto, system-ui, sans-serif',
  classic: 'Georgia, "Times New Roman", serif',
  mono: '"JetBrains Mono", "Cascadia Code", Consolas, "Courier New", monospace',
};
const DISPLAY_MODES = [
  { id: 'default', label: 'Обычный' },
  { id: 'none', label: 'Без выделений' },
  { id: 'modern', label: 'Современный' },
  { id: 'classic', label: 'Классический' },
  { id: 'instagram', label: 'Как в Instagram' },
];
const DISPLAY_MODE_IDS = new Set(DISPLAY_MODES.map((m) => m.id));
const REACTION_EMOJIS = ['👍', '❤️', '😂', '🔥', '🎉', '😮', '😢', '👏', '✅', '🙏'];

function loadPrefs() {
  try {
    const raw = JSON.parse(localStorage.getItem(PREFS_KEY) || '{}');
    return { ...DEFAULT_PREFS, ...raw };
  } catch (e) {
    return { ...DEFAULT_PREFS };
  }
}

let prefs = loadPrefs();
if (!DISPLAY_MODE_IDS.has(prefs.displayMode)) {
  prefs.displayMode = 'default';
  savePrefs();
}
if (!WALLPAPER_IDS.has(prefs.wallpaper)) {
  prefs.wallpaper = 'forest';
  savePrefs();
}
const darkQuery = window.matchMedia ? window.matchMedia('(prefers-color-scheme: dark)') : null;

function resolvedTheme() {
  if (prefs.theme === 'auto') return darkQuery && darkQuery.matches ? 'dark' : 'light';
  return prefs.theme === 'dark' ? 'dark' : 'light';
}

function applyPrefs() {
  document.documentElement.dataset.theme = resolvedTheme();
  document.body.classList.toggle('glass', !!prefs.glass);
  document.body.classList.toggle('animations', !!prefs.animations);
  document.body.dataset.displayMode = prefs.displayMode || 'default';
  document.body.dataset.font = prefs.font || 'system';
  document.body.dataset.wallpaper = WALLPAPER_IDS.has(prefs.wallpaper) ? prefs.wallpaper : 'forest';
  const stack = FONT_STACKS[prefs.font] || FONT_STACKS.system;
  const scale = Math.min(130, Math.max(85, Number(prefs.fontScale) || 100));
  document.documentElement.style.setProperty('--font-app', stack);
  document.documentElement.style.setProperty('--font-scale', String(scale / 100));

  // ARPI 2.0: палитра Material You и форма иконок
  const root = document.documentElement;
  root.dataset.palette = prefs.palette || 'auto';
  root.dataset.iconShape = prefs.iconShape || 'squircle';
  const iconRadius = Math.min(50, Math.max(4, Number(prefs.iconRadius) || 28));
  root.style.setProperty('--icon-radius', iconRadius + 'px');
}

function savePrefs() {
  try { localStorage.setItem(PREFS_KEY, JSON.stringify(prefs)); } catch (e) { /* приватный режим */ }
}

// Material You: акцентный цвет подстраивается под пользователя
function applyDynamicColor(user) {
  if (!user) return;
  const root = document.documentElement;
  // Если пользователь выбрал фиксированную палитру, не перекрашиваем её под аккаунт.
  if (prefs.palette && prefs.palette !== 'auto') {
    for (const token of ['--primary', '--primary-container', '--on-primary-container',
      '--secondary-container', '--on-secondary-container', '--tertiary',
      '--tertiary-container', '--on-tertiary-container']) {
      root.style.removeProperty(token);
    }
    return;
  }
  // Держимся зелёной гаммы Material You: персональный оттенок только внутри зелёного.
  const h = 120 + (hue(user.id) % 25) - 12;
  root.style.setProperty('--primary', `hsl(${h} 54% 46%)`);
  root.style.setProperty('--primary-container', `hsl(${h} 72% 90%)`);
  root.style.setProperty('--on-primary-container', `hsl(${h} 58% 24%)`);
  root.style.setProperty('--secondary-container', `hsl(${(h + 18) % 360} 46% 88%)`);
  root.style.setProperty('--on-secondary-container', `hsl(${(h + 18) % 360} 42% 22%)`);
  root.style.setProperty('--tertiary', `hsl(${(h + 338) % 360} 45% 42%)`);
  root.style.setProperty('--tertiary-container', `hsl(${(h + 338) % 360} 60% 90%)`);
  root.style.setProperty('--on-tertiary-container', `hsl(${(h + 338) % 360} 50% 24%)`);
}

applyPrefs();
if (darkQuery && darkQuery.addEventListener) {
  darkQuery.addEventListener('change', () => { if (prefs.theme === 'auto') applyPrefs(); });
}


/* ------------------------------------------------------------ утилиты */
function el(tag, attrs = {}, ...kids) {
  const node = document.createElement(tag);
  for (const [key, value] of Object.entries(attrs)) {
    if (value === null || value === undefined || value === false) continue;
    if (key === 'class') node.className = value;
    else if (key === 'text') node.textContent = value;
    else if (key.startsWith('on') && typeof value === 'function') {
      node.addEventListener(key.slice(2).toLowerCase(), value);
    } else if (value === true) node.setAttribute(key, '');
    else node.setAttribute(key, value);
  }
  for (const kid of kids.flat()) {
    if (kid === null || kid === undefined || kid === false) continue;
    node.append(kid.nodeType ? kid : document.createTextNode(String(kid)));
  }
  return node;
}

/* Иконки из SVG-спрайта: создаём узлы в SVG-пространстве имён,
   иначе <use href="#..."> не отрисуется. */
function svgIcon(id, cls = 'ico') {
  const NS = 'http://www.w3.org/2000/svg';
  const svg = document.createElementNS(NS, 'svg');
  svg.setAttribute('class', cls);
  const use = document.createElementNS(NS, 'use');
  use.setAttribute('href', '#' + id);
  svg.append(use);
  return svg;
}

function sleepMs(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

async function api(path, { method, body } = {}) {
  const verb = (method || (body ? 'POST' : 'GET')).toUpperCase();
  const readOnly = verb === 'GET' || verb === 'HEAD';
  // Netlify-прокси иногда «зависает» на ~30 с и отдаёт 500. Читающие запросы
  // повторяем автоматически, а долгий ответ обрываем, чтобы интерфейс не ждал.
  const maxTries = readOnly ? 3 : 1;
  const timeoutMs = readOnly ? 12000 : 22000;
  let lastErr = null;
  for (let attempt = 0; attempt < maxTries; attempt += 1) {
    const controller = typeof AbortController !== 'undefined' ? new AbortController() : null;
    const timer = controller ? setTimeout(() => controller.abort(), timeoutMs) : null;
    let res = null;
    try {
      res = await fetch(path, {
        method: verb,
        credentials: 'same-origin',
        headers: body ? { 'Content-Type': 'application/json' } : {},
        body: body ? JSON.stringify(body) : undefined,
        signal: controller ? controller.signal : undefined,
      });
    } catch (e) {
      lastErr = new Error(controller && controller.signal.aborted
        ? 'Сервер долго не отвечает. Попробуйте ещё раз.'
        : 'Нет связи с сервером. Проверьте интернет.');
      lastErr.network = true;
    } finally {
      if (timer) clearTimeout(timer);
    }
    if (res) {
      let data = {};
      try { data = await res.json(); } catch (e) { /* прокси вернул не JSON */ }
      if (res.ok) return data;
      lastErr = new Error(data.error || 'Ошибка сети (' + res.status + ')');
      lastErr.status = res.status;
      if (!readOnly || res.status < 500) throw lastErr;
    }
    if (attempt < maxTries - 1) {
      await sleepMs(300 + attempt * 700 + Math.floor(Math.random() * 250));
    }
  }
  throw lastErr || new Error('Ошибка сети');
}

let toastTimer = null;
function toast(message) {
  const bar = $('#snackbar');
  bar.textContent = message;
  bar.classList.add('show');
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => bar.classList.remove('show'), 4000);
}

function hue(seed) {
  let h = 0;
  for (const ch of String(seed)) h = (h * 31 + ch.charCodeAt(0)) % 360;
  return h;
}

function initials(name) {
  const parts = String(name || '?').trim().split(/\s+/).filter((p) => /[\p{L}\p{N}]/u.test(p));
  if (!parts.length) return '?';
  if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
  return (parts[0][0] + parts[1][0]).toUpperCase();
}

function cookieClip(seed) {
  let s = 7;
  const src = String(seed === undefined || seed === null ? 'arpi' : seed);
  for (let i = 0; i < src.length; i++) s = (s * 33 + src.charCodeAt(i)) % 100003;
  const rnd = () => {
    s = (s * 9301 + 49297) % 233280;
    return s / 233280;
  };

  // Пять «печенек»: у каждого аккаунта своя форма и свой вкус.
  const families = ['scallop', 'petal', 'blob', 'star', 'cloud'];
  const family = families[Math.floor(rnd() * families.length)];
  const n = 110;
  const pts = [];
  const push = (x, y) => pts.push(`${(50 + x).toFixed(2)}% ${(50 + y).toFixed(2)}%`);

  if (family === 'squircle') {
    const p = 4.2;
    for (let i = 0; i < n; i++) {
      const a = (i / n) * Math.PI * 2 - Math.PI / 2;
      const c = Math.cos(a), si = Math.sin(a);
      const r = 46 / Math.pow(Math.pow(Math.abs(c), p) + Math.pow(Math.abs(si), p), 1 / p);
      push(c * r, si * r);
    }
  } else if (family === 'petal') {
    const petals = 7 + Math.floor(rnd() * 3);
    const phase = rnd() * Math.PI * 2;
    for (let i = 0; i < n; i++) {
      const a = (i / n) * Math.PI * 2 - Math.PI / 2;
      const wave = Math.pow(Math.abs(Math.cos((a * petals + phase) / 2)), 1.6);
      const r = 34 + wave * 12;
      push(Math.cos(a) * r, Math.sin(a) * r);
    }
  } else if (family === 'blob') {
    const k1 = 1 + Math.floor(rnd() * 2), k2 = 3 + Math.floor(rnd() * 3);
    const phase = rnd() * Math.PI * 2, phase2 = rnd() * Math.PI * 2;
    for (let i = 0; i < n; i++) {
      const a = (i / n) * Math.PI * 2 - Math.PI / 2;
      const r = 41 + Math.cos(a * k1 + phase) * 4.5 + Math.sin(a * k2 + phase2) * 2.2;
      push(Math.cos(a) * r, Math.sin(a) * r);
    }
  } else if (family === 'star') {
    const tips = 6 + Math.floor(rnd() * 3);
    const phase = rnd() * Math.PI;
    for (let i = 0; i < n; i++) {
      const a = (i / n) * Math.PI * 2 - Math.PI / 2;
      const wave = Math.cos(a * tips + phase);
      const r = 39 + Math.sign(wave) * Math.pow(Math.abs(wave), 0.7) * 7;
      push(Math.cos(a) * r, Math.sin(a) * r);
    }
  } else if (family === 'cloud') {
    const bumps = 5 + Math.floor(rnd() * 3);
    const phase = rnd() * Math.PI * 2;
    for (let i = 0; i < n; i++) {
      const a = (i / n) * Math.PI * 2 - Math.PI / 2;
      const wave = Math.cos(a * bumps + phase);
      const r = 42 + wave * 5 + Math.sin(a * 9 + phase * 2) * 1.3;
      push(Math.cos(a) * r, Math.sin(a) * r);
    }
  } else {
    const lobes = 9 + Math.floor(rnd() * 3);
    const phase = rnd() * Math.PI;
    const bite = rnd() > 0.5 ? rnd() * Math.PI * 2 : null;
    for (let i = 0; i < n; i++) {
      const a = (i / n) * Math.PI * 2 - Math.PI / 2;
      let r = 45.4 + Math.cos(a * lobes + phase) * 3.8;
      r += Math.sin(a * 17 + phase * 2) * 0.55;
      if (bite !== null) {
        let d = Math.abs(a - bite);
        if (d > Math.PI) d = Math.PI * 2 - d;
        if (d < 0.22) r -= Math.pow(0.22 - d, 1.35) * 42;
      }
      push(Math.cos(a) * r, Math.sin(a) * r);
    }
  }
  return `polygon(${pts.join(',')})`;
}

// Пастельные «вкусы» печенек: Material You-палитра.
const COOKIE_TASTES = [
  ['#ffb3c7', '#f4739a'], // клубника
  ['#b9c6ff', '#7b8cff'], // черника
  ['#ffd6a5', '#f5a524'], // карамель
  ['#a8ecd0', '#3fc79a'], // мята
  ['#d9c2ff', '#a273f2'], // лаванда
  ['#ffc9b0', '#f2825c'], // персик
  ['#a9e4ff', '#4aa8e0'], // голубая глазурь
  ['#f4f0a6', '#d4c93a'], // лимон
  ['#ffbde0', '#e070b8'], // малина
  ['#c7f0c1', '#6cc35f'], // яблоко
];

function cookieTaste(seed) {
  let h = 0;
  const src = String(seed === undefined || seed === null ? 'arpi' : seed);
  for (let i = 0; i < src.length; i++) h = (h * 31 + src.charCodeAt(i)) % 9973;
  const pair = COOKIE_TASTES[h % COOKIE_TASTES.length];
  const shift = (h % 24) - 12;
  return { a: pair[0], b: pair[1], shift };
}

// Моно-иконки для аватарок (как на фото): тонкие линии на пастели.
const AVATAR_FRAMES = [
  { id: '', label: 'Без рамки' },
  { id: 'neon', label: 'Неон' },
  { id: 'gold', label: 'Золото' },
  { id: 'fire', label: 'Огонь' },
  { id: 'orbit', label: 'Орбита' },
  { id: 'mint', label: 'Мята' },
  { id: 'violet', label: 'Фиолет' },
  { id: 'ice', label: 'Лёд' },
  { id: 'rainbow', label: 'Радуга' },
  { id: 'rose', label: 'Роза' },
  { id: 'vip-dolphin', label: 'Дельфин', vip: true, gif: '/assets/frames/frame-dolphin.gif?v=33' },
  { id: 'vip-fox', label: 'Лиса', vip: true, gif: '/assets/frames/frame-fox.gif?v=33' },
  { id: 'vip-crow', label: 'Ворон', vip: true, gif: '/assets/frames/frame-crow.gif?v=33' },
  { id: 'vip-dragon', label: 'Дракон', vip: true, gif: '/assets/frames/frame-dragon.gif?v=33' },
  { id: 'vip-cat', label: 'Кот', vip: true, gif: '/assets/frames/frame-cat.gif?v=33' },
  { id: 'vip-owl', label: 'Сова', vip: true, gif: '/assets/frames/frame-owl.gif?v=33' },
  { id: 'vip-wolf', label: 'Волк', vip: true, gif: '/assets/frames/frame-wolf.gif?v=33' },
  { id: 'vip-phoenix', label: 'Феникс', vip: true, gif: '/assets/frames/frame-phoenix.gif?v=33' },
  { id: 'vip-unicorn', label: 'Единорог', vip: true, gif: '/assets/frames/frame-unicorn.gif?v=33' },
  { id: 'vip-snowflake', label: 'Снежинка', vip: true, gif: '/assets/frames/frame-snowflake.gif?v=33' },
  { id: 'vip-aurora', label: 'Аврора', vip: true, gif: '/vip/frame-aurora.gif' },
  { id: 'vip-pulse', label: 'Пульс', vip: true, gif: '/vip/frame-pulse.gif' },
];
const FRAME_GIFS = Object.fromEntries(
  AVATAR_FRAMES.filter((f) => f.gif).map((f) => [f.id, f.gif]),
);
const VIP_BADGE_GIFS = {
  gold: '/vip/badge-gold.gif', fox: '/vip/badge-fox.gif', crow: '/vip/badge-crow.gif',
  dragon: '/vip/badge-dragon.gif', cat: '/vip/badge-cat.gif', ruby: '/vip/badge-sparkle.gif',
  ice: '/vip/badge-star.gif', neon: '/vip/badge-fire.gif', tree: '/vip/badge-tayna-tree.gif',
};
const TAYNA_BADGE_GIF = '/vip/badge-tayna-tree.gif';
const VIP_BADGE_LABELS = {
  gold: 'Золотой слиток', fox: 'Лиса', crow: 'Ворон', dragon: 'Дракон',
  cat: 'Кот', ruby: 'Рубин', ice: 'Лёд', neon: 'Неон',
};
const VIP_NICK_LABELS = {
  none: 'Обычный', lime: 'Лайм', rainbow: 'Радуга', ice: 'Лёд', fire: 'Огонь',
};
const VIP_GIF_CATALOG = [
  { id: 'gif-sparkle', label: 'Блёстки', url: 'https://arpimessenger.alwaysdata.net/vip/frame-sparkle.gif' },
  { id: 'gif-hearts', label: 'Сердечки', url: 'https://arpimessenger.alwaysdata.net/vip/frame-hearts.gif' },
  { id: 'gif-stars', label: 'Звёзды', url: 'https://arpimessenger.alwaysdata.net/vip/frame-stars.gif' },
  { id: 'gif-aurora', label: 'Аврора', url: 'https://arpimessenger.alwaysdata.net/vip/frame-aurora.gif' },
  { id: 'gif-pulse', label: 'Пульс', url: 'https://arpimessenger.alwaysdata.net/vip/frame-pulse.gif' },
];
const ASSET_ALIASES = [
  [/^https?:\/\/png\.pngtree\.com\/.*15291805\.png(?:\?.*)?$/i, '/vip/frame-decoration.png'],
];
function normalizeAssetUrl(value) {
  if (!value || typeof value !== 'string') return '';
  let raw = value.trim();
  if (!raw) return '';
  for (const [pattern, replacement] of ASSET_ALIASES) {
    if (pattern.test(raw)) { raw = replacement; break; }
  }
  try {
    const url = new URL(raw, location.origin);
    if (url.protocol !== 'http:' && url.protocol !== 'https:') return raw;
    const sharedAsset = url.pathname.startsWith('/vip/') || url.pathname.startsWith('/assets/');
    const mirrorHost = url.hostname === 'arpi.lozan.com' || url.hostname === 'arpimessenger.alwaysdata.net';
    if (sharedAsset && (url.origin === location.origin || mirrorHost)) {
      return location.origin + url.pathname + url.search;
    }
  } catch (err) { /* не ссылка — оставляем как есть */ }
  return raw;
}
const AVATAR_ICONS = {
  molecule: {
    label: 'Молекула',
    svg: '<path d="M24 9 37 16.5 37 31.5 24 39 11 31.5 11 16.5Z"/>' +
      '<circle cx="24" cy="9" r="3.4"/><circle cx="37" cy="16.5" r="3.4"/>' +
      '<circle cx="37" cy="31.5" r="3.4"/><circle cx="24" cy="39" r="3.4"/>' +
      '<circle cx="11" cy="31.5" r="3.4"/><circle cx="11" cy="16.5" r="3.4"/>' +
      '<path d="M24 21.5v6M24 21.5l-4.2-2.9M24 21.5l4.2-2.9"/>',
  },
  orbit: {
    label: 'Орбита',
    svg: '<circle cx="24" cy="24" r="3.6"/>' +
      '<ellipse cx="24" cy="24" rx="17" ry="7" transform="rotate(-28 24 24)"/>' +
      '<circle cx="37.4" cy="14.6" r="2.6"/>',
  },
  atom: {
    label: 'Атом',
    svg: '<ellipse cx="24" cy="24" rx="17" ry="7"/>' +
      '<ellipse cx="24" cy="24" rx="17" ry="7" transform="rotate(60 24 24)"/>' +
      '<ellipse cx="24" cy="24" rx="17" ry="7" transform="rotate(120 24 24)"/>' +
      '<circle cx="24" cy="24" r="2.6"/>',
  },
  flower: {
    label: 'Цветок',
    svg: '<circle cx="24" cy="24" r="3.2"/>' +
      '<circle cx="24" cy="13.6" r="5.4"/><circle cx="33" cy="18.8" r="5.4"/>' +
      '<circle cx="33" cy="29.2" r="5.4"/><circle cx="24" cy="34.4" r="5.4"/>' +
      '<circle cx="15" cy="29.2" r="5.4"/><circle cx="15" cy="18.8" r="5.4"/>',
  },
  spark: {
    label: 'Искра',
    svg: '<path d="M24 6 27.4 18.6 40 22 27.4 25.4 24 38 20.6 25.4 8 22 20.6 18.6Z"/>',
  },
  drop: {
    label: 'Капля',
    svg: '<path d="M24 8c5 8 10 12.5 10 18a10 10 0 0 1-20 0c0-5.5 5-10 10-18Z"/>',
  },
  wave: {
    label: 'Волна',
    svg: '<path d="M6 20c4-7 8-7 12 0s8 7 12 0 8-7 12 0"/>' +
      '<path d="M6 30c4-7 8-7 12 0s8 7 12 0 8-7 12 0"/>',
  },
  bolt: {
    label: 'Молния',
    svg: '<path d="M27 6 14 27h8l-3 15 15-22h-8Z"/>',
  },
  heart: {
    label: 'Сердце',
    svg: '<path d="M24 38S10 29.6 10 20.8a7.6 7.6 0 0 1 14-4 7.6 7.6 0 0 1 14 4C38 29.6 24 38 24 38Z"/>',
  },
  planet: {
    label: 'Планета',
    svg: '<circle cx="24" cy="24" r="10"/>' +
      '<ellipse cx="24" cy="24" rx="20" ry="6" transform="rotate(-20 24 24)"/>',
  },
  shield: {
    label: 'Щит',
    svg: '<path d="M24 6 37 11v10c0 9-7 15-13 18-6-3-13-9-13-18V11Z"/>' +
      '<path d="m18.6 24.2 4 4 7.4-8"/>',
  },
};

const SVG_NS = 'http://www.w3.org/2000/svg';

function avatarIconNode(id) {
  const item = AVATAR_ICONS[id];
  if (!item) return null;
  const svg = document.createElementNS(SVG_NS, 'svg');
  svg.setAttribute('viewBox', '0 0 48 48');
  svg.setAttribute('class', 'avatar-icon');
  svg.setAttribute('aria-hidden', 'true');
  svg.innerHTML = item.svg;
  return svg;
}

function paintAvatar(node, name, seed, isChannel = false, avatar = '', icon = '', frame = '', frameGif = '') {
  if (!node) return;
  node.classList.toggle('avatar-channel', !!isChannel);
  node.classList.toggle('avatar-cookie', !isChannel);
  for (const f of AVATAR_FRAMES) {
    if (f.id) node.classList.remove('frame-' + f.id);
  }
  if (frame) node.classList.add('frame-' + frame);
  node.replaceChildren();
  const shape = el('div', { class: 'avatar-shape' });
  if (avatar) {
    shape.append(el('img', { class: 'avatar-img', src: avatar, alt: '' }));
    node.append(shape);
  } else {
    const taste = cookieTaste(seed);
    shape.style.background =
      `radial-gradient(circle at 30% 24%, rgba(255,255,255,.55), rgba(255,255,255,0) 42%),` +
      `radial-gradient(circle at 72% 78%, rgba(255,255,255,.22), rgba(255,255,255,0) 38%),` +
      `linear-gradient(145deg, ${taste.a}, ${taste.b})`;
    const iconNode = !isChannel && icon ? avatarIconNode(icon) : null;
    if (iconNode) {
      shape.append(iconNode);
      shape.dataset.icon = icon;
    } else {
      shape.textContent = initials(name);
    }
    if (!isChannel) {
      const h = hue(seed);
      shape.style.color = iconNode ? 'rgba(46, 24, 92, .88)' : 'rgba(40, 20, 60, .72)';
      shape.style.textShadow = iconNode ? 'none' : '0 1px 0 rgba(255,255,255,.35)';
      shape.dataset.hue = String(h);
    }
    node.append(shape);
  }
  const gif = normalizeAssetUrl(FRAME_GIFS[frame] || frameGif || '');
  if (gif && !isChannel) {
    node.append(el('img', { class: 'avatar-vip-gif', src: gif, alt: '', loading: 'lazy' }));
  }
}

function enableAvatarProfile(node, user) {
  if (!node) return;
  if (!user || !Number(user.id)) {
    node.onclick = null;
    node.onkeydown = null;
    node.classList.remove('avatar-profile-target');
    node.removeAttribute('role');
    node.removeAttribute('tabindex');
    return;
  }
  node.classList.add('avatar-profile-target');
  node.setAttribute('role', 'button');
  node.setAttribute('tabindex', '0');
  node.setAttribute('aria-label', 'Открыть профиль ' + (user.name || 'пользователя'));
  node.onclick = (event) => { event.stopPropagation(); openPublicProfile(user); };
  node.onkeydown = (event) => {
    if (event.key !== 'Enter' && event.key !== ' ') return;
    event.preventDefault();
    event.stopPropagation();
    openPublicProfile(user);
  };
}

const OWNER_BADGE_LABEL = 'Создатель месенджера';

function ownerBadge(user) {
  if (!user || !user.is_owner) return null;
  const badge = el('span', {
    class: 'verified-badge is-owner owner-badge',
    title: OWNER_BADGE_LABEL,
    role: 'img',
    'aria-label': OWNER_BADGE_LABEL,
  });
  badge.innerHTML = '<svg class="ico"><use href="#i-crown"></use></svg>';
  badge.addEventListener('click', (event) => {
    event.preventDefault();
    event.stopPropagation();
    toast(OWNER_BADGE_LABEL);
  });
  return badge;
}

function verifiedBadge(user) {
  if (!user || !user.verified) return null;
  const badge = el('span', {
    class: 'verified-badge',
    title: 'Подтверждённый аккаунт',
    role: 'img',
    'aria-label': 'Подтверждённый аккаунт',
  });
  badge.innerHTML = '<svg class="ico"><use href="#i-verified"></use></svg>';
  badge.addEventListener('click', (event) => {
    event.preventDefault();
    event.stopPropagation();
    toast('Подтверждённый аккаунт');
  });
  return badge;
}

function vipBadge(user) {
  const tayna = !!user.tayna_badge;
  const badgeId = tayna ? 'tree' : (user.vip_badge || 'gold');
  const gif = normalizeAssetUrl(tayna ? TAYNA_BADGE_GIF
    : (user.vip_badge_gif || VIP_BADGE_GIFS[badgeId] || VIP_BADGE_GIFS.gold));
  const label = tayna ? 'Тайна желаний' : (VIP_BADGE_LABELS[badgeId] || 'VIP');
  const title = tayna ? 'Значок за прохождение «Тайны желаний»'
    : 'Этот пользователь поддержал разработку ARPI';
  const badge = el('span', {
    class: 'premium-badge vip-badge vip-badge-' + badgeId,
    title,
    role: 'img',
    'aria-label': (tayna ? 'Особый значок: ' : 'VIP-значок: ') + label + '. ' + title,
  });
  if (gif) {
    badge.append(el('img', { class: 'vip-badge-gif', src: gif, alt: '', loading: 'lazy' }));
  } else {
    badge.textContent = '🥇';
  }
  badge.addEventListener('click', (event) => {
    event.preventDefault();
    event.stopPropagation();
    toast(title);
  });
  return badge;
}

function premiumBadge(user) {
  if (!user) return null;
  const badges = [];
  if (user.tayna_badge) badges.push(vipBadge({ ...user, tayna_badge: true }));
  if (user.premium || user.is_owner) badges.push(vipBadge({ ...user, tayna_badge: false }));
  if (!badges.length) return null;
  return badges;
}

function userBadges(user) {
  if (!user) return [];
  const badges = [ownerBadge(user), verifiedBadge(user), ...(premiumBadge(user) || [])];
  return badges.filter(Boolean);
}

function nameWithBadge(name, user, cls = '') {
  const wrap = el('span', { class: ('name-wrap ' + cls).trim() });
  let nickClass = 'name-text';
  if (user && (user.premium || user.is_owner) && user.vip_nick && user.vip_nick !== 'none') {
    nickClass += ' vip-nick vip-nick-' + user.vip_nick;
  }
  wrap.append(el('span', { class: nickClass, text: name }));
  for (const badge of userBadges(user)) wrap.append(badge);
  return wrap;
}

function userBadge(user) {
  const frag = document.createDocumentFragment();
  for (const badge of userBadges(user)) frag.append(badge);
  return frag;
}

const timeFmt = new Intl.DateTimeFormat('ru-RU', { hour: '2-digit', minute: '2-digit' });
const dateFmt = new Intl.DateTimeFormat('ru-RU', { day: '2-digit', month: '2-digit', year: 'numeric' });
const fmtTime = (ms) => timeFmt.format(new Date(ms));

function dayKey(ms) {
  const d = new Date(ms);
  return d.getFullYear() + '-' + d.getMonth() + '-' + d.getDate();
}

function fmtDay(ms) {
  const d = new Date(ms);
  const now = new Date();
  const same = (a, b) => a.getFullYear() === b.getFullYear() && a.getMonth() === b.getMonth() && a.getDate() === b.getDate();
  if (same(d, now)) return 'Сегодня';
  const y = new Date(now);
  y.setDate(now.getDate() - 1);
  if (same(d, y)) return 'Вчера';
  return dateFmt.format(d);
}

function plural(n, one, few, many) {
  const m10 = n % 10, m100 = n % 100;
  if (m10 === 1 && m100 !== 11) return one;
  if (m10 >= 2 && m10 <= 4 && (m100 < 10 || m100 >= 20)) return few;
  return many;
}

function scrollBottom() {
  const box = $('#messages');
  if (!box) return;
  // Сразу (а не только в rAF): в фоновой вкладке requestAnimationFrame
  // не вызывается, и новые сообщения оставались за нижней границей.
  box.scrollTop = box.scrollHeight;
  requestAnimationFrame(() => { box.scrollTop = box.scrollHeight; });
}

/* ------------------------------------------------------------ авторизация */
function setAuthPhoto(dataUrl) {
  state.authAvatar = dataUrl || '';
  const preview = $('#photo-preview');
  const clear = $('#photo-clear');
  const hint = $('#photo-hint');
  if (dataUrl) {
    preview.style.backgroundImage = 'url("' + dataUrl + '")';
    preview.classList.add('has-photo');
    clear.hidden = false;
    hint.textContent = 'Фото выбрано — можно поменять';
  } else {
    preview.style.backgroundImage = '';
    preview.classList.remove('has-photo');
    clear.hidden = true;
    hint.textContent = 'Нажмите на кружок, чтобы выбрать фото';
  }
}

// Фото из галереи сжимаем до 320×320 — так оно быстро загружается и
// одинаково хорошо смотрится в круглой аватарке.
function pickAuthPhoto(file) {
  if (!file) return;
  if (!/^image\//.test(file.type)) return toast('Нужна картинка');
  if (file.size > 12 * 1024 * 1024) return toast('Фото слишком большое (до 12 МБ)');
  const reader = new FileReader();
  reader.onload = () => {
    const img = new Image();
    img.onload = () => {
      const size = 320;
      const canvas = document.createElement('canvas');
      canvas.width = size;
      canvas.height = size;
      const ctx = canvas.getContext('2d');
      const scale = Math.max(size / img.width, size / img.height);
      const w = Math.round(img.width * scale);
      const h = Math.round(img.height * scale);
      ctx.drawImage(img, Math.round((size - w) / 2), Math.round((size - h) / 2), w, h);
      let data = canvas.toDataURL('image/jpeg', 0.86);
      if (data.length > 620000) data = canvas.toDataURL('image/jpeg', 0.7);
      setAuthPhoto(data);
      toast('Фото добавлено к аккаунту');
    };
    img.onerror = () => toast('Не удалось прочитать фото');
    img.src = String(reader.result);
  };
  reader.onerror = () => toast('Не удалось прочитать фото');
  reader.readAsDataURL(file);
}

$('#photo-pick').addEventListener('click', () => $('#photo-file').click());
$('#photo-file').addEventListener('change', (event) => {
  pickAuthPhoto(event.target.files && event.target.files[0]);
  event.target.value = '';
});
$('#photo-clear').addEventListener('click', () => setAuthPhoto(''));

function setAuthMode(mode) {
  state.authMode = mode;
  const seg = $('#segmented');
  seg.dataset.mode = mode;
  $$('.seg-btn', seg).forEach((b) => b.classList.toggle('is-active', b.dataset.mode === mode));
  $('#field-photo').hidden = mode !== 'register';
  $('#field-name').hidden = mode !== 'register';
  $('#in-name').required = mode === 'register';
  $('#field-username').hidden = mode !== 'register';
  $('#in-username').required = mode === 'register';
  $('#field-phone').hidden = mode !== 'register';
  $('#in-pass').autocomplete = mode === 'register' ? 'new-password' : 'current-password';
  const idInput = $('#in-email');
  if (mode === 'register') {
    idInput.type = 'email';
    idInput.autocomplete = 'email';
    idInput.placeholder = 'Почта';
  } else {
    idInput.type = 'text';
    idInput.autocomplete = 'username';
    idInput.placeholder = 'Почта или телефон';
  }
  $('#auth-submit').textContent = mode === 'register' ? 'Создать аккаунт' : 'Войти';
  $('#auth-note').textContent = mode === 'register'
    ? 'Регистрация по почте и фото. Пароль — от 8 символов, буква и цифра.'
    : 'Вход по почте или номеру телефона.';
}

$$('.seg-btn').forEach((btn) => {
  btn.addEventListener('click', () => setAuthMode(btn.dataset.mode));
});

$('#toggle-pass').addEventListener('click', () => {
  const input = $('#in-pass');
  const show = input.type === 'password';
  input.type = show ? 'text' : 'password';
  $('#toggle-pass .ico use').setAttribute('href', show ? '#i-eye-off' : '#i-eye');
});

$('#auth-form').addEventListener('submit', async (event) => {
  event.preventDefault();
  const identifier = $('#in-email').value.trim();
  const password = $('#in-pass').value;
  const name = $('#in-name').value.trim();
  const username = $('#in-username').value.trim();
  const phone = $('#in-phone').value.trim();
  const submit = $('#auth-submit');

  if (!identifier) return toast(state.authMode === 'register' ? 'Введите почту' : 'Введите почту или телефон');
  if (!password) return toast('Введите пароль');
  if (state.authMode === 'register' && name.length < 2) return toast('Введите имя (от 2 символов)');

  submit.disabled = true;
  try {
    const payload = state.authMode === 'register'
      ? await api('/api/register', { body: { email: identifier, password, name, username, phone, avatar: state.authAvatar || '' } })
      : await api('/api/login', { body: { login: identifier, email: identifier, password } });
    state.user = payload.user;
    await enterApp();
    if (payload.demo_code) {
      toast('Аккаунт создан. Код подтверждения почты (демо): ' + payload.demo_code);
    } else {
      toast('С возвращением, ' + payload.user.name + '!');
    }
  } catch (err) {
    toast(err.message);
  } finally {
    submit.disabled = false;
  }
});

/* ------------------------------------------------------------ вход в приложение */
async function enterApp() {
  const data = await api('/api/bootstrap');
  state.user = data.user;
  loadPinnedPosts();
  state.channels = data.channels;
  state.dms = data.dms;
  state.groups = data.groups || [];
  state.discover = data.discover;
  state.active = null;
  state.messages = [];
  state.msgSig = '';
  state.seen.clear();
  state.posts = [];
  $('#auth').hidden = true;
  $('#app').hidden = false;
  $('#app').classList.remove('chat-open');
  $('#chat').hidden = true;
  $('#chat-empty').hidden = false;
  paintAvatar($('#rail-avatar'), state.user.name, state.user.id, false, state.user.avatar || '', state.user.avatar_icon || '', state.user.avatar_frame || '', state.user.vip_frame_gif || '');
  applyDynamicColor(state.user);
  setView('chats');
  state.sseEnabled = data.sse !== false;
  startRealtime();
  startCallWatch();
  updateNotifySub();
  updateProfileTheme();
  loadUsers('');
  loadPosts();
  syncPremiumStatus();
  // ARPI 30: «Избранное» — личный чат с самим собой для заметок и ссылок.
  ensureFavorites();
  refreshPresence();
  checkWalletDropHint();
}

/* ------------------------------------------------------------ список */
function matches(...values) {
  const q = state.search.trim().toLowerCase();
  if (!q) return true;
  return values.some((v) => String(v || '').toLowerCase().includes(q));
}

function isActive(kind, id) {
  return state.active && state.active.kind === kind && state.active.id === id;
}

function listForKind(kind) {
  if (kind === 'channel') return state.channels;
  if (kind === 'group') return state.groups;
  return state.dms;
}

function preview(text) {
  return String(text || '').replace(/\s+/g, ' ').slice(0, 90);
}

function listItemSig(item) {
  if (state.view === 'media') {
    return [item.id, item.att_name || '', item.created_at, item.user && item.user.id].join(':');
  }
  if (state.view === 'home') {
    return [item.id, (item.text || '').length, item.image ? 1 : 0, item.created_at,
      item.likes || 0, item.comments || 0, item.liked ? 1 : 0,
      state.pinnedPostIds.has(Number(item.id)) ? 1 : 0].join(':');
  }
  if (state.view === 'users') {
    return [item.id, item.name, item.username || '', item.verified ? 1 : 0,
      (item.avatar || '').length].join(':');
  }
  if (state.view === 'chats') {
    return [item._chat, item.id, item.name || (item.peer && item.peer.name) || '',
      item.unread || 0, item.last ? item.last.id : '', item.last ? (item.last.text || '').length : 0,
      item.members || 0, (item.member_list || []).length].join(':');
  }
  return [item.id, item.name, item.unread || 0, item.last ? item.last.id : '',
    item.is_public ? 1 : 0, item.members || 0].join(':');
}

function listSignature(items) {
  const active = state.active ? state.active.kind + state.active.id : '';
  return state.view + '|' + state.search + '|' + active + '|' + items.map(listItemSig).join('|');
}

// ARPI 2.0: защита от «прыжков» списка при большом количестве чатов.
// Пока пользователь листает, DOM не пересоздаём; отложенное обновление
// выполняем после остановки и удерживаем первую видимую карточку на месте.
const listScrollState = { userScrolling: false, timer: 0, dirty: false };

function listItemKey(item) {
  if (!item) return '';
  if (state.view === 'users') return 'u' + item.id;
  if (state.view === 'home') return 'p' + item.id;
  if (state.view === 'media') return 'm' + item.id;
  return 'c' + (item._chat || (item.kind || 'x')) + item.id;
}

function renderList(force) {
  const box = $('#list');
  const prevScroll = box.scrollTop;
  if (!force && listScrollState.userScrolling) {
    listScrollState.dirty = true;
    return;
  }
  const anchorNode = box.firstElementChild;
  const anchorKey = anchorNode ? anchorNode.dataset.key : '';
  const anchorDelta = anchorNode ? anchorNode.offsetTop - box.scrollTop : 0;
  let items = [];

  if (state.view === 'chats') {
    const groups = state.groups.map((g) => ({ ...g, _chat: 'group' }));
    const dms = state.dms.map((d) => ({ ...d, _chat: 'dm' }));
    const all = groups
      .filter((g) => matches(g.name, g.about, ...(g.member_list || []).map((m) => m.name)))
      .concat(dms.filter((d) => matches(d.peer.name, d.peer.email)));
    all.sort((a, b) => {
      const at = a.last ? a.last.created_at : a.created_at;
      const bt = b.last ? b.last.created_at : b.created_at;
      return bt - at;
    });
    if (state.folder === 'dm') items = all.filter((x) => x._chat === 'dm');
    else if (state.folder === 'groups') items = all.filter((x) => x._chat === 'group');
    else if (state.folder === 'unread') items = all.filter((x) => Number(x.unread) > 0);
    else items = all;
  } else if (state.view === 'channels') {
    items = state.channels.filter((c) => matches(c.name, c.about));
  } else if (state.view === 'discover') {
    items = state.discover.filter((c) => matches(c.name, c.about));
  } else if (state.view === 'users') {
    items = state.users.filter((u) => matches(u.name, u.email, u.username));
  } else if (state.view === 'home') {
    items = state.posts.filter((p) =>
      matches(p.text, p.user.name, p.user.username));
    items.sort((a, b) => Number(state.pinnedPostIds.has(Number(b.id))) - Number(state.pinnedPostIds.has(Number(a.id))));
  } else if (state.view === 'media') {
    items = state.media.filter((m) =>
      matches(m.text, m.att_name, m.user && m.user.name));
  }

  // Перерисовываем список только когда данные реально изменились.
  // Иначе опрос раз в 5 секунд пересоздавал DOM и экран «мигал».
  const sig = listSignature(items);
  if (!force && sig === state.listSig) return;
  state.listSig = sig;
  box.innerHTML = '';

  renderFeedStories();

  if (state.view === 'home' && !state.search) {
    box.append(downloadPostNode());
  }

  if (!items.length) {
    const text = state.view === 'chats'
      ? (state.search ? 'Ничего не найдено' : 'Пока нет чатов. Нажмите «+», чтобы написать человеку, или создайте закрытую группу.')
      : state.view === 'channels'
        ? (state.search ? 'Ничего не найдено' : 'У вас пока нет каналов. Создайте первый кнопкой «+».')
        : state.view === 'users'
          ? (state.search ? 'Пользователей не найдено' : 'Пользователей пока нет')
          : state.view === 'home'
            ? (state.search ? 'Постов не найдено' : 'Постов пока нет')
            : state.view === 'media'
              ? (state.search ? 'Файлов не найдено' : 'Файлы появятся, когда в чатах будут вложения')
              : 'Пока нет публичных каналов для обзора.';
    box.append(el('div', { class: 'empty-list', text }));
    updateInboxPill();
    return;
  }

  for (const item of items) {
    let node;
    if (state.view === 'users') {
      node = userNode(item);
    } else if (state.view === 'home') {
      node = postNode(item);
      if (state.pendingPostAnimations.has(Number(item.id))) {
        const text = node.querySelector('.post-text');
        const reducedMotion = window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
        if (text && text.textContent && document.body.classList.contains('animations') && !reducedMotion) {
          text.classList.add('post-type-in');
          text.addEventListener('animationend', () => state.pendingPostAnimations.delete(Number(item.id)), { once: true });
        } else state.pendingPostAnimations.delete(Number(item.id));
      }
    } else if (state.view === 'media') {
      node = mediaNode(item);
    } else {
      node = state.view === 'chats'
        ? (item._chat === 'group' ? groupNode(item) : dmNode(item))
        : channelNode(item, state.view === 'discover');
    }
    try { node.dataset.key = listItemKey(item); } catch (err) { /* ignore */ }
    box.append(node);
  }
  updateInboxPill();

  if (anchorKey) {
    const found = Array.from(box.children).find((n) => n.dataset.key === anchorKey);
    if (found) {
      box.scrollTop = Math.max(0, found.offsetTop - anchorDelta);
      return;
    }
  }
  box.scrollTop = prevScroll;
}

// Слушатель живёт на стабильном контейнере #list и не пересоздаётся.
(() => {
  const listEl = $('#list');
  if (!listEl) return;
  listEl.addEventListener('scroll', () => {
    listScrollState.userScrolling = true;
    clearTimeout(listScrollState.timer);
    listScrollState.timer = setTimeout(() => {
      listScrollState.userScrolling = false;
      if (listScrollState.dirty) {
        listScrollState.dirty = false;
        renderList(true);
      }
    }, 240);
  }, { passive: true });
})();

function updateInboxPill() {
  const pill = $('#inbox-pill');
  if (!pill) return;
  const total = state.dms.reduce((sum, d) => sum + (d.unread || 0), 0)
    + state.groups.reduce((sum, g) => sum + (g.unread || 0), 0);
  pill.hidden = !total;
  const count = $('#inbox-count');
  if (count) count.textContent = String(total);
}

$('#inbox-pill').addEventListener('click', () => {
  $('#app').classList.remove('chat-open');
  setView('chats');
});

function userNode(user) {
  const node = el('div', {
    class: 'item' + (isActive('dm', user.id) ? ' is-active' : ''),
    onclick: () => startDm(user.id),
  });
  const av = el('div', { class: 'avatar has-presence' });
  paintAvatar(av, user.name, user.id, false, user.avatar || '', user.avatar_icon || '', user.avatar_frame || '', user.vip_frame_gif || '');
  enableAvatarProfile(av, user);
  const body = el('div', { class: 'item-body' });
  const top = el('div', { class: 'item-top' },
    el('div', { class: 'item-name' }, nameWithBadge(user.name, user)),
    el('div', { class: 'item-time', text: user.verified ? '' : '' }),
  );
  const bottom = el('div', { class: 'item-bottom' },
    el('div', { class: 'item-preview', text: user.email || 'Без почты' }),
  );
  body.append(top, bottom);
  node.append(av, body);
  return node;
}

function postNode(post) {
  const own = state.user && post.user.id === state.user.id;
  const pinned = state.pinnedPostIds.has(Number(post.id));
  const node = el('div', {
    class: 'post' + (own ? ' post-own' : '') + (pinned ? ' post-pinned' : ''),
    id: 'post-' + post.id,
  });
  const av = el('div', { class: 'avatar post-avatar' });
  paintAvatar(av, post.user.name, post.user.id, false, post.user.avatar || '', post.user.avatar_icon || '', post.user.avatar_frame || '', post.user.vip_frame_gif || '');
  enableAvatarProfile(av, post.user);
  const body = el('div', { class: 'post-body' });
  const header = el('div', { class: 'post-header' },
    el('div', { class: 'post-name' }, nameWithBadge(post.user.name, post.user)),
    el('div', { class: 'post-username', text: post.user.username ? '@' + post.user.username : '' }),
    el('div', { class: 'post-time', text: fmtTime(post.created_at) }),
    pinned ? el('span', { class: 'post-pin-badge' }, svgIcon('i-pin'), 'Закреплено') : null,
  );
  const textWrap = el('div', { class: 'post-text', text: post.text });
  body.append(header, textWrap);
  if (post.image) {
    body.append(el('img', { class: 'post-image', src: post.image, alt: '', loading: 'lazy' }));
  }
  if (post.short) {
    const short = post.short;
    const wrap = el('div', { class: 'post-short' });
    const video = el('video', {
      class: 'post-short-video',
      controls: '',
      playsinline: '',
      loop: '',
      preload: 'metadata',
      poster: short.has_poster ? '/api/shorts/' + short.id + '/poster?v=26' : undefined,
      src: '/api/shorts/' + short.id + '/video?v=26',
    });
    video.muted = true;
    const foot = el('div', { class: 'post-short-foot' },
      el('span', { text: short.caption || ('Видео от ' + (short.user && short.user.name ? short.user.name : 'ARPI')) }),
      el('button', {
        class: 'post-short-open', type: 'button', text: 'Открыть Shorts',
        onclick: (ev) => { ev.stopPropagation(); closeDialogs(); openShortsById(short.id); },
      }));
    wrap.append(video, foot);
    body.append(wrap);
  }
  const lastComments = post.last_comments || [];
  if (lastComments.length) {
    const last = lastComments[lastComments.length - 1];
    body.append(el('div', {
      class: 'post-last-comment',
      onclick: () => openPostComments(post),
    }, el('b', { text: (last.user && last.user.name ? last.user.name : 'Комментарий') + ': ' }),
      el('span', { text: last.text })));
  }

  const actions = el('div', { class: 'post-actions' });
  const likeBtn = el('button', {
    class: 'post-act' + (post.liked ? ' is-liked' : ''),
    type: 'button',
    title: post.liked ? 'Убрать лайк' : 'Нравится',
    onclick: (ev) => { ev.stopPropagation(); togglePostLike(post.id, likeBtn); },
  }, svgIcon('i-heart'), el('span', { text: post.likes ? String(post.likes) : 'Нравится' }));
  const commentBtn = el('button', {
    class: 'post-act', type: 'button', title: 'Комментарии',
    onclick: (ev) => { ev.stopPropagation(); openPostComments(post); },
  }, svgIcon('i-comment'), el('span', { text: post.comments ? String(post.comments) : 'Комментарии' }));
  const shareBtn = el('button', {
    class: 'post-act', type: 'button', title: 'Поделиться',
    onclick: (ev) => { ev.stopPropagation(); sharePost(post); },
  }, svgIcon('i-send'), el('span', { text: 'Поделиться' }));
  const pinBtn = el('button', {
    class: 'post-act post-pin' + (pinned ? ' is-pinned' : ''), type: 'button',
    title: pinned ? 'Открепить' : 'Закрепить',
    onclick: (ev) => { ev.stopPropagation(); togglePinnedPost(post.id); },
  }, svgIcon('i-pin'), el('span', { text: pinned ? 'Открепить' : 'Закрепить' }));
  actions.append(likeBtn, commentBtn, shareBtn, pinBtn);
  const canDelete = own || !!(state.user && state.user.is_owner);
  if (canDelete) {
    actions.append(el('button', {
      class: 'post-act post-delete', type: 'button', title: 'Удалить пост',
      onclick: (ev) => { ev.stopPropagation(); deletePost(post.id); },
    }, svgIcon('i-trash'), el('span', { text: 'Удалить' })));
  }
  node.append(av, body, actions);
  return node;
}

function downloadPostNode() {
  const owner = {
    id: 2, name: 'ARPI', username: 'ARPI', is_owner: true, avatar_icon: 'spark',
  };
  const node = el('div', {
    class: 'post post-pinned post-download',
    id: 'post-download-app',
  });
  const av = el('div', { class: 'avatar post-avatar' });
  paintAvatar(av, owner.name, owner.id, false, '', owner.avatar_icon, '');
  const body = el('div', { class: 'post-body' });
  const header = el('div', { class: 'post-header' },
    el('div', { class: 'post-name' }, nameWithBadge(owner.name, owner)),
    el('div', { class: 'post-username', text: '@ARPI' }),
    el('div', { class: 'post-time', text: 'Официально' }),
    el('span', { class: 'post-pin-badge' }, svgIcon('i-pin'), 'Закреплено'),
  );
  body.append(header);
  body.append(el('div', { class: 'post-text' },
    el('b', { text: 'Скачай ARPI как приложение.' }),
    el('br'),
    document.createTextNode('На ПК — отдельное окно, а не браузер. На телефоне — APK с фоновыми уведомлениями и звонками. Войди в тот же аккаунт, и все чаты останутся на месте.')));

  const buttons = el('div', { class: 'dl-buttons' });
  buttons.append(
    el('a', {
      class: 'dl-btn dl-apk', href: '/download/arpi.apk', download: 'arpi.apk',
    },
      svgIcon('i-download'),
      el('span', { class: 'dl-btn-body' },
        el('b', { text: 'Скачать APK' }),
        el('small', { text: 'Android 7+ · телефон' }))),
    el('a', {
      class: 'dl-btn dl-exe', href: '/download/arpi-windows.exe', download: 'ARPI-Desktop.exe',
    },
      svgIcon('i-download'),
      el('span', { class: 'dl-btn-body' },
        el('b', { text: 'Скачать для ПК' }),
        el('small', { text: 'Windows 10/11 · .exe' }))),
  );
  body.append(buttons);
  body.append(el('div', { class: 'dl-note' }, svgIcon('i-lock'),
    el('span', { text: 'Windows: если появится предупреждение SmartScreen — «Подробнее» → «Выполнить всё равно». Файл без платной подписи.' })));

  const permission = notificationPermission();
  if (permission !== 'granted' && permission !== 'native') {
    const enable = el('button', {
      class: 'btn btn-tonal dl-notify', type: 'button', text: 'Включить уведомления',
    });
    enable.addEventListener('click', async (event) => {
      event.stopPropagation();
      const ok = await requestNotifications();
      if (ok) enable.remove();
    });
    body.append(el('div', { class: 'dl-notify-row' }, enable));
  }

  node.append(av, body);
  return node;
}

function dmNode(dm) {
  const selfChat = !!dm.self;
  const title = selfChat ? 'Избранное' : dm.peer.name;
  const node = el('div', {
    class: 'item' + (selfChat ? ' dm-self' : '') + (isActive('dm', dm.id) ? ' is-active' : '') + (dm.unread ? ' is-unread' : ''),
    onclick: () => openDm(dm),
  });
  const av = el('div', { class: 'avatar has-presence' });
  paintAvatar(av, title, dm.peer.id, false, dm.peer.avatar || '', dm.peer.avatar_icon || '', dm.peer.avatar_frame || '', dm.peer.vip_frame_gif || '');
  if (!selfChat) enableAvatarProfile(av, dm.peer);
  av.append(el('i', {
    class: 'presence-dot' + (dm.peer.online ? '' : ' off'),
    title: presenceText(dm.peer),
  }));
  const body = el('div', { class: 'item-body' });
  const top = el('div', { class: 'item-top' },
    el('div', { class: 'item-name' }, nameWithBadge(title, selfChat ? null : dm.peer)),
  );
  if (Number(dm.streak) > 0) top.append(streakChip(Number(dm.streak)));
  const bottom = el('div', { class: 'item-bottom' },
    el('div', { class: 'item-preview', text: dm.last ? preview(dm.last.text) : (selfChat ? 'Сохраните ссылку или мысль' : 'Нет сообщений') }),
  );
  if (dm.peer.mood) {
    bottom.append(el('span', { class: 'mood-chip', text: dm.peer.mood }));
  }
  const side = el('div', { class: 'item-side' });
  if (dm.last) side.append(el('div', { class: 'item-time', text: fmtTime(dm.last.created_at) }));
  if (dm.unread) {
    side.append(el('span', { class: 'badge', text: String(dm.unread) }));
  } else {
    side.append(el('button', {
      class: 'item-action', type: 'button', title: 'Открыть чат',
      onclick: (event) => { event.stopPropagation(); openDm(dm); },
    }, svgIcon('i-camera')));
  }
  body.append(top, bottom);
  node.append(av, body, side);
  return node;
}

function groupNode(group) {
  const node = el('div', {
    class: 'item item-group' + (isActive('group', group.id) ? ' is-active' : '') + (group.unread ? ' is-unread' : ''),
    onclick: () => openGroup(group),
  });
  const av = el('div', { class: 'avatar has-presence' });
  paintAvatar(av, group.name, group.id, false);
  const body = el('div', { class: 'item-body' });
  const top = el('div', { class: 'item-top' },
    el('div', { class: 'item-name' }, nameWithBadge(group.name, null)),
  );
  const members = group.members || (group.member_list || []).length;
  const who = group.last && group.last.user_name ? group.last.user_name + ': ' : '';
  const bottom = el('div', { class: 'item-bottom' },
    el('div', { class: 'item-preview', text: group.last ? who + preview(group.last.text) : 'Закрытая группа · ' + members + ' ' + plural(members, 'участник', 'участника', 'участников') }),
  );
  const side = el('div', { class: 'item-side' });
  if (group.last) side.append(el('div', { class: 'item-time', text: fmtTime(group.last.created_at) }));
  if (group.unread) side.append(el('span', { class: 'badge', text: String(group.unread) }));
  else side.append(el('span', { class: 'item-count', text: String(members) }));
  body.append(top, bottom);
  node.append(av, body, side);
  return node;
}

function channelNode(ch, discover) {
  const node = el('div', {
    class: 'item' + (isActive('channel', ch.id) ? ' is-active' : '') + (ch.unread ? ' is-unread' : ''),
    onclick: () => (discover ? joinAndOpen(ch) : openChannel(ch)),
  });
  const av = el('div', { class: 'avatar' });
  paintAvatar(av, ch.name, ch.id, true);
  const body = el('div', { class: 'item-body' });
  const nameRow = el('div', { class: 'item-name' });
  nameRow.append(document.createTextNode(ch.name));
  if (!ch.is_public) {
    const lock = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
    lock.setAttribute('class', 'ico');
    lock.style.width = '14px';
    lock.style.height = '14px';
    lock.style.marginLeft = '6px';
    lock.innerHTML = '<use href="#i-lock"></use>';
    nameRow.append(lock);
  }
  const top = el('div', { class: 'item-top' }, nameRow,
    el('div', { class: 'item-time', text: discover ? '' : (ch.last ? fmtTime(ch.last.created_at) : '') }));

  const bottom = el('div', { class: 'item-bottom' });
  if (discover) {
    bottom.append(el('div', { class: 'item-preview', text: preview(ch.about) || 'Публичный канал' }));
    bottom.append(el('span', { class: 'badge', style: 'background:var(--secondary-container);color:var(--on-secondary-container);padding:0 10px', text: 'Войти' }));
  } else {
    bottom.append(el('div', { class: 'item-preview', text: ch.last ? preview(ch.last.text) : 'Нет сообщений' }));
    if (ch.unread) bottom.append(el('span', { class: 'badge', text: String(ch.unread) }));
  }
  body.append(top, bottom);
  node.append(av, body);
  return node;
}

const viewStack = [];

function pushHistoryState() {
  try { history.pushState({ arpi: 1 }, ''); } catch (e) { /* ignore */ }
}

function setView(view, remember = true) {
  if (view === 'shorts') return openShorts();
  if (remember && state.view && state.view !== view) {
    viewStack.push(state.view);
    if (viewStack.length > 20) viewStack.shift();
    pushHistoryState();
  }
  state.view = view;
  if (view === 'chats' && state.folder === 'channels') state.folder = 'all';
  $$('.rail-item[data-view]').forEach((b) => b.classList.toggle('is-active', b.dataset.view === view));
  const filters = document.getElementById('chat-filters');
  if (filters) {
    filters.hidden = view !== 'chats';
    $$('.chat-filter', filters).forEach((b) => {
      b.classList.toggle('is-active', (b.dataset.filter || 'all') === state.folder);
    });
  }
  const meta = VIEW_META[view] || VIEW_META.chats;
  $('#list-title').textContent = meta.title;
  $('#list-sub').textContent = meta.sub;
  if (view === 'media') loadMedia();
  updatePostCreator();
  const groupBtn = $('#btn-new-group');
  if (groupBtn) groupBtn.hidden = view !== 'chats';
  renderList();
}

function updatePostCreator() {
  // Поле нового поста открывается только по нажатию на «+» на Главной.
  $('#post-creator').hidden = true;
}

$$('.rail-item').forEach((btn) => {
  btn.addEventListener('click', () => {
    if (btn.dataset.view === 'profile') return openProfileScreen();
    if (btn.dataset.view === 'shorts') return openShorts();
    if (btn.dataset.view) {
      $('#app').classList.remove('chat-open');
      setView(btn.dataset.view);
    }
  });
});

$('#list-search').addEventListener('input', (event) => {
  state.search = event.target.value;
  renderList();
});

$$('.chat-filter').forEach((btn) => {
  btn.addEventListener('click', () => {
    const filter = btn.dataset.filter || 'all';
    if (filter === 'channels') return setView('channels');
    state.folder = filter;
    $$('.chat-filter').forEach((b) => b.classList.toggle('is-active', b === btn));
    renderList(true);
  });
});

/* ------------------------------------------------------------ каналы */
async function openChannel(ch) {
  closeStickers();
  state.replyTo = null;
  renderReplyBar();
  state.active = { kind: 'channel', id: ch.id, data: ch };
  state.messages = [];
  state.msgSig = '';
  state.seen.clear();
  state.lastDay = '';
  $('#app').classList.add('chat-open');
  renderChatHeader();
  renderMessages();

  try {
    const res = await api(`/api/channels/${ch.id}/messages`);
    if (!isActive('channel', ch.id)) return;
    state.messages = res.messages;
    state.role = res.role;
    res.messages.forEach((m) => state.seen.add(m.id));
    renderMessages();
    markReadIfNeeded();
  } catch (err) {
    toast(err.message);
  }
}

async function joinAndOpen(ch) {
  try {
    const { channel } = await api(`/api/channels/${ch.id}/join`, { body: {} });
    state.discover = state.discover.filter((c) => c.id !== ch.id);
    if (!state.channels.some((c) => c.id === ch.id)) state.channels.unshift(channel);
    setView('channels');
    openChannel(channel);
    toast('Вы подписались на «' + channel.name + '»');
  } catch (err) {
    toast(err.message);
  }
}

function renderChatHeader() {
  const active = state.active;
  if (!active) return;
  $('#chat-empty').hidden = true;
  $('#chat').hidden = false;
  clearAttachment();

  const actions = $('#chat-actions');
  actions.innerHTML = '';

  const closeChatMenu = () => { const m = document.getElementById('chat-head-menu'); if (m) m.remove(); };
  const openChatMenu = () => {
    closeChatMenu();
    const menu = el('div', { class: 'chat-head-menu', id: 'chat-head-menu' });
    const add = (icon, label, fn, danger) => {
      const b = el('button', { class: 'chat-head-menu-item' + (danger ? ' is-danger' : ''), type: 'button' });
      b.append(el('span', { class: 'chat-head-menu-ico', text: icon }));
      b.append(el('span', { text: label }));
      b.addEventListener('click', () => { closeChatMenu(); fn(); });
      menu.append(b);
    };
    add('🔎', 'Поиск в переписке', async () => {
      const q = prompt('Найти текст в этом чате'); if (!q) return;
      try {
        const res = await api(`/api/messages/search?q=${encodeURIComponent(q)}&kind=${active.kind}&scope_id=${active.id}`);
        toast('Найдено: ' + (res.messages || []).length);
        if (res.messages && res.messages[0]) document.querySelector(`[data-msg-id="${res.messages[0].id}"]`)?.scrollIntoView({behavior:'smooth',block:'center'});
      } catch(e) { toast(e.message); }
    });
    add('⏱️', 'Таймер сообщений', async () => {
      const seconds = Number(prompt('Удалять сообщения через секунд (0 — выключить)', '0'));
      if (!Number.isFinite(seconds) || seconds < 0) return;
      localStorage.setItem('arpi-expire-' + active.kind + '-' + active.id, String(Math.min(seconds, 604800)));
      toast(seconds ? 'Таймер включён' : 'Таймер выключен');
    });
    if (active.kind === 'dm' && active.data.peer && active.data.peer.id) {
      add('🚫', 'Заблокировать', async () => {
        if (!confirm('Заблокировать пользователя?')) return;
        try { await api('/api/blocks', { body: { user_id: active.data.peer.id, blocked: true } }); toast('Пользователь заблокирован'); }
        catch(e) { toast(e.message); }
      }, true);
    }
    if (active.kind === 'channel' && active.data.role && active.data.role !== 'owner') {
      add('🚪', 'Отписаться', () => leaveChannel(), true);
    }
    if (active.kind === 'group') {
      add('👥', 'Участники', () => openGroupMembers());
      add('🚪', 'Покинуть группу', async () => {
        if (!confirm('Покинуть группу?')) return;
        try { await api(`/api/groups/${active.id}/leave`, { method: 'POST', body: {} }); closeChat(); await loadBootstrap(); }
        catch(e) { toast(e.message); }
      }, true);
    }
    // position near actions
    actions.style.position = 'relative';
    actions.append(menu);
    setTimeout(() => {
      const onDoc = (ev) => { if (!menu.contains(ev.target) && ev.target.id !== 'chat-more-btn') { closeChatMenu(); document.removeEventListener('pointerdown', onDoc, true); } };
      document.addEventListener('pointerdown', onDoc, true);
    }, 0);
  };

  const moreBtn = el('button', { class: 'icon-btn chat-more-btn', id: 'chat-more-btn', type: 'button', title: 'Ещё', 'aria-label': 'Меню чата', onclick: (e) => { e.stopPropagation(); const m = document.getElementById('chat-head-menu'); if (m) closeChatMenu(); else openChatMenu(); } }, svgIcon('i-more'));
  actions.append(moreBtn);

  if (active.kind === 'channel') {
    const ch = active.data;
    enableAvatarProfile($('#chat-avatar'), null);
    paintAvatar($('#chat-avatar'), ch.name, ch.id, true);
    $('#chat-name').textContent = ch.name;
    const members = ch.members || 0;
    $('#chat-sub').textContent =
      (ch.is_public ? 'Публичный канал' : 'Закрытый канал') + ' · ' +
      members + ' ' + plural(members, 'подписчик', 'подписчика', 'подписчиков');

    if (ch.role === 'owner') {
      actions.append(el('span', { class: 'muted chat-role-badge', text: 'владелец' }));
    }
  } else if (active.kind === 'group') {
    const group = active.data;
    enableAvatarProfile($('#chat-avatar'), null);
    paintAvatar($('#chat-avatar'), group.name, group.id, false);
    $('#chat-name').replaceChildren(nameWithBadge(group.name, null));
    const members = group.members || (group.member_list || []).length;
    $('#chat-sub').textContent = 'Закрытая группа · ' + members + ' ' +
      plural(members, 'участник', 'участника', 'участников');
    // участники доступны из меню (три точки)
  } else {
    const dm = active.data;
    const peer = dm.peer || {};
    const selfChat = !!dm.self;
    const title = selfChat ? 'Избранное' : (peer.name || '—');
    paintAvatar($('#chat-avatar'), title, peer.id || 0, false, peer.avatar || '', peer.avatar_icon || '', peer.avatar_frame || '', peer.vip_frame_gif || '');
    enableAvatarProfile($('#chat-avatar'), selfChat ? null : peer);
    $('#chat-name').replaceChildren(nameWithBadge(title, selfChat ? null : peer));

    // ARPI 30: строка под именем — почта, статус «В сети / Не в сети / Был(а) в 14:30»,
    // настроение и счётчик дней подряд.
    renderChatSub(dm);

    if (!selfChat) {
      actions.append(el('button', {
        class: 'btn btn-text', type: 'button', title: 'Позвонить',
        onclick: () => startCall(false),
      }, svgIcon('i-phone'), el('span', { text: 'Звонок' })));
      actions.append(el('button', {
        class: 'btn btn-text', type: 'button', title: 'Видеозвонок',
        onclick: () => startCall(true),
      }, svgIcon('i-video'), el('span', { text: 'Видео' })));
    }
    actions.append(boardButton());
  }

  updateComposer();
}

/* ARPI 30: кнопка общей доски есть в любом чате. */
function boardButton() {
  return el('button', {
    class: 'icon-btn', type: 'button', title: 'Общая доска',
    onclick: () => openBoard(),
  }, svgIcon('i-board'));
}

/* ARPI 30: присутствие — «В сети», «Не в сети» или «Был(а) в 14:30». */
function fmtClock(ts) {
  const d = new Date(Number(ts) || 0);
  if (!Number(ts)) return '';
  return String(d.getHours()).padStart(2, '0') + ':' + String(d.getMinutes()).padStart(2, '0');
}

function presenceText(p) {
  if (!p) return 'Не в сети';
  if (p.online) return 'В сети';
  if (p.last_seen) return 'Был(а) в ' + fmtClock(p.last_seen);
  return 'Не в сети';
}

function presenceChip(p) {
  const chip = el('span', { class: 'presence-chip', title: presenceText(p) });
  chip.append(el('i', { class: 'presence-dot' + (p && p.online ? '' : ' off') }),
    el('span', { text: presenceText(p) }));
  return chip;
}

function streakChip(days) {
  const badge = days >= 100 ? 100 : days >= 30 ? 30 : days >= 7 ? 7 : 0;
  const chip = el('span', {
    class: 'streak-chip',
    title: days + ' ' + plural(days, 'день', 'дня', 'дней') + ' подряд' +
      (badge ? ' · значок за ' + badge + ' дней' : ''),
  }, svgIcon('i-flame'), el('span', { text: String(days) }));
  if (badge) chip.dataset.badge = String(badge);
  return chip;
}

/* Перерисовываем только строку под именем: renderChatHeader сбрасывает
   черновик сообщения, поэтому его нельзя вызывать по таймеру. */
function renderChatSub(dm) {
  const sub = $('#chat-sub');
  if (!sub || !dm) return;
  const selfChat = !!dm.self;
  const peer = dm.peer || {};
  const line = el('div', { class: 'chat-sub-line' });
  line.append(el('span', {
    class: 'chat-sub-text',
    text: selfChat ? 'Заметки, ссылки и файлы для себя' : (peer.email || ''),
  }));
  line.append(presenceChip(selfChat ? state.user : peer));
  const mood = selfChat ? (state.user && state.user.mood) : peer.mood;
  if (mood) line.append(el('span', { class: 'mood-chip', text: mood }));
  const streak = Number(dm.streak) || 0;
  if (streak > 0) line.append(streakChip(streak));
  sub.replaceChildren(line);
}

/* ARPI 30: опрашиваем статус собеседника открытого чата. */
async function refreshPresence() {
  if (!state.user) return;
  const active = state.active;
  const ids = [];
  if (active && active.kind === 'dm' && active.data.peer && active.data.peer.id) {
    ids.push(active.data.peer.id);
    ids.push(state.user.id);
  }
  if (!ids.length) return;
  try {
    const res = await api('/api/presence?ids=' + ids.join(','));
    const map = (res && res.users) || {};
    const me = map[String(state.user.id)];
    if (me && state.user) {
      state.user.online = me.online;
      state.user.last_seen = me.last_seen;
      if (me.mood !== undefined) state.user.mood = me.mood;
    }
    if (active && active.kind === 'dm' && active.data.peer) {
      const hit = map[String(active.data.peer.id)];
      if (hit) {
        active.data.peer.online = hit.online;
        active.data.peer.last_seen = hit.last_seen;
        active.data.peer.mood = hit.mood;
        const item = state.dms.find((d) => d.id === active.id);
        if (item && item.peer) Object.assign(item.peer, hit);
        renderChatSub(active.data);
      }
    }
    // Статусы в списке чатов
    for (const dm of state.dms) {
      const hit = map[String(dm.peer && dm.peer.id)];
      if (hit && dm.peer) Object.assign(dm.peer, hit);
    }
    renderList();
  } catch (e) { /* сеть подрастёт */ }
}

function updateComposer() {
  const active = state.active;
  if (!active) return;
  const canPost = active.kind === 'dm' || active.kind === 'group' ||
    active.data.role === 'owner' || active.data.role === 'admin';
  $('#composer').hidden = !canPost;
  $('#composer-locked').hidden = canPost;
  if (!canPost) {
    $('#locked-text').textContent = 'Писать в канал может только владелец';
    $('#btn-join').hidden = true;
  }
}

async function leaveChannel() {
  const active = state.active;
  if (!active) return;
  try {
    await api(`/api/channels/${active.id}/leave`, { body: {} });
    state.channels = state.channels.filter((c) => c.id !== active.id);
    const copy = { ...active.data, joined: false, role: null, unread: 0 };
    if (!state.discover.some((c) => c.id === copy.id)) state.discover.unshift(copy);
    state.active = null;
    $('#chat').hidden = true;
    $('#chat-empty').hidden = false;
    $('#app').classList.remove('chat-open');
    renderList();
    toast('Вы отписались от канала');
  } catch (err) {
    toast(err.message);
  }
}

/* ------------------------------------------------------------ личные чаты */
async function openDm(dm) {
  closeStickers();
  state.replyTo = null;
  renderReplyBar();
  state.active = { kind: 'dm', id: dm.id, data: dm };
  state.messages = [];
  state.msgSig = '';
  state.seen.clear();
  state.lastDay = '';
  $('#app').classList.add('chat-open');
  renderChatHeader();
  renderMessages();

  try {
    const res = await api(`/api/dm/${dm.id}/messages`);
    if (!isActive('dm', dm.id)) return;
    state.messages = res.messages;
    res.messages.forEach((m) => state.seen.add(m.id));
    if (res.streak !== undefined) {
      state.active.data.streak = Number(res.streak) || 0;
      state.active.data.streak_badge = Number(res.streak_badge) || 0;
      const item = state.dms.find((d) => d.id === dm.id);
      if (item) { item.streak = state.active.data.streak; item.streak_badge = state.active.data.streak_badge; }
      renderChatSub(state.active.data);
    }
    renderMessages();
    markReadIfNeeded();
    refreshPresence();
  } catch (err) {
    toast(err.message);
  }
}

async function startDm(userId) {
  try {
    const { dm } = await api('/api/dm', { body: { user_id: userId } });
    closeDialogs();
    const idx = state.dms.findIndex((d) => d.id === dm.id);
    if (idx >= 0) state.dms[idx] = dm; else state.dms.unshift(dm);
    setView('chats');
    openDm(dm);
  } catch (err) {
    toast(err.message);
  }
}

/* ------------------------------------------------------------ закрытые группы */
async function openGroup(group) {
  closeStickers();
  state.replyTo = null;
  renderReplyBar();
  state.active = { kind: 'group', id: group.id, data: group };
  state.messages = [];
  state.msgSig = '';
  state.seen.clear();
  state.lastDay = '';
  $('#app').classList.add('chat-open');
  renderChatHeader();
  renderMessages();

  try {
    const res = await api(`/api/groups/${group.id}/messages`);
    if (!isActive('group', group.id)) return;
    state.messages = res.messages;
    state.role = res.role;
    if (res.group) {
      state.active.data = res.group;
      const idx = state.groups.findIndex((g) => g.id === group.id);
      if (idx >= 0) state.groups[idx] = { ...state.groups[idx], ...res.group };
      renderChatHeader();
    }
    res.messages.forEach((m) => state.seen.add(m.id));
    renderMessages();
    markReadIfNeeded();
  } catch (err) {
    toast(err.message);
  }
}

let groupPickUsers = [];
let groupPicked = new Set();

async function fetchPeople(query) {
  const { users } = await api('/api/users?q=' + encodeURIComponent(query || ''));
  return users || [];
}

function personRow(user, selected, onclick) {
  const avatar = el('div', { class: 'avatar avatar-sm has-presence' });
  paintAvatar(avatar, user.name, user.id, false, user.avatar || '', user.avatar_icon || '', user.avatar_frame || '', user.vip_frame_gif || '');
  enableAvatarProfile(avatar, user);
  const row = el('button', {
    class: 'user-row' + (selected ? ' is-selected' : ''),
    type: 'button',
    onclick,
  }, avatar,
    el('div', { class: 'user-row-body' },
      el('div', { class: 'user-row-name' }, nameWithBadge(user.name, user)),
      el('small', { text: user.email || '' })),
    el('span', { class: 'user-row-check' }, selected ? '✓' : '+'));
  return row;
}

function updateGroupPickCount() {
  const count = $('#grp-count');
  if (count) count.textContent = 'Выбрано: ' + groupPicked.size;
}

async function loadGroupPicker() {
  const box = $('#grp-users');
  box.innerHTML = '';
  try {
    groupPickUsers = await fetchPeople('');
    renderGroupPicker();
  } catch (err) {
    box.append(el('div', { class: 'empty-list', text: err.message }));
  }
}

function renderGroupPicker() {
  const box = $('#grp-users');
  if (!box) return;
  box.innerHTML = '';
  if (!groupPickUsers.length) {
    box.append(el('div', { class: 'empty-list', text: 'Пока нет других пользователей' }));
    return;
  }
  for (const user of groupPickUsers) {
    box.append(personRow(user, groupPicked.has(user.id), () => {
      if (groupPicked.has(user.id)) groupPicked.delete(user.id);
      else groupPicked.add(user.id);
      renderGroupPicker();
      updateGroupPickCount();
    }));
  }
}

function openGroupDialog() {
  groupPicked.clear();
  $('#grp-name').value = '';
  $('#grp-about').value = '';
  updateGroupPickCount();
  loadGroupPicker();
  openDialog('dlg-group');
}

$('#grp-create').addEventListener('click', async () => {
  const name = $('#grp-name').value.trim();
  const about = $('#grp-about').value.trim();
  if (name.length < 2) return toast('Название группы: от 2 символов');
  const button = $('#grp-create');
  button.disabled = true;
  try {
    const { group } = await api('/api/groups', {
      body: { name, about, member_ids: Array.from(groupPicked) },
    });
    state.groups.unshift(group);
    closeDialogs();
    setView('chats');
    openGroup(group);
    toast('Группа «' + group.name + '» создана');
  } catch (err) {
    toast(err.message);
  } finally {
    button.disabled = false;
  }
});

async function openGroupMembers() {
  const active = state.active;
  if (!active || active.kind !== 'group') return;
  const group = active.data;
  const box = $('#gm-chips');
  const addBox = $('#gm-users');
  const addHead = $('#gm-add-head');
  box.innerHTML = '';
  addBox.innerHTML = '';
  const members = group.member_list || [];
  const isOwner = group.role === 'owner' || group.owner_id === (state.user && state.user.id);

  $('#gm-title').textContent = group.name;
  $('#gm-sub').textContent = 'Закрытая группа · ' + members.length + ' ' +
    plural(members.length, 'участник', 'участника', 'участников') +
    (isOwner ? ' · вы можете добавлять и удалять людей' : '');
  $('#gm-leave').hidden = isOwner;

  for (const member of members) {
    const chip = el('span', { class: 'member-chip' },
      nameWithBadge(member.name, member),
      member.id === group.owner_id
        ? el('span', { class: 'member-owner', text: 'владелец' })
        : null,
    );
    if (isOwner && member.id !== group.owner_id) {
      chip.append(el('button', {
        class: 'member-remove', type: 'button', title: 'Удалить из группы',
        onclick: async (event) => {
          event.stopPropagation();
          try {
            const res = await api(`/api/groups/${group.id}/members/remove`, {
              body: { user_id: member.id },
            });
            state.active.data = res.group;
            const idx = state.groups.findIndex((g) => g.id === group.id);
            if (idx >= 0) state.groups[idx] = { ...state.groups[idx], ...res.group };
            openGroupMembers();
            renderChatHeader();
            renderList();
            toast(member.name + ' удалён из группы');
          } catch (err) {
            toast(err.message);
          }
        },
      }, '×'));
    }
    box.append(chip);
  }

  addHead.hidden = !isOwner;
  openDialog('dlg-group-members');
  if (!isOwner) return;
  try {
    const people = await fetchPeople('');
    const ids = new Set(members.map((m) => m.id));
    const candidates = people.filter((p) => !ids.has(p.id));
    if (!candidates.length) {
      addBox.append(el('div', { class: 'empty-list', text: 'Все пользователи уже в группе' }));
    }
    for (const person of candidates) {
      addBox.append(personRow(person, false, async () => {
        try {
          const res = await api(`/api/groups/${group.id}/members`, {
            body: { member_ids: [person.id] },
          });
          state.active.data = res.group;
          const idx = state.groups.findIndex((g) => g.id === group.id);
          if (idx >= 0) state.groups[idx] = { ...state.groups[idx], ...res.group };
          openGroupMembers();
          renderChatHeader();
          renderList();
          toast(person.name + ' добавлен в группу');
        } catch (err) {
          toast(err.message);
        }
      }));
    }
  } catch (err) {
    addBox.append(el('div', { class: 'empty-list', text: err.message }));
  }
}

$('#gm-leave').addEventListener('click', async () => {
  const active = state.active;
  if (!active || active.kind !== 'group') return;
  try {
    await api(`/api/groups/${active.id}/leave`, { body: {} });
    state.groups = state.groups.filter((g) => g.id !== active.id);
    state.active = null;
    closeDialogs();
    $('#chat').hidden = true;
    $('#chat-empty').hidden = false;
    $('#app').classList.remove('chat-open');
    setView('chats');
    toast('Вы вышли из группы');
  } catch (err) {
    toast(err.message);
  }
});

$('#btn-new-group').addEventListener('click', openGroupDialog);
$('#user-new-group').addEventListener('click', openGroupDialog);

/* ------------------------------------------------------------ сообщения */
function svgIcon(symbol, cls = 'ico') {
  const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
  svg.setAttribute('class', cls);
  svg.innerHTML = '<use href="#' + symbol + '"></use>';
  return svg;
}

function reactionChips(msg) {
  const wrap = el('div', { class: 'reactions' });
  for (const reaction of msg.reactions || []) {
    const mine = state.user && (reaction.users || []).includes(state.user.id);
    const chip = el('button', {
      class: 'reaction-chip' + (mine ? ' is-mine' : ''),
      type: 'button',
      title: mine ? 'Убрать реакцию' : 'Поставить реакцию',
      onclick: (event) => {
        event.stopPropagation();
        toggleReaction(msg.id, reaction.emoji);
      },
    }, el('span', { class: 'emoji', text: reaction.emoji }), String(reaction.count));
    wrap.append(chip);
  }
  return wrap;
}

function messageNode(msg) {
  const own = state.user && msg.user.id === state.user.id;
  const bubble = el('div', { class: 'bubble' });
  if (!own && (state.active.kind === 'channel' || state.active.kind === 'group')) {
    bubble.append(el('div', { class: 'msg-author' }, nameWithBadge(msg.user.name, msg.user)));
  }
  if (msg.sticker) {
    bubble.classList.add('is-sticker');
    if (/^data:image\//.test(msg.sticker)) {
      bubble.append(el('img', { class: 'msg-sticker-img', src: msg.sticker, alt: 'Стикер' }));
    } else {
      bubble.append(el('div', { class: 'msg-sticker', text: msg.sticker }));
    }
  }
  if (msg.attachment) {
    bubble.append(attachmentNode(msg));
  }
  if (msg.gift) {
    bubble.classList.add('is-gift');
    const giftCard = el('div', { class: 'msg-gift' });
    const cover = el('div', { class: 'msg-gift-cover' });
    if (msg.gift.image) {
      cover.append(el('img', { src: msg.gift.image, alt: msg.gift.title }));
    } else {
      cover.textContent = msg.gift.emoji || '🎁';
      cover.style.fontSize = '56px';
    }
    giftCard.append(cover);
    giftCard.append(el('b', { class: 'msg-gift-title', text: msg.gift.title }));
    if (msg.gift.sub) giftCard.append(el('small', { class: 'msg-gift-sub', text: msg.gift.sub }));
    giftCard.append(el('div', { class: 'msg-gift-from', text: 'Подарок от ' + (msg.gift.from_name || msg.user?.name || 'друг') }));
    const viewBtn = el('button', { class: 'msg-gift-view', type: 'button', onclick: (ev) => { ev.stopPropagation(); toast('Подарок открыт: ' + msg.gift.title); } }, 'View');
    viewBtn.append(svgIcon('i-play'));
    giftCard.append(viewBtn);
    bubble.append(giftCard);
  }
  if (msg.text) {
    const formatted = document.createElement('div');
    formatted.className = 'msg-text';
    const safeText = document.createElement('span'); safeText.textContent = msg.text;
    formatted.textContent = safeText.textContent;
    formatted.innerHTML = formatted.textContent.replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/>/g,'&gt;').replace(/\*\*(.+?)\*\*/g, '<strong>$1</strong>').replace(/_(.+?)_/g, '<em>$1</em>').replace(/~~(.+?)~~/g, '<s>$1</s>').replace(/`([^`]+)`/g, '<code>$1</code>');
    bubble.append(formatted);
  }
  if (msg.forwarded_from) bubble.prepend(el('div', { class: 'muted', text: 'Переслано от ' + msg.forwarded_from.name }));
  if (msg.pinned) bubble.prepend(el('div', { class: 'muted', text: '📌 Закреплено' }));
  if (msg.reply) {
    const quote = el('button', { class: 'msg-quote', type: 'button', title: 'Перейти к сообщению' });
    quote.append(el('span', { class: 'msg-quote-author', text: msg.reply.user_name || 'Сообщение' }));
    const snippet = msg.reply.text || (msg.reply.sticker ? 'Стикер' : (msg.reply.has_attachment ? 'Вложение' : 'Сообщение'));
    quote.append(el('span', { class: 'msg-quote-text', text: snippet }));
    quote.addEventListener('click', (event) => {
      event.stopPropagation();
      const target = document.querySelector('.msg-row[data-msg-id="' + msg.reply.id + '"]');
      if (target) {
        target.classList.add('is-flash');
        target.scrollIntoView({ block: 'center', behavior: 'smooth' });
        setTimeout(() => target.classList.remove('is-flash'), 1200);
      } else {
        toast('Сообщение находится выше в истории');
      }
    });
    bubble.append(quote);
  }
  bubble.append(
    el('div', { class: 'msg-time', text: fmtTime(msg.created_at) + (msg.edited_at ? ' · изм.' : '') + (own && msg.delivery_status ? ' · ' + ({sent:'✓',delivered:'✓✓',read:'✓✓'}[msg.delivery_status] || '') : '') }),
  );

  bubble.addEventListener('dblclick', () => toggleReaction(msg.id, '❤️'));

  /* Долгое нажатие (телефон) или правая кнопка (ПК) открывают меню действий. */
  let pressTimer = null;
  let pressOrigin = null;
  const LONG_PRESS_MS = 460;
  bubble.addEventListener('pointerdown', (event) => {
    if (event.pointerType === 'mouse' && event.button !== 0) return;
    pressOrigin = { x: event.clientX, y: event.clientY };
    clearTimeout(pressTimer);
    pressTimer = setTimeout(() => {
      pressTimer = null;
      pressOrigin = null;
      if (navigator.vibrate) { try { navigator.vibrate(12); } catch (e) { /* ignore */ } }
      openMessageMenu(msg);
    }, LONG_PRESS_MS);
  });
  const cancelPress = () => { clearTimeout(pressTimer); pressTimer = null; pressOrigin = null; };
  bubble.addEventListener('pointermove', (event) => {
    if (!pressOrigin) return;
    if (Math.abs(event.clientX - pressOrigin.x) > 9 || Math.abs(event.clientY - pressOrigin.y) > 9) cancelPress();
  });
  ['pointerup', 'pointerleave', 'pointercancel'].forEach((name) => bubble.addEventListener(name, cancelPress));
  bubble.addEventListener('contextmenu', (event) => {
    event.preventDefault();
    cancelPress();
    openMessageMenu(msg);
  });
  const stack = el('div', { class: 'msg-stack' }, bubble);

  const row = el('div', {
    class: 'msg-row' + (own ? ' own' : ''),
    'data-msg-id': String(msg.id),
  });
  if (!own) {
    const avatar = el('div', { class: 'avatar msg-avatar' });
    paintAvatar(avatar, msg.user.name, msg.user.id, false, msg.user.avatar || '', msg.user.avatar_icon || '', msg.user.avatar_frame || '', msg.user.vip_frame_gif || '');
    enableAvatarProfile(avatar, msg.user);
    row.append(avatar);
  }
  row.append(stack);
  return row;
}

/* ------------------------------------------------- меню действий сообщения */
let messageMenu = null;

function closeMessageMenu() {
  if (!messageMenu) return;
  messageMenu.remove();
  messageMenu = null;
  document.removeEventListener('keydown', messageMenuKey, true);
}

function messageMenuKey(event) {
  if (event.key === 'Escape') closeMessageMenu();
}

async function copyMessageText(msg) {
  const text = msg.text || '';
  if (!text) { toast('Нечего копировать'); return; }
  try {
    if (navigator.clipboard && navigator.clipboard.writeText) {
      await navigator.clipboard.writeText(text);
    } else {
      const area = document.createElement('textarea');
      area.value = text;
      area.style.position = 'fixed';
      area.style.opacity = '0';
      document.body.append(area);
      area.select();
      document.execCommand('copy');
      area.remove();
    }
    toast('Скопировано');
  } catch (e) {
    toast('Не удалось скопировать');
  }
}

async function forwardMessage(msg) {
  const dest = Number(prompt('ID личного чата для пересылки'));
  if (!dest) return;
  try {
    await api(`/api/messages/${msg.id}/forward`, { body: { thread_id: dest } });
    toast('Переслано');
  } catch (e) {
    toast(e.message);
  }
}

async function toggleMessagePin(msg) {
  try {
    const res = await api(`/api/messages/${msg.id}/pin`, { body: { pinned: !msg.pinned } });
    Object.assign(msg, res.message);
    renderMessages();
  } catch (e) {
    toast(e.message);
  }
}

async function editMessageText(msg) {
  const text = prompt('Изменить сообщение', msg.text);
  if (text == null) return;
  try {
    const res = await api(`/api/messages/${msg.id}/edit`, { body: { text } });
    Object.assign(msg, res.message);
    renderMessages();
  } catch (e) {
    toast(e.message);
  }
}

function startReply(msg) {
  state.replyTo = msg;
  renderReplyBar();
  const input = $('#msg-input');
  if (input) input.focus();
}

function renderReplyBar() {
  const bar = $('#reply-bar');
  if (!bar) return;
  const msg = state.replyTo;
  bar.innerHTML = '';
  if (!msg) { bar.hidden = true; return; }
  bar.hidden = false;
  const author = msg.user ? msg.user.name : 'Сообщение';
  const snippet = msg.text || (msg.sticker ? 'Стикер' : (msg.attachment ? 'Вложение' : 'Сообщение'));
  bar.append(el('div', { class: 'reply-bar-body' },
    el('div', { class: 'reply-bar-author', text: 'Ответ · ' + author }),
    el('div', { class: 'reply-bar-text', text: String(snippet).slice(0, 140) }),
  ));
  const close = el('button', {
    class: 'icon-btn reply-bar-close', type: 'button',
    title: 'Отменить ответ', 'aria-label': 'Отменить ответ',
    onclick: () => { state.replyTo = null; renderReplyBar(); },
  }, svgIcon('i-close'));
  bar.append(close);
}

function openMessageMenu(msg) {
  closeMessageMenu();
  const own = state.user && msg.user.id === state.user.id;
  const wrap = el('div', { class: 'msg-menu-backdrop' });
  const sheet = el('div', { class: 'msg-menu', role: 'dialog', 'aria-label': 'Действия с сообщением' });
  sheet.append(el('div', { class: 'msg-menu-handle', 'aria-hidden': 'true' }));

  const quick = el('div', { class: 'msg-menu-reactions' });
  ['❤️', '👍', '😂', '🔥', '😮', '😢'].forEach((emoji) => {
    quick.append(el('button', {
      class: 'msg-menu-emoji', type: 'button', text: emoji, title: 'Реакция ' + emoji,
      onclick: () => { closeMessageMenu(); toggleReaction(msg.id, emoji); },
    }));
  });
  sheet.append(quick);

  const list = el('div', { class: 'msg-menu-list' });
  const item = (icon, label, action, danger) => {
    const btn = el('button', { class: 'msg-menu-item' + (danger ? ' is-danger' : ''), type: 'button' });
    btn.append(el('span', { class: 'msg-menu-ico', text: icon }));
    btn.append(el('span', { class: 'msg-menu-label', text: label }));
    btn.addEventListener('click', () => { closeMessageMenu(); action(); });
    list.append(btn);
  };

  if (state.active) item('↩️', 'Ответить', () => startReply(msg));
  if (msg.text) item('📋', 'Копировать', () => copyMessageText(msg));
  item('↗️', 'Переслать', () => forwardMessage(msg));
  item(msg.pinned ? '📌' : '📍', msg.pinned ? 'Открепить' : 'Закрепить', () => toggleMessagePin(msg));
  if (own && msg.text) item('✏️', 'Изменить', () => editMessageText(msg));
  if (own || (state.user && state.user.is_owner)) item('🗑️', 'Удалить', () => deleteMessage(msg.id), true);
  sheet.append(list);

  sheet.append(el('button', {
    class: 'msg-menu-cancel', type: 'button', text: 'Отмена',
    onclick: closeMessageMenu,
  }));

  wrap.append(sheet);
  wrap.addEventListener('pointerdown', (event) => { if (event.target === wrap) closeMessageMenu(); });
  document.body.append(wrap);
  messageMenu = wrap;
  document.addEventListener('keydown', messageMenuKey, true);
}

function voiceDurationFromName(name) {
  const m = /(\d+):(\d{2})/.exec(name || '');
  return m ? Number(m[1]) * 60 + Number(m[2]) : 0;
}

function createVoicePlayer(src, name) {
  const wrap = el('div', { class: 'msg-voice' });
  const audio = el('audio', { src, preload: 'metadata' });
  audio.style.display = 'none';

  const play = el('button', { class: 'voice-play', type: 'button', title: 'Прослушать', 'aria-label': 'Прослушать' }, svgIcon('i-play'));
  const bars = el('div', { class: 'voice-bars', role: 'slider', 'aria-label': 'Позиция воспроизведения', tabindex: '0' });
  let seed = 7;
  for (const ch of String(name || src).slice(-24)) seed = (seed * 33 + ch.charCodeAt(0)) % 10007;
  const BAR_COUNT = 36;
  const barNodes = [];
  for (let i = 0; i < BAR_COUNT; i++) {
    const v = 0.22 + 0.78 * Math.abs(Math.sin((seed % 97 + 13) * (i + 1) * 0.47));
    const bar = el('i', { style: '--h:' + v.toFixed(3) });
    barNodes.push(bar);
    bars.append(bar);
  }
  let total = voiceDurationFromName(name);
  const time = el('span', { class: 'voice-dur', text: total ? fmtVoiceTime(total) : '0:00' });
  const rate = el('button', { class: 'voice-rate', type: 'button', title: 'Скорость', text: '1×' });
  const meta = el('div', { class: 'voice-meta' }, time, rate);
  wrap.append(el('div', { class: 'voice-player' }, play, bars), meta, audio);

  const rates = [1, 1.5, 2];
  let rateIndex = 0;
  const paint = () => {
    if (!total) total = Number.isFinite(audio.duration) ? audio.duration : 0;
    const pos = total ? Math.min(1, audio.currentTime / total) : 0;
    barNodes.forEach((bar, i) => bar.classList.toggle('is-on', (i + 0.5) / BAR_COUNT <= pos));
    if (total) time.textContent = fmtVoiceTime(total);
  };
  play.addEventListener('click', () => {
    if (audio.paused) audio.play().catch(() => {}); else audio.pause();
  });
  audio.addEventListener('loadedmetadata', () => {
    if (!total && Number.isFinite(audio.duration)) total = audio.duration;
    paint();
  });
  audio.addEventListener('timeupdate', paint);
  audio.addEventListener('play', () => { play.replaceChildren(svgIcon('i-pause')); });
  audio.addEventListener('pause', () => { play.replaceChildren(svgIcon('i-play')); });
  audio.addEventListener('ended', () => { play.replaceChildren(svgIcon('i-play')); paint(); });
  rate.addEventListener('click', () => {
    rateIndex = (rateIndex + 1) % rates.length;
    audio.playbackRate = rates[rateIndex];
    rate.textContent = (rates[rateIndex] === 1.5 ? '1.5' : rates[rateIndex]) + '×';
  });
  const seek = (event) => {
    if (!total) return;
    const rect = bars.getBoundingClientRect();
    const frac = Math.max(0, Math.min(1, (event.clientX - rect.left) / rect.width));
    audio.currentTime = frac * total;
    paint();
  };
  bars.addEventListener('click', seek);
  bars.addEventListener('keydown', (event) => {
    if (event.key !== 'ArrowRight' && event.key !== 'ArrowLeft') return;
    event.preventDefault();
    audio.currentTime = Math.max(0, Math.min(total, audio.currentTime + (event.key === 'ArrowRight' ? 5 : -5)));
    paint();
  });
  paint();
  return wrap;
}

function attachmentNode(msg) {
  const att = msg.attachment || '';
  const name = msg.att_name || 'файл';
  if (!att) return document.createDocumentFragment();
  if (att.startsWith('data:image/')) {
    const img = el('img', { class: 'msg-image', src: att, alt: name, loading: 'lazy' });
    img.addEventListener('click', () => window.open(att, '_blank'));
    return img;
  }
  if (att.startsWith('data:audio/')) {
    return createVoicePlayer(att, name);
  }
  if (att.startsWith('data:video/')) {
    const wrap = el('div', { class: 'msg-video-wrap' });
    const video = el('video', {
      class: 'msg-video',
      src: att,
      controls: '',
      playsinline: '',
      preload: 'metadata',
    });
    video.setAttribute('webkit-playsinline', '');
    wrap.append(video);
    if (name && name !== 'файл') wrap.append(el('div', { class: 'msg-video-name', text: name }));
    return wrap;
  }
  const link = el('a', { class: 'msg-file', href: att, download: name });
  link.append(
    svgIcon('i-file'),
    el('span', { class: 'msg-file-name', text: name }),
    el('span', { class: 'msg-file-size', text: humanSize(att.length / 1.37) }),
  );
  return link;
}

function humanSize(bytes) {
  if (!bytes || bytes < 1) return '';
  if (bytes < 1024) return Math.round(bytes) + ' Б';
  if (bytes < 1024 * 1024) return (bytes / 1024).toFixed(1) + ' КБ';
  return (bytes / 1024 / 1024).toFixed(1) + ' МБ';
}

function updateMessageReactions(mid, reactions) {
  const msg = state.messages.find((m) => m.id === mid);
  if (msg) msg.reactions = reactions;
  const row = document.querySelector(`.msg-row[data-msg-id="${mid}"]`);
  if (!row) return;
  const tools = row.querySelector('.msg-tools');
  const old = tools && tools.querySelector('.reactions');
  if (old) old.replaceWith(reactionChips(msg || { id: mid, reactions }));
}

async function toggleReaction(mid, emoji) {
  closeReactionPicker();
  try {
    const { reactions } = await api(`/api/messages/${mid}/react`, { body: { emoji } });
    updateMessageReactions(mid, reactions);
  } catch (err) {
    toast(err.message);
  }
}

async function deleteMessage(mid) {
  if (!window.confirm('Удалить это сообщение?')) return;
  try {
    await api('/api/messages/' + Number(mid), { method: 'DELETE' });
    state.messages = state.messages.filter((message) => Number(message.id) !== Number(mid));
    state.seen.delete(Number(mid));
    renderMessages();
    refreshSidebar();
    toast('Сообщение удалено');
  } catch (err) {
    toast(err.message || 'Не удалось удалить сообщение');
  }
}

/* --- выбор эмодзи --- */
let pickerAnchor = null;
function openReactionPicker(anchor, onPick) {
  const picker = $('#emoji-picker');
  picker.innerHTML = '';
  for (const emoji of REACTION_EMOJIS) {
    picker.append(el('button', {
      type: 'button',
      text: emoji,
      title: 'Реакция ' + emoji,
      onclick: () => {
        closeReactionPicker();
        onPick(emoji);
      },
    }));
  }
  picker.hidden = false;
  pickerAnchor = anchor;
  const rect = anchor.getBoundingClientRect();
  const box = picker.getBoundingClientRect();
  let left = Math.max(12, Math.min(rect.left, window.innerWidth - box.width - 12));
  let top = rect.bottom + 8;
  if (top + box.height > window.innerHeight - 12) top = rect.top - box.height - 8;
  picker.style.left = left + 'px';
  picker.style.top = Math.max(12, top) + 'px';
}

function closeReactionPicker() {
  const picker = $('#emoji-picker');
  if (picker) picker.hidden = true;
  pickerAnchor = null;
}

document.addEventListener('pointerdown', (event) => {
  const picker = $('#emoji-picker');
  if (!picker || picker.hidden) return;
  if (picker.contains(event.target)) return;
  if (pickerAnchor && pickerAnchor.contains(event.target)) return;
  closeReactionPicker();
}, true);

window.addEventListener('resize', closeReactionPicker);

function renderMessages() {
  const box = $('#messages');
  box.innerHTML = '';
  state.lastDay = '';

  if (!state.messages.length) {
    box.append(el('div', { class: 'empty-list', text: state.active && state.active.kind === 'channel'
      ? 'В канале пока нет сообщений.'
      : state.active && state.active.kind === 'group'
        ? 'В группе пока нет сообщений. Напишите первым.'
        : 'Сообщений пока нет. Напишите первым.' }));
    return;
  }

  for (const msg of state.messages) {
    const key = dayKey(msg.created_at);
    if (key !== state.lastDay) {
      state.lastDay = key;
      box.append(el('div', { class: 'day-divider', text: fmtDay(msg.created_at) }));
    }
    box.append(messageNode(msg));
  }
  scrollBottom();
}

function appendMessage(msg) {
  if (state.seen.has(msg.id)) return;
  state.seen.add(msg.id);
  const box = $('#messages');
  const empty = box.querySelector('.empty-list');
  if (empty) empty.remove();

  const key = dayKey(msg.created_at);
  if (key !== state.lastDay) {
    state.lastDay = key;
    box.append(el('div', { class: 'day-divider', text: fmtDay(msg.created_at) }));
  }
  box.append(messageNode(msg));
  state.messages.push(msg);
  scrollBottom();
  markReadIfNeeded();
  applyLastMessage(msg.kind, msg.scope_id, msg);
  renderList();
}

function applyLastMessage(kind, scopeId, msg) {
  const list = listForKind(kind);
  const idx = list.findIndex((x) => x.id === scopeId);
  if (idx < 0) return;
  const item = list[idx];
  item.last = { id: msg.id, text: msg.text || msg.sticker || (msg.att_name ? '📎 ' + msg.att_name : ''), created_at: msg.created_at, user_id: msg.user.id, user_name: msg.user.name };
  list.splice(idx, 1);
  list.unshift(item);
  if (isActive(kind, scopeId)) {
    item.unread = 0;
    if (state.active) state.active.data.last = item.last;
  } else {
    item.unread = (item.unread || 0) + 1;
  }
}

let readTimer = null;
function markReadIfNeeded() {
  if (!state.active || !state.messages.length) return;
  const active = state.active;
  const lastId = state.messages[state.messages.length - 1].id;
  const list = listForKind(active.kind);
  const item = list.find((x) => x.id === active.id);
  if (item) item.unread = 0;
  renderList();

  clearTimeout(readTimer);
  readTimer = setTimeout(() => {
    api('/api/read', { body: { kind: active.kind, scope_id: active.id, last_read_id: lastId } }).catch(() => {});
  }, 350);
}

/* ------------------------------------------------------------ события */
/* На PythonAnywhere SSE занимает единственный веб-воркер и блокирует
   остальные запросы, поэтому сервер сообщает sse:false — клиент
   переключается на лёгкий опрос. */
function startRealtime() {
  stopPolling();
  if (state.sseEnabled) {
    connectSSE();
  } else {
    startPolling();
  }
}

function startPolling() {
  if (state.pollTimer) return;
  state.pollTimer = setInterval(pollTick, 5000);
}

function stopPolling() {
  if (state.pollTimer) {
    clearInterval(state.pollTimer);
    state.pollTimer = null;
  }
}

async function pollTick() {
  if (document.hidden || !state.user) return;
  await refreshSidebar();
  await refreshActiveMessages();
  await refreshOpenGifts();
  refreshPresence();
}

async function refreshOpenGifts() {
  const dlg = document.getElementById('dlg-gifts');
  if (!dlg || dlg.hidden) return;
  try {
    giftState = await api('/api/gifts');
    renderGifts();
    if (giftState.is_owner && giftTab === 'auto') {
      autoState = await api('/api/payments/auto');
      renderAutoState();
    }
  } catch (e) { /* следующая попытка */ }
}

async function refreshActiveMessages() {
  const active = state.active;
  if (!active) return;
  let url = '';
  if (active.kind === 'channel') url = `/api/channels/${active.id}/messages`;
  else if (active.kind === 'dm') url = `/api/dm/${active.id}/messages`;
  else if (active.kind === 'group') url = `/api/groups/${active.id}/messages`;
  if (!url) return;
  try {
    const res = await api(url);
    if (!isActive(active.kind, active.id)) return;
    const msgs = res.messages || [];
    const sig = msgs.map((m) => m.id + ':' + (m.reactions || []).map((r) => r.count).join(','))
      .join('|');
    if (sig !== state.msgSig) {
      state.msgSig = sig;
      state.messages = msgs;
      if (res.role !== undefined) state.role = res.role;
      msgs.forEach((m) => state.seen.add(m.id));
      renderMessages();
      markReadIfNeeded();
    }
    if (active.kind === 'dm' && res.streak !== undefined) {
      const n = Number(res.streak) || 0;
      if (n !== Number(state.active.data.streak) || Number(res.streak_badge) !== Number(state.active.data.streak_badge)) {
        applyStreak(active.id, n, res.streak_badge);
      }
    }
  } catch (e) { /* следующий опрос */ }
}

function connectSSE() {
  if (state.sse) state.sse.close();
  const es = new EventSource('/api/events');
  es.onopen = () => { state.sseErrors = 0; };
  es.onmessage = (event) => {
    let data;
    try { data = JSON.parse(event.data); } catch (e) { return; }
    if (data.type === 'message') onIncoming(data.message);
    if (data.type === 'post') {
      if (!state.posts.some((p) => p.id === data.post.id)) {
        state.pendingPostAnimations.add(Number(data.post.id));
        state.posts.unshift(data.post);
        renderList();
      }
    }
    if (data.type === 'message_update' && isActive(data.message.kind, data.message.scope_id)) {
      const at = state.messages.findIndex((m) => Number(m.id) === Number(data.message.id));
      if (at >= 0) { state.messages[at] = data.message; renderMessages(); }
    }
    if (data.type === 'message_status' && isActive(data.kind, data.scope_id)) {
      state.messages.forEach((m) => { if (m.user.id === state.user.id && (m.id <= (data.last_read_id || 0) || (data.message_ids || []).includes(m.id))) m.delivery_status = data.status; });
      renderMessages();
    }
    if (data.type === 'reaction') {
      if (isActive(data.kind, data.scope_id)) {
        updateMessageReactions(data.message_id, data.reactions || []);
      }
    }
    if (data.type === 'message_delete') {
      if (isActive(data.kind, data.scope_id)) {
        state.messages = state.messages.filter((message) => Number(message.id) !== Number(data.message_id));
        state.seen.delete(Number(data.message_id));
        if (state.active.data) state.active.data.last = data.last || null;
        renderMessages();
      }
      const scopeList = listForKind(data.kind);
      const scopeItem = scopeList.find((item) => Number(item.id) === Number(data.scope_id));
      if (scopeItem) scopeItem.last = data.last || null;
      refreshSidebar();
    }
    if (data.type === 'group') {
      applyGroupUpdate(data.group);
    }
  };
  es.onerror = () => {
    if (!state.sseEnabled) return;
    state.sseErrors += 1;
    // Если SSE не поднимается (прокси/сеть) — переходим на опрос.
    if (state.sseErrors >= 3) {
      state.sseEnabled = false;
      try { es.close(); } catch (e) { /* ignore */ }
      state.sse = null;
      startPolling();
    }
  };
  state.sse = es;
}

function onIncoming(msg) {
  if (isActive(msg.kind, msg.scope_id)) {
    appendMessage(msg);
    return;
  }
  const known = listForKind(msg.kind).some((x) => x.id === msg.scope_id);
  if (known) {
    applyLastMessage(msg.kind, msg.scope_id, msg);
    renderList();
  } else {
    refreshSidebar();
  }
  if (msg.kind === 'dm' && msg.user.id !== (state.user && state.user.id)) {
    toast(msg.user.name + ': ' + preview(msg.text));
    notifyUser(msg.user.name, preview(msg.text) || 'Новое сообщение', { tag: 'arpi-dm-' + msg.scope_id });
  }
}

function notifyIncomingDm(dm) {
  if (!dm || !dm.peer || !dm.last) return;
  if (dm.last.user_id === (state.user && state.user.id)) return;
  notifyUser(dm.peer.name, preview(dm.last.text) || 'Новое сообщение', { tag: 'arpi-dm-' + dm.id });
}

async function refreshSidebar() {
  try {
    const before = {};
    state.dms.forEach((d) => { before[d.id] = d.unread || 0; });
    // If-None-Match: если ничего не изменилось, сервер отвечает 304 без тела.
    const res = await fetch('/api/bootstrap', {
      credentials: 'same-origin',
      headers: state.bootstrapEtag ? { 'If-None-Match': state.bootstrapEtag } : {},
    });
    if (res.status === 304) return;
    if (!res.ok) return;
    const etag = res.headers.get('ETag');
    if (etag) state.bootstrapEtag = etag;
    const data = await res.json();
    state.channels = data.channels;
    state.dms = data.dms;
    state.groups = data.groups || [];
    state.discover = data.discover;
    // Обновляем данные активного чата, но НЕ закрываем его из-за временной
    // рассинхронизации списка (иначе чат "пропадает" на телефоне).
    if (state.active) {
      if (state.active.kind === 'group') {
        const fresh = state.groups.find((g) => g.id === state.active.id);
        if (fresh) { state.active.data = fresh; renderChatHeader(); }
      } else if (state.active.kind === 'dm') {
        const fresh = state.dms.find((d) => d.id === state.active.id);
        if (fresh) { state.active.data = fresh; renderChatHeader(); }
      } else if (state.active.kind === 'channel') {
        const fresh = state.channels.find((c) => c.id === state.active.id);
        if (fresh) { state.active.data = fresh; renderChatHeader(); }
      }
    }
    renderList();
    if (!document.hidden) {
      for (const dm of state.dms) {
        if ((dm.unread || 0) > (before[dm.id] || 0) && !isActive('dm', dm.id)) {
          notifyIncomingDm(dm);
          break;
        }
      }
    }
  } catch (e) { /* игнорируем */ }
}

function closeActiveChat() {
  state.active = null;
  state.messages = [];
  state.msgSig = '';
  state.seen.clear();
  state.lastDay = '';
  state.replyTo = null;
  closeDialogs();
  closeMessageMenu();
  renderReplyBar();
  $('#chat').hidden = true;
  $('#chat-empty').hidden = false;
  $('#app').classList.remove('chat-open');
}

function groupRoleFor(group) {
  if (!group || !state.user) return 'member';
  return group.owner_id === state.user.id ? 'owner' : 'member';
}

function applyGroupUpdate(group) {
  if (!group || !group.id || !state.user) return;
  const members = group.member_list || [];
  const mine = members.some((m) => m.id === state.user.id);
  const idx = state.groups.findIndex((g) => g.id === group.id);

  if (!mine) {
    if (idx >= 0) state.groups.splice(idx, 1);
    if (state.active && state.active.kind === 'group' && state.active.id === group.id) {
      closeActiveChat();
      toast('Вы больше не участник группы «' + group.name + '»');
    }
    renderList();
    return;
  }

  group.role = groupRoleFor(group);
  if (idx >= 0) state.groups[idx] = { ...state.groups[idx], ...group };
  else state.groups.unshift(group);

  if (state.active && state.active.kind === 'group' && state.active.id === group.id) {
    state.active.data = { ...state.active.data, ...group };
    renderChatHeader();
  }
  renderList();
}

/* ------------------------------------------------------------ отправка */
function autosize(textarea) {
  textarea.style.height = 'auto';
  textarea.style.height = Math.min(132, Math.max(36, textarea.scrollHeight)) + 'px';
}

$('#msg-input').addEventListener('input', (event) => {
  autosize(event.target);
  $('#btn-send').disabled = !event.target.value.trim() && !pendingAttachment;
});

$('#msg-input').addEventListener('keydown', (event) => {
  if (event.key === 'Enter' && !event.shiftKey) {
    event.preventDefault();
    sendMessage();
  }
});

// При фокусе и при появлении клавиатуры на телефоне прокручиваем чат
// к последнему сообщению — иначе новые строки оказываются за нижним краем.
$('#msg-input').addEventListener('focus', () => scrollBottom());
let lastViewportHeight = window.visualViewport ? window.visualViewport.height : 0;
if (window.visualViewport) {
  window.visualViewport.addEventListener('resize', () => {
    const height = window.visualViewport.height;
    // Реагируем только на открытие клавиатуры, а не на каждое движение
    // адресной строки — иначе чат «прыгает» при скролле.
    if (document.activeElement === $('#msg-input') && height < lastViewportHeight - 60) {
      scrollBottom();
    }
    lastViewportHeight = height;
  });
}

$('#btn-send').addEventListener('click', sendMessage);

async function sendMessage(extra) {
  const sticker = (extra && extra.sticker) || '';
  const gift = (extra && extra.gift) || '';
  const input = $('#msg-input');
  const text = input.value.trim();
  const active = state.active;
  if ((!text && !pendingAttachment && !sticker && !gift) || !active) return;

  const path = active.kind === 'channel'
    ? `/api/channels/${active.id}/messages`
    : active.kind === 'group'
      ? `/api/groups/${active.id}/messages`
      : `/api/dm/${active.id}/messages`;

  input.value = '';
  autosize(input);
  $('#btn-send').disabled = true;
  const attachment = pendingAttachment;
  clearAttachment();

  try {
    const body = { text };
    if (sticker) body.sticker = sticker;
    if (gift) body.gift = gift;
    if (state.replyTo) body.reply_to = state.replyTo.id;
    if (attachment) {
      body.attachment = attachment.data;
      body.att_name = attachment.name;
    }
    const res = await api(path, { body });
    appendMessage(res.message);
    if (state.replyTo) { state.replyTo = null; renderReplyBar(); }
    if (active.kind === 'dm' && res.streak !== undefined) {
      applyStreak(active.id, res.streak, res.streak_badge);
    }
  } catch (err) {
    toast(err.message);
    input.value = text;
    autosize(input);
    if (attachment) setAttachment(attachment.data, attachment.name);
    $('#btn-send').disabled = false;
  }
  input.focus();
}

/* --- вложения (файлы) --- */
let pendingAttachment = null;

const MAX_ATTACH_BYTES = 7 * 1024 * 1024;

function setAttachment(data, name) {
  pendingAttachment = { data, name };
  const chip = $('#attach-chip');
  if (!chip) return;
  chip.hidden = false;
  $('#attach-chip-name').textContent = '📎 ' + name;
  $('#btn-send').disabled = false;
}

function clearAttachment() {
  pendingAttachment = null;
  const chip = $('#attach-chip');
  if (chip) chip.hidden = true;
  const input = $('#msg-input');
  $('#btn-send').disabled = !input.value.trim();
}

function readFileAsDataUrl(file) {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onerror = () => reject(new Error('Не удалось прочитать файл'));
    reader.onload = () => resolve(reader.result);
    reader.readAsDataURL(file);
  });
}

$('#btn-attach').addEventListener('click', () => {
  if (!state.active) return;
  $('#attach-file').accept = '';
  $('#attach-file').click();
});

const COMPOSER_EMOJIS = [
  '😀', '😁', '😂', '🤣', '😊', '😍', '😘', '😎', '🤔', '😅',
  '👍', '👎', '👏', '🙏', '💪', '🔥', '❤️', '💜', '🎉', '✨',
  '😢', '😭', '😡', '🤯', '😴', '🤗', '🤝', '✅', '❌', '⚡',
];

function openComposerEmoji(anchor) {
  const picker = $('#emoji-picker');
  if (!picker) return;
  picker.innerHTML = '';
  for (const emoji of COMPOSER_EMOJIS) {
    picker.append(el('button', {
      type: 'button',
      text: emoji,
      title: 'Вставить ' + emoji,
      onclick: () => {
        closeReactionPicker();
        const input = $('#msg-input');
        if (input) {
          const start = input.selectionStart || 0;
          const end = input.selectionEnd || 0;
          input.value = input.value.slice(0, start) + emoji + input.value.slice(end);
          input.selectionStart = input.selectionEnd = start + emoji.length;
          input.focus();
          input.dispatchEvent(new Event('input', { bubbles: true }));
        }
      },
    }));
  }
  picker.hidden = false;
  pickerAnchor = anchor;
  const rect = anchor.getBoundingClientRect();
  const box = picker.getBoundingClientRect();
  let left = Math.max(12, Math.min(rect.left, window.innerWidth - box.width - 12));
  let top = rect.top - box.height - 8;
  if (top < 12) top = rect.bottom + 8;
  picker.style.left = left + 'px';
  picker.style.top = Math.max(12, top) + 'px';
}

const btnEmoji = document.getElementById('btn-emoji');
if (btnEmoji) btnEmoji.addEventListener('click', () => openComposerEmoji(btnEmoji));

const btnCamera = document.getElementById('btn-camera');
if (btnCamera) {
  btnCamera.addEventListener('click', () => {
    if (!state.active) return;
    const file = $('#attach-file');
    file.accept = 'image/*';
    file.click();
  });
}

$('#attach-file').addEventListener('change', async (event) => {
  const file = event.target.files && event.target.files[0];
  event.target.value = '';
  if (!file) return;
  if (file.size > MAX_ATTACH_BYTES) {
    toast('Файл слишком большой (максимум 7 МБ)');
    return;
  }
  try {
    const data = await readFileAsDataUrl(file);
    setAttachment(data, file.name || 'файл');
    toast('Файл прикреплён — нажмите «Отправить»');
  } catch (err) {
    toast(err.message);
  }
});

/* --- стикеры --- */
const STICKER_PACKS = [
  {
    id: 'smile', title: 'Смайлы', icon: '😀',
    items: ['😀','😃','😄','😁','😆','😂','🤣','😊','😇','🙂','😉','😌','😍','🥰','😘','😋','😜','🤪','🤨','🧐','🤓','😎','🥳','🤩','😏','😒','😞','😔','😟','😕','🙁','😣','😖','😫','😩','🥺','😢','😭','😤','😠','😡','🤬','🤯','😳','🥵','🥶','😱','😨','😰','😥','😓','🤗','🤔','🤭','🤫','🤥','😶','😐','😑','😬','🙄','😯','😦','😧','😮','😲','🥱','😴','🤤','😪','😵','🤐','🥴','🤢','🤮','🤧','😷','🤒','🤕','🤑','🤠','😈','👿','👹','👺','🤡','💩','👻','💀','☠️','👽','👾','🤖','🎃','😺','😸','😹','😻','😼','😽','🙀','😿','😾'],
  },
  {
    id: 'animals', title: 'Животные', icon: '🐶',
    items: ['🐶','🐱','🐭','🐹','🐰','🦊','🐻','🐼','🐨','🐯','🦁','🐮','🐷','🐸','🐵','🙈','🙉','🙊','🐔','🐧','🐦','🐤','🦆','🦅','🦉','🦇','🐺','🐗','🐴','🦄','🐝','🐛','🦋','🐌','🐞','🐜','🕷️','🦂','🐢','🐍','🦎','🐙','🦑','🦐','🦀','🐡','🐠','🐟','🐬','🐳','🐋','🦈','🐊','🐅','🐆','🦓','🦍','🐘','🦏','🐪','🐫','🦒','🐃','🐄','🐎','🐖','🐏','🐑','🐐','🦌','🐕','🐩','🐈','🐓','🦃','🕊️','🐇','🦝','🦞','🦔','🐿️','🦦','🦥','🐁','🐀','🐾'],
  },
  {
    id: 'love', title: 'Любовь', icon: '❤️',
    items: ['❤️','🧡','💛','💚','💙','💜','🖤','🤍','🤎','💔','❣️','💕','💞','💓','💗','💖','💘','💝','💟','♥️','💌','🌹','🌷','🌺','🌸','💐','💋','😘','😍','🥰','😻','🫶','🤗','💍','👩‍❤️‍👨','💑','💏','🎁','🌙','⭐'],
  },
  {
    id: 'food', title: 'Еда', icon: '🍕',
    items: ['🍕','🍔','🍟','🌭','🥪','🌮','🌯','🥙','🍳','🥘','🍲','🥗','🍿','🧈','🧂','🥫','🍝','🍜','🍣','🍤','🍚','🍛','🍦','🍧','🍨','🍩','🍪','🎂','🍰','🧁','🥧','🍫','🍬','🍭','🍮','🍯','🥛','☕','🍵','🧃','🥤','🍺','🍻','🍷','🥂','🍸','🍹','🧉','🍎','🍐','🍊','🍋','🍌','🍉','🍇','🍓','🫐','🍈','🍒','🍑','🥭','🍍','🥥','🥝','🍅','🥑','🥦','🥕','🌽','🌶️','🥒','🥬','🧄','🧅','🍄','🥜','🌰','🍞','🥐','🥖','🥨','🧀','🥚'],
  },
  {
    id: 'gesture', title: 'Жесты', icon: '👍',
    items: ['👍','👎','👏','🙌','🤝','🙏','💪','🤙','✌️','🤞','🤟','🤘','🤌','👌','🫰','🫶','👋','🤚','🖐️','✋','🖖','👊','✊','🤛','🤜','🫡','🫠','💅','🎉','🎊','🔥','⭐','🌟','✨','💥','💫','⚡','☀️','🌈','🎵','🎶','🏆','🥇','🎯','🚀','💡','📌','✅','❌','❗','❓','💯','🆗','👑','💎','🎈','🎀','🪄','🧸','🎮','⚽','🏀','🎸','🎧','📷','🍀'],
  },
];

const MY_STICKERS_PACK = { id: 'my', title: 'Мои', icon: '⭐' };
let stickerPack = 'my';

function renderStickerTabs() {
  const tabs = $('#sticker-tabs');
  if (!tabs) return;
  tabs.innerHTML = '';
  for (const pack of [MY_STICKERS_PACK, ...STICKER_PACKS]) {
    tabs.append(el('button', {
      type: 'button',
      class: 'sticker-tab' + (pack.id === stickerPack ? ' is-active' : ''),
      title: pack.title,
      onclick: () => {
        stickerPack = pack.id;
        renderStickerTabs();
        renderStickerGrid();
      },
    }, el('span', { class: 'sticker-tab-icon', text: pack.icon }), el('span', { class: 'sticker-tab-name', text: pack.title })));
  }
}

async function loadMyStickers(force) {
  if (state.stickersLoaded && !force) return;
  try {
    const res = await api('/api/stickers');
    state.myStickers = res.stickers || [];
    state.stickersLoaded = true;
    if (stickerPack === 'my' && $('#sticker-panel') && !$('#sticker-panel').hidden) renderStickerGrid();
  } catch (e) { /* покажем встроенные */ }
}

function stickerFromFile(file) {
  return new Promise((resolve, reject) => {
    const url = URL.createObjectURL(file);
    const img = new Image();
    img.onload = () => {
      try {
        const size = 180;
        const canvas = document.createElement('canvas');
        canvas.width = size;
        canvas.height = size;
        const ctx = canvas.getContext('2d');
        const scale = Math.min(size / img.width, size / img.height);
        const w = Math.max(1, Math.round(img.width * scale));
        const h = Math.max(1, Math.round(img.height * scale));
        ctx.drawImage(img, Math.round((size - w) / 2), Math.round((size - h) / 2), w, h);
        let data = '';
        try { data = canvas.toDataURL('image/webp', 0.9); } catch (e) { /* нет webp */ }
        if (!data || data.indexOf('data:image/webp') !== 0) data = canvas.toDataURL('image/png');
        URL.revokeObjectURL(url);
        resolve(data);
      } catch (err) {
        URL.revokeObjectURL(url);
        reject(err);
      }
    };
    img.onerror = () => {
      URL.revokeObjectURL(url);
      reject(new Error('Не удалось открыть картинку'));
    };
    img.src = url;
  });
}

function stickerAddTile() {
  const input = el('input', {
    type: 'file', accept: 'image/png,image/jpeg,image/webp,image/gif', hidden: true,
  });
  const tile = el('label', {
    class: 'sticker-item sticker-add', title: 'Добавить свой стикер',
  }, el('span', { text: '+' }), input);
  input.addEventListener('change', async () => {
    const file = input.files && input.files[0];
    if (!file) return;
    try {
      const data = await stickerFromFile(file);
      const res = await api('/api/stickers', { body: { data } });
      state.myStickers.unshift(res.sticker);
      state.stickersLoaded = true;
      stickerPack = 'my';
      renderStickerTabs();
      renderStickerGrid();
      toast('Стикер добавлен — нажмите на него, чтобы отправить');
    } catch (err) {
      toast(err.message || 'Не удалось добавить стикер');
    }
    input.value = '';
  });
  return tile;
}

async function removeMySticker(id) {
  if (!window.confirm('Удалить этот стикер?')) return;
  try {
    await api('/api/stickers/' + id, { method: 'DELETE' });
    state.myStickers = state.myStickers.filter((s) => s.id !== id);
    renderStickerGrid();
    toast('Стикер удалён');
  } catch (err) {
    toast(err.message);
  }
}

function renderStickerGrid() {
  const grid = $('#sticker-grid');
  if (!grid) return;
  grid.innerHTML = '';
  if (stickerPack === 'my') {
    for (const st of state.myStickers) {
      const tile = el('div', {
        class: 'sticker-item is-custom', title: 'Отправить стикер', role: 'button', tabindex: '0',
        onclick: () => {
          closeStickers();
          sendMessage({ sticker: st.data });
        },
      },
      el('img', { src: st.data, alt: 'Стикер' }),
      el('button', {
        class: 'sticker-del', type: 'button', text: '×', title: 'Удалить стикер',
        onclick: (event) => { event.stopPropagation(); removeMySticker(st.id); },
      }));
      grid.append(tile);
    }
    grid.append(stickerAddTile());
    return;
  }
  const pack = STICKER_PACKS.find((p) => p.id === stickerPack) || STICKER_PACKS[0];
  for (const sticker of pack.items) {
    const btn = el('button', {
      type: 'button',
      class: 'sticker-item',
      title: 'Отправить стикер',
      onclick: () => {
        closeStickers();
        sendMessage({ sticker });
      },
    }, el('span', { text: sticker }));
    grid.append(btn);
  }
}


function closeChat() {
  closeActiveChat();
}

function openStickers() {
  if (!state.active) return;
  loadMyStickers(false);
  renderStickerTabs();
  renderStickerGrid();
  $('#sticker-panel').hidden = false;
  $('#btn-sticker').classList.add('is-open');
  setTimeout(() => {
    const grid = $('#sticker-grid');
    if (grid) grid.scrollTop = 0;
  }, 0);
}

function closeStickers() {
  const panel = $('#sticker-panel');
  if (panel) panel.hidden = true;
  const btn = $('#btn-sticker');
  if (btn) btn.classList.remove('is-open');
}

$('#btn-sticker').addEventListener('click', (event) => {
  event.stopPropagation();
  if ($('#sticker-panel').hidden) openStickers();
  else closeStickers();
});

document.addEventListener('pointerdown', (event) => {
  const panel = $('#sticker-panel');
  if (!panel || panel.hidden) return;
  if (panel.contains(event.target) || $('#btn-sticker').contains(event.target)) return;
  closeStickers();
}, true);

/* --- голосовые сообщения (вид как на видео) --- */
let mediaRecorder = null;
let voiceChunks = [];
let voiceStart = 0;
let voiceTimer = null;
let voiceAnalyser = null;
let voiceAudioCtx = null;
let voiceRaf = 0;
let voicePausedTotal = 0;
let voicePausedAt = 0;
let sendVoiceAfterStop = false;
let cancelledVoice = false;

function fmtVoiceTime(sec) {
  if (!Number.isFinite(sec) || sec < 0) sec = 0;
  const m = Math.floor(sec / 60);
  const s = Math.floor(sec % 60);
  return m + ':' + String(s).padStart(2, '0');
}

function voiceElapsed() {
  if (!voiceStart) return 0;
  const paused = voicePausedTotal + (voicePausedAt ? Date.now() - voicePausedAt : 0);
  return Math.max(0, (Date.now() - voiceStart - paused) / 1000);
}

function stopVoiceViz() {
  if (voiceRaf) cancelAnimationFrame(voiceRaf);
  voiceRaf = 0;
  if (voiceAudioCtx) {
    try { voiceAudioCtx.close(); } catch (e) { /* ignore */ }
    voiceAudioCtx = null;
  }
  voiceAnalyser = null;
  const canvas = document.getElementById('voice-viz');
  if (canvas) {
    const ctx = canvas.getContext('2d');
    ctx.clearRect(0, 0, canvas.width, canvas.height);
  }
}

function startVoiceViz(stream) {
  const canvas = document.getElementById('voice-viz');
  if (!canvas) return;
  const AudioCtx = window.AudioContext || window.webkitAudioContext;
  if (!AudioCtx) return;
  try {
    voiceAudioCtx = new AudioCtx();
    const source = voiceAudioCtx.createMediaStreamSource(stream);
    voiceAnalyser = voiceAudioCtx.createAnalyser();
    voiceAnalyser.fftSize = 64;
    voiceAnalyser.smoothingTimeConstant = 0.7;
    source.connect(voiceAnalyser);
  } catch (e) {
    voiceAnalyser = null;
    return;
  }
  const ctx = canvas.getContext('2d');
  const data = new Uint8Array(voiceAnalyser.frequencyBinCount);
  const bars = 24;
  const draw = () => {
    if (!voiceAnalyser) return;
    voiceAnalyser.getByteFrequencyData(data);
    ctx.clearRect(0, 0, canvas.width, canvas.height);
    const step = canvas.width / bars;
    for (let i = 0; i < bars; i++) {
      const v = data[Math.min(data.length - 1, Math.floor(i * data.length / bars))] / 255;
      const h = 4 + v * (canvas.height - 8);
      const x = i * step + 1;
      const y = (canvas.height - h) / 2;
      ctx.fillStyle = 'rgba(255,255,255,' + (0.45 + v * 0.55).toFixed(2) + ')';
      ctx.beginPath();
      ctx.roundRect(x, y, Math.max(2, step - 2.4), h, 2);
      ctx.fill();
    }
    voiceRaf = requestAnimationFrame(draw);
  };
  draw();
}

function updateVoiceUi() {
  const paused = mediaRecorder && mediaRecorder.state === 'paused';
  const label = document.getElementById('voice-label');
  const btn = document.getElementById('voice-pause');
  if (label) label.textContent = paused ? 'пауза…' : 'голосовой ввод…';
  if (btn) {
    btn.title = paused ? 'Продолжить' : 'Пауза';
    btn.setAttribute('aria-label', btn.title);
    const use = btn.querySelector('use');
    if (use) use.setAttribute('href', paused ? '#i-play' : '#i-pause');
  }
  const time = document.getElementById('voice-time');
  if (time) time.textContent = fmtVoiceTime(voiceElapsed());
}

$('#btn-voice').addEventListener('click', async () => {
  if (!state.active) return;
  if (mediaRecorder && mediaRecorder.state === 'recording') {
    sendVoiceAfterStop = false;
    mediaRecorder.stop();
    return;
  }
  if (!navigator.mediaDevices || !window.MediaRecorder) {
    toast('Запись не поддерживается этим браузером');
    return;
  }
  $('#composer').classList.add('mic-requesting');
  try {
    const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
    $('#composer').classList.remove('mic-requesting');
    const webmMimes = ['audio/webm;codecs=opus', 'audio/webm'];
    const fallbackMimes = ['audio/ogg;codecs=opus', 'audio/mp4'];
    const mime = webmMimes.concat(fallbackMimes).find((t) => MediaRecorder.isTypeSupported(t)) || '';
    mediaRecorder = new MediaRecorder(stream, mime ? { mimeType: mime } : undefined);
    voiceChunks = [];
    cancelledVoice = false;
    sendVoiceAfterStop = false;
    voicePausedTotal = 0;
    voicePausedAt = 0;
    mediaRecorder.ondataavailable = (e) => { if (e.data.size) voiceChunks.push(e.data); };
    mediaRecorder.onstop = async () => {
      stream.getTracks().forEach((t) => t.stop());
      clearInterval(voiceTimer);
      voiceTimer = null;
      stopVoiceViz();
      $('#voice-rec').hidden = true;
      $('#btn-voice').classList.remove('recording');
      $('#composer').classList.remove('is-recording', 'mic-requesting');
      if (cancelledVoice) {
        cancelledVoice = false;
        voiceStart = 0;
        return;
      }
      const duration = voiceElapsed();
      voiceStart = 0;
      const recordedType = (mediaRecorder.mimeType || 'audio/webm').split(';')[0].trim().toLowerCase();
      const isWebm = recordedType === 'audio/webm' || !recordedType;
      const ext = isWebm ? 'webm' : recordedType === 'audio/ogg' ? 'ogg' : recordedType === 'audio/mp4' ? 'm4a' : 'webm';
      const blob = new Blob(voiceChunks, { type: isWebm ? 'audio/webm' : recordedType });
      if (blob.size > MAX_ATTACH_BYTES) {
        toast('Голосовое слишком длинное');
        sendVoiceAfterStop = false;
        return;
      }
      const data = await readFileAsDataUrl(blob);
      setAttachment(data, 'Голосовое ' + fmtVoiceTime(duration) + '.' + ext);
      if (sendVoiceAfterStop) {
        sendVoiceAfterStop = false;
        sendMessage();
      } else {
        toast('Голосовое готово — нажмите «Отправить»');
      }
    };
    mediaRecorder.start();
    voiceStart = Date.now();
    $('#voice-rec').hidden = false;
    $('#btn-voice').classList.add('recording');
    $('#composer').classList.add('is-recording');
    startVoiceViz(stream);
    updateVoiceUi();
    voiceTimer = setInterval(updateVoiceUi, 200);
  } catch (e) {
    $('#composer').classList.remove('mic-requesting');
    toast('Нет доступа к микрофону');
  }
});

$('#voice-pause').addEventListener('click', () => {
  if (!mediaRecorder) return;
  if (mediaRecorder.state === 'recording') {
    mediaRecorder.pause();
    voicePausedAt = Date.now();
  } else if (mediaRecorder.state === 'paused') {
    mediaRecorder.resume();
    if (voicePausedAt) voicePausedTotal += Date.now() - voicePausedAt;
    voicePausedAt = 0;
  }
  updateVoiceUi();
});

$('#voice-send').addEventListener('click', () => {
  if (!mediaRecorder) return;
  sendVoiceAfterStop = true;
  if (mediaRecorder.state !== 'inactive') mediaRecorder.stop();
});

$('#voice-cancel').addEventListener('click', () => {
  cancelledVoice = true;
  sendVoiceAfterStop = false;
  if (mediaRecorder && mediaRecorder.state !== 'inactive') mediaRecorder.stop();
});

$('#attach-clear').addEventListener('click', () => clearAttachment());

/* ------------------------------------------------------------ диалоги */
function openDialog(id) {
  $('#scrim').hidden = false;
  $$('.dialog-wrap').forEach((d) => { d.hidden = true; });
  const dialog = $('#' + id);
  dialog.hidden = false;
  dialog.scrollTop = 0;
  const first = dialog.querySelector('input:not([type="file"]):not([type="hidden"])');
  // На телефоне не открываем клавиатуру автоматически: иначе bottom-sheet
  // «прыгает» и поле оказывается обрезанным. Фокус — по тапу пользователя.
  if (first && window.innerWidth > 560) setTimeout(() => first.focus(), 60);
}

function closeDialogs() {
  $('#scrim').hidden = true;
  $$('.dialog-wrap').forEach((d) => { d.hidden = true; });
  // Видео в закрытых диалогах не должно продолжать играть со звуком.
  $$('.dialog-wrap video').forEach((v) => {
    try { v.pause(); } catch (e) { /* ignore */ }
  });
  document.getElementById('wn-film')?.classList.remove('is-playing');
}

$('#scrim').addEventListener('click', closeDialogs);
$$('[data-close]').forEach((btn) => btn.addEventListener('click', closeDialogs));
document.addEventListener('keydown', (event) => {
  if (event.key === 'Escape') { closeDialogs(); closeStickers(); }
  if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === 'k') {
    event.preventDefault();
    const search = document.querySelector('#list-search');
    if (search && !search.closest('[hidden]')) {
      search.focus();
      search.select();
    }
  }
});

function newAction() {
  if (state.view === 'chats') openDialog('dlg-user');
  else if (state.view === 'channels' || state.view === 'discover') openChannelDialog();
  else if (state.view === 'home') {
    const creator = $('#post-creator');
    if (creator.hidden) {
      creator.hidden = false;
      const text = $('#post-text');
      if (text) text.focus();
    } else {
      creator.hidden = true;
    }
  } else openDialog('dlg-user');
}

$('#btn-new').addEventListener('click', newAction);
$('#btn-back').addEventListener('click', () => $('#app').classList.remove('chat-open'));

/* --- создание канала --- */
function openChannelDialog() {
  $('#ch-name').value = '';
  $('#ch-about').value = '';
  $('#ch-public').checked = true;
  openDialog('dlg-channel');
}

$('#ch-create').addEventListener('click', async () => {
  const name = $('#ch-name').value.trim();
  const about = $('#ch-about').value.trim();
  if (name.length < 2) return toast('Название канала: от 2 символов');
  const button = $('#ch-create');
  button.disabled = true;
  try {
    const { channel } = await api('/api/channels', {
      body: { name, about, is_public: $('#ch-public').checked },
    });
    state.channels.unshift(channel);
    closeDialogs();
    setView('channels');
    openChannel(channel);
    toast('Канал «' + channel.name + '» создан');
  } catch (err) {
    toast(err.message);
  } finally {
    button.disabled = false;
  }
});

/* --- поиск людей --- */
let userSearchTimer = null;
$('#user-search').addEventListener('input', (event) => {
  clearTimeout(userSearchTimer);
  const q = event.target.value;
  userSearchTimer = setTimeout(() => loadUsers(q), 220);
});

async function loadUsers(query) {
  const box = $('#user-list');
  box.innerHTML = '';
  try {
    const { users } = await api('/api/users?q=' + encodeURIComponent(query || ''));
    if (!query) {
      state.users = users || [];
      if (state.view === 'home') renderFeedStories();
    }
    if (!users.length) {
      box.append(el('div', { class: 'empty-list', text: 'Никого не нашли' }));
      return;
    }
    for (const user of users) {
      const avatar = el('div', { class: 'avatar avatar-sm has-presence' });
      paintAvatar(avatar, user.name, user.id, false, user.avatar || '', user.avatar_icon || '', user.avatar_frame || '', user.vip_frame_gif || '');
      const row = el('button', { class: 'user-row', type: 'button' },
        avatar,
        el('div', { class: 'user-row-body' },
          el('div', { class: 'user-row-name' }, nameWithBadge(user.name, user)),
          el('small', { text: user.email })),
      );
      row.addEventListener('click', () => startDm(user.id));
      box.append(row);
    }
  } catch (err) {
    box.append(el('div', { class: 'empty-list', text: err.message }));
  }
}

/* --- главная лента постов --- */
async function loadPosts() {
  try {
    const { posts } = await api('/api/posts');
    state.posts = posts || [];
    loadPinnedPosts();
    renderList();
  } catch (e) { /* игнорируем */ }
}

async function createPost(text, image) {
  const { post } = await api('/api/posts', { method: 'POST', body: { text, image } });
  if (!state.posts.some((p) => p.id === post.id)) {
    state.pendingPostAnimations.add(Number(post.id));
    state.posts.unshift(post);
  }
  renderList();
  toast('Пост опубликован');
}

const PINNED_POSTS_KEY = 'arpi.pinned.posts.v1';
function pinnedPostsKey() {
  return PINNED_POSTS_KEY + '.' + (state.user ? state.user.id : 'anon');
}
function loadPinnedPosts() {
  try {
    const ids = JSON.parse(localStorage.getItem(pinnedPostsKey()) || '[]');
    state.pinnedPostIds = new Set(Array.isArray(ids) ? ids.map(Number).filter(Number.isFinite) : []);
  } catch (err) { state.pinnedPostIds = new Set(); }
}

function togglePinnedPost(postId) {
  const id = Number(postId);
  if (!id) return;
  if (state.pinnedPostIds.has(id)) state.pinnedPostIds.delete(id);
  else state.pinnedPostIds.add(id);
  try { localStorage.setItem(pinnedPostsKey(), JSON.stringify(Array.from(state.pinnedPostIds))); }
  catch (err) { toast('Не удалось сохранить закрепление'); }
  state.listSig = '';
  renderList(true);
  toast(state.pinnedPostIds.has(id) ? 'Пост закреплён на главной' : 'Пост откреплён');
}

async function deletePost(pid) {
  try {
    await api('/api/posts/' + pid, { method: 'DELETE' });
    state.posts = state.posts.filter((p) => p.id !== pid);
    renderList();
    toast('Пост удалён');
  } catch (err) {
    toast(err.message);
  }
}

/* --- медиатека --- */
async function loadMedia() {
  try {
    const { items } = await api('/api/media');
    state.media = items || [];
    renderList();
  } catch (e) { /* игнорируем */ }
}

function mediaNode(msg) {
  const node = el('div', { class: 'media-card' });
  const who = msg.user ? msg.user.name : '—';
  const where = msg.kind === 'channel' ? 'канал' : 'чат';
  const head = el('div', { class: 'media-head' },
    el('div', { class: 'media-author', text: who }),
    el('div', { class: 'media-meta', text: where + ' · ' + fmtTime(msg.created_at) }),
  );
  const body = el('div', { class: 'media-body' });
  if (msg.text) body.append(el('div', { class: 'media-text', text: msg.text }));
  body.append(attachmentNode(msg));
  node.append(head, body);
  return node;
}

/* --- композер поста на «Главной» --- */
let pendingPostImage = '';

$('#post-image-btn').addEventListener('click', () => $('#post-image-file').click());

$('#post-image-file').addEventListener('change', async (event) => {
  const file = event.target.files && event.target.files[0];
  event.target.value = '';
  if (!file) return;
  try {
    const data = await shrinkImageForPost(file);
    pendingPostImage = data;
    const name = $('#post-image-name');
    name.hidden = false;
    name.textContent = '🖼 фото выбрано';
  } catch (err) {
    toast(err.message);
  }
});

function shrinkImageForPost(file) {
  return new Promise((resolve, reject) => {
    if (!/^image\/(png|jpeg|webp|gif)$/.test(file.type)) {
      reject(new Error('Поддерживаются PNG, JPEG, WebP или GIF'));
      return;
    }
    if (file.size > 12 * 1024 * 1024) {
      reject(new Error('Файл слишком большой (максимум 12 МБ)'));
      return;
    }
    const reader = new FileReader();
    reader.onerror = () => reject(new Error('Не удалось прочитать файл'));
    reader.onload = () => {
      const image = new Image();
      image.onerror = () => reject(new Error('Не удалось открыть изображение'));
      image.onload = () => {
        const max = 1080;
        const scale = Math.min(1, max / Math.max(image.width, image.height));
        const canvas = document.createElement('canvas');
        canvas.width = Math.max(1, Math.round(image.width * scale));
        canvas.height = Math.max(1, Math.round(image.height * scale));
        const ctx = canvas.getContext('2d');
        ctx.imageSmoothingQuality = 'high';
        ctx.drawImage(image, 0, 0, canvas.width, canvas.height);
        resolve(canvas.toDataURL('image/jpeg', 0.86));
      };
      image.src = reader.result;
    };
    reader.readAsDataURL(file);
  });
}

$('#post-send').addEventListener('click', async () => {
  const text = $('#post-text').value.trim();
  const image = pendingPostImage;
  if (!text && !image) return toast('Введите текст или выберите фото');
  const button = $('#post-send');
  button.disabled = true;
  try {
    await createPost(text, image);
    $('#post-text').value = '';
    pendingPostImage = '';
    $('#post-image-name').hidden = true;
    $('#post-creator').hidden = true;
  } catch (err) {
    toast(err.message);
  } finally {
    button.disabled = false;
  }
});

/* --- профиль --- */
let settingsAvatar = '';
let settingsIcon = '';
let settingsFrame = '';
let settingsFrameGif = '';

const FRAME_PREVIEWS = AVATAR_FRAMES;

function userIsPremium(user) {
  return !!(user && (user.premium || user.is_owner));
}

function renderFramePicker() {
  const grid = document.getElementById('frame-grid');
  if (!grid) return;
  grid.replaceChildren();
  const premium = userIsPremium(state.user);
  for (const opt of FRAME_PREVIEWS) {
    const locked = !!opt.vip && !premium;
    const btn = el('button', {
      class: 'frame-choice' + (settingsFrame === opt.id ? ' is-active' : '') + (locked ? ' is-locked' : '') + (opt.vip ? ' is-vip' : ''),
      type: 'button',
      title: locked ? opt.label + ' — Доступно с Premium (Available with Premium)' : opt.label,
      'aria-label': opt.label + (locked ? ' — Доступно с Premium (Available with Premium)' : ''),
      onclick: () => {
        if (locked) {
          toast('«' + opt.label + '» — Доступно с Premium (Available with Premium)');
          openVipDialog();
          return;
        }
        settingsFrame = opt.id;
        settingsFrameGif = '';
        renderFramePicker();
        previewSettingsAvatar();
      },
    });
    const dot = el('span', { class: 'frame-dot' + (opt.id ? ' frame-' + opt.id : '') });
    dot.append(el('span', { class: 'frame-dot-shape', text: 'АБ' }));
    btn.append(dot, el('small', { text: opt.label }));
    if (opt.gif) {
      const gifSrc = opt.gif.includes('?') ? opt.gif : (opt.gif + '?v=33');
      btn.append(el('img', { class: 'frame-choice-gif', src: gifSrc, alt: '', loading: 'lazy' }));
    }
    if (locked) btn.append(el('span', { class: 'vip-lock', text: '🔒' }));
    if (opt.vip) btn.append(el('span', { class: 'frame-vip-tag', text: locked ? 'Premium · 🔒' : 'VIP' }));
    grid.append(btn);
  }
}

function renderFontControls() {
  document.querySelectorAll('.font-chip').forEach((chip) => {
    chip.classList.toggle('is-on', (prefs.font || 'system') === chip.dataset.font);
  });
  const range = document.getElementById('font-size');
  const label = document.getElementById('font-size-val');
  if (range) range.value = String(prefs.fontScale || 100);
  if (label) label.textContent = (prefs.fontScale || 100) + '%';
}

function wireFontControls() {
  document.querySelectorAll('.font-chip').forEach((chip) => {
    chip.addEventListener('click', () => {
      prefs.font = chip.dataset.font || 'system';
      savePrefs();
      applyPrefs();
      renderFontControls();
    });
  });
  const range = document.getElementById('font-size');
  if (range) {
    range.addEventListener('input', () => {
      prefs.fontScale = parseInt(range.value, 10) || 100;
      savePrefs();
      applyPrefs();
      renderFontControls();
    });
  }
}
wireFontControls();

function previewSettingsAvatar() {
  if (!state.user) return;
  paintAvatar($('#set-avatar'), $('#set-name').value || state.user.name,
    state.user.id, false, settingsAvatar, settingsIcon, settingsFrame, settingsFrameGif);
}

function renderIconPicker() {
  const grid = document.getElementById('icon-grid');
  if (!grid) return;
  grid.replaceChildren();
  const options = [{ id: '', label: 'Буквы' }].concat(
    Object.keys(AVATAR_ICONS).map((id) => ({ id, label: AVATAR_ICONS[id].label })),
  );
  for (const opt of options) {
    const btn = el('button', {
      class: 'icon-choice' + (settingsIcon === opt.id ? ' is-active' : ''),
      type: 'button',
      title: opt.label,
      'aria-label': opt.label,
      onclick: () => {
        settingsIcon = opt.id;
        renderIconPicker();
        previewSettingsAvatar();
      },
    });
    if (opt.id) {
      const node = avatarIconNode(opt.id);
      node.classList.add('icon-choice-svg');
      btn.append(node);
    } else {
      btn.append(el('span', { class: 'icon-choice-text', text: 'АБ' }));
    }
    grid.append(btn);
  }
}

function openSettings() {
  const user = state.user;
  if (!user) return;
  settingsAvatar = user.avatar || '';
  settingsIcon = user.avatar_icon || '';
  settingsFrame = user.avatar_frame || '';
  settingsFrameGif = user.vip_frame_gif || '';
  renderIconPicker();
  renderFramePicker();
  renderFontControls();
  $('#set-name').value = user.name || '';
  $('#set-username').value = user.username || '';
  $('#set-phone').value = user.phone || '';
  $('#set-bio').value = user.bio || '';
  const moodField = document.getElementById('set-mood');
  if (moodField) moodField.value = user.mood || '';
  previewSettingsAvatar();
  openDialog('dlg-settings');
}

const THEME_LABELS = { auto: 'Как в системе', light: 'Светлая тема', dark: 'Тёмная тема' };

function cycleTheme() {
  const order = ['auto', 'light', 'dark'];
  prefs.theme = order[(order.indexOf(prefs.theme) + 1) % order.length];
  savePrefs();
  applyPrefs();
  updateProfileTheme();
  toast('Оформление: ' + THEME_LABELS[prefs.theme]);
}

function updateProfileTheme() {
  const sub = document.getElementById('pf-theme-sub');
  if (!sub) return;
  const mode = THEME_LABELS[prefs.theme] || THEME_LABELS.auto;
  const palette = (prefs.palette && prefs.palette !== 'auto')
    ? paletteLabel(prefs.palette).toLowerCase()
    : 'авто';
  sub.textContent = mode + ' · ' + palette;
}

function openProfileScreen() {
  const user = state.user;
  if (!user) return;
  const adminRow = document.getElementById('pf-admin-row');
  if (adminRow) adminRow.hidden = !user.is_owner;
  paintAvatar($('#pf-avatar'), user.name, user.id, false, user.avatar || '', user.avatar_icon || '', user.avatar_frame || '', user.vip_frame_gif || '');
  const nameNode = document.getElementById('pf-name');
  nameNode.replaceChildren(nameWithBadge(user.name, user));
  const sub = [];
  if (user.phone) sub.push(user.phone);
  if (user.username) sub.push('@' + user.username);
  if (!sub.length) sub.push(user.email);
  document.getElementById('pf-sub').textContent = sub.join(' · ');
  const phone = document.getElementById('pf-phone');
  const uname = document.getElementById('pf-username');
  const bio = document.getElementById('pf-bio');
  if (phone) phone.textContent = user.phone || 'не указан';
  if (uname) uname.textContent = user.username ? '@' + user.username : 'не выбран';
  if (bio) {
    bio.innerHTML = user.bio || 'Пока без описания';
    bio.classList.toggle('is-creator', (user.username || '').toLowerCase() === 'arpi');
    bio.title = (user.username || '').toLowerCase() === 'arpi' ? 'Создатель мессенджера' : '';
  }
  // ARPI 30: статус присутствия и настроение рядом с именем.
  const subNode = document.getElementById('pf-sub');
  if (subNode) {
    let presenceNode = document.getElementById('pf-presence');
    if (!presenceNode) {
      presenceNode = el('div', { id: 'pf-presence', class: 'pf-presence' });
      subNode.insertAdjacentElement('afterend', presenceNode);
    }
    const moodNode = el('span', { class: 'mood-chip', text: user.mood || '' });
    presenceNode.replaceChildren(
      el('i', { class: 'presence-dot' + (user.online ? '' : ' off') }),
      el('span', { text: presenceText(user) }),
      moodNode,
    );
    moodNode.hidden = !user.mood;
  }
  updateProfileTheme();
  document.getElementById('pf-avatar-file').value = '';
  const screen = document.getElementById('profile-screen');
  screen.hidden = false;
  requestAnimationFrame(() => screen.classList.add('is-open'));
  loadProfileGifts();
  loadMemes();
}

async function loadProfileGifts() {
  const section = document.getElementById('pf-gifts-section');
  const grid = document.getElementById('pf-gifts');
  if (!section || !grid) return;
  try {
    const res = await api('/api/gifts');
    const received = res.received || [];
    if (!received.length) {
      section.hidden = true;
      return;
    }
    section.hidden = false;
    grid.replaceChildren();
    for (const item of received) {
      const card = el('div', { class: 'profile-gift-card' });
      const cover = el('div', { class: 'gift-cover' });
      if (item.image) {
        cover.append(el('img', { src: item.image, alt: item.title }));
      } else {
        cover.textContent = item.emoji || '🎁';
        cover.style.fontSize = '30px';
      }
      card.append(
        cover,
        el('div', { class: 'gift-name', text: item.title }),
        el('div', { class: 'gift-price', text: 'от ' + (item.from_name || 'кто-то') })
      );
      grid.append(card);
    }
  } catch (err) {
    section.hidden = true;
  }
}

function closeProfileScreen() {
  const screen = document.getElementById('profile-screen');
  if (!screen) return;
  screen.classList.remove('is-open');
  setTimeout(() => { screen.hidden = true; }, 180);
}

function infoDialog(title, sub, nodes) {
  const body = document.getElementById('info-body');
  body.replaceChildren();
  for (const node of nodes) body.append(node);
  document.getElementById('info-title').textContent = title;
  const subNode = document.getElementById('info-sub');
  subNode.textContent = sub || '';
  subNode.hidden = !sub;
  openDialog('dlg-info');
}

function infoText(text) {
  return el('p', { class: 'info-text', text });
}

async function openCallsHistory() {
  const box = el('div', { class: 'info-list' });
  box.append(el('div', { class: 'empty-list', text: 'Загружаем…' }));
  infoDialog('Недавние звонки', 'Последние 40 звонков', [box]);
  let calls = [];
  try {
    const res = await api('/api/calls/history');
    calls = res.calls || [];
  } catch (err) {
    box.replaceChildren(infoText(err.message));
    return;
  }
  box.replaceChildren();
  if (!calls.length) {
    box.append(infoText('Звонков пока не было. Откройте личный чат и нажмите кнопку со трубкой.'));
    return;
  }
  const fmt = new Intl.DateTimeFormat('ru-RU', {
    day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit',
  });
  for (const call of calls) {
    const peer = call.peer || { name: 'Собеседник', id: 0 };
    const row = el('button', { class: 'call-row', type: 'button' });
    const av = el('div', { class: 'avatar avatar-sm' });
    paintAvatar(av, peer.name, peer.id, false, peer.avatar || '', peer.avatar_icon || '', peer.avatar_frame || '', peer.vip_frame_gif || '');
    const stateText = call.state === 'ended' ? 'завершён'
      : call.state === 'declined' ? 'отклонён'
        : call.state === 'active' ? 'был на связи' : 'пропущен';
    const mark = call.outgoing ? '↗' : '↙';
    const body = el('div', { class: 'call-row-body' },
      el('b', { text: peer.name }),
      el('small', { text: mark + ' ' + (call.video ? 'видео · ' : '') + stateText + ' · ' + fmt.format(new Date(call.created_at)) }),
    );
    row.append(av, body);
    if (peer.id) {
      row.append(el('span', { class: 'call-row-icon' }, svgIcon(call.video ? 'i-video' : 'i-phone')));
      row.addEventListener('click', () => {
        closeDialogs();
        startCallWithUser(peer, !!call.video);
      });
    }
    box.append(row);
  }
}

async function openDevices() {
  const box = el('div', { class: 'info-list' });
  box.append(el('div', { class: 'empty-list', text: 'Загружаем…' }));
  infoDialog('Устройства', 'Где открыт ваш аккаунт', [box]);
  let sessions = [];
  try {
    const res = await api('/api/sessions');
    sessions = res.sessions || [];
  } catch (err) {
    box.replaceChildren(infoText(err.message));
    return;
  }
  box.replaceChildren();
  const now = Date.now();
  const ago = (ms) => {
    const m = Math.max(1, Math.round((now - ms) / 60000));
    if (m < 60) return m + ' ' + plural(m, 'минуту', 'минуты', 'минут') + ' назад';
    const h = Math.round(m / 60);
    if (h < 24) return h + ' ' + plural(h, 'час', 'часа', 'часов') + ' назад';
    const d = Math.round(h / 24);
    return d + ' ' + plural(d, 'день', 'дня', 'дней') + ' назад';
  };
  for (const s of sessions) {
    const ua = s.ua || 'Неизвестное устройство';
    const label = /Android/i.test(ua) ? 'Android'
      : /iPhone|iPad|iOS/i.test(ua) ? 'iPhone или iPad'
        : /Windows/i.test(ua) ? 'Windows'
          : /Mac OS|Macintosh/i.test(ua) ? 'macOS'
            : /Linux/i.test(ua) ? 'Linux' : 'Браузер';
    const row = el('div', { class: 'device-row' + (s.current ? ' is-current' : '') });
    row.append(
      el('span', { class: 'device-ico' }, svgIcon('i-devices')),
      el('div', { class: 'device-body' },
        el('b', { text: label + (s.current ? ' · это устройство' : '') }),
        el('small', { text: ago(s.created_at) + (s.ip ? ' · ' + s.ip : '') })),
    );
    box.append(row);
  }
  if (!sessions.length) box.append(infoText('Активных сессий нет.'));
}

let walletState = { balance: 0, card: '', ops: [] };

function money(n) {
  return Number(n || 0).toLocaleString('ru-RU') + ' ₽';
}

function walletDate(ms) {
  try {
    return new Intl.DateTimeFormat('ru-RU', {
      day: '2-digit', month: '2-digit', year: '2-digit', hour: '2-digit', minute: '2-digit',
    }).format(new Date(ms));
  } catch (e) {
    return '';
  }
}

function renderWallet() {
  const sum = document.getElementById('wallet-sum');
  if (sum) sum.textContent = money(walletState.balance);
  const mask = document.getElementById('wallet-card-mask');
  if (mask) mask.textContent = walletState.card ? 'Карта МИР ' + walletState.card : 'Карта не привязана';
  const hist = document.getElementById('wallet-history');
  if (!hist) return;
  hist.replaceChildren();
  if (!walletState.ops.length) {
    hist.append(el('p', { class: 'wallet-empty', text: 'Пополнений пока не было.' }));
    return;
  }
  hist.append(el('b', { class: 'wallet-hist-title', text: 'История операций' }));
  for (const op of walletState.ops) {
    const row = el('div', { class: 'wallet-op' });
    row.append(
      el('span', { class: 'wallet-op-ico' }, svgIcon('i-card')),
      el('span', { class: 'wallet-op-body' },
        el('b', { text: op.title || 'Операция' }),
        el('small', { text: walletDate(op.created_at) + (op.card ? ' · ' + op.card : '') })),
      el('b', { class: 'wallet-op-sum', text: (op.amount > 0 ? '+' : '') + money(op.amount) }),
    );
    hist.append(row);
  }
}

async function openWallet() {
  document.getElementById('wallet-form').hidden = true;
  const withdrawForm = document.getElementById('withdraw-form');
  if (withdrawForm) withdrawForm.hidden = true;
  openDialog('dlg-wallet');
  const hist = document.getElementById('wallet-history');
  if (hist) hist.replaceChildren(el('p', { class: 'wallet-empty', text: 'Загружаем…' }));
  try {
    const res = await api('/api/wallet');
    walletState = res.wallet || { balance: 0, card: '', ops: [] };
    renderWalletAll();
  } catch (err) {
    if (hist) hist.replaceChildren(infoText(err.message));
  }
}

function walletFormReset() {
  ['card-number', 'card-exp', 'card-cvv', 'card-amount', 'card-holder'].forEach((id) => {
    const node = document.getElementById(id);
    if (node) node.value = '';
  });
  document.querySelectorAll('.amount-chip').forEach((b) => b.classList.remove('is-active'));
}

function wireWallet() {
  const openBtn = document.getElementById('wallet-topup-open');
  if (openBtn) {
    openBtn.addEventListener('click', () => {
      const form = document.getElementById('wallet-form');
      form.hidden = false;
      walletFormReset();
      document.getElementById('card-amount').focus();
    });
  }
  document.querySelectorAll('.amount-chip').forEach((chip) => {
    chip.addEventListener('click', () => {
      document.querySelectorAll('.amount-chip').forEach((b) => b.classList.remove('is-active'));
      chip.classList.add('is-active');
      document.getElementById('card-amount').value = chip.dataset.amount;
    });
  });
  const number = document.getElementById('card-number');
  if (number) {
    number.addEventListener('input', () => {
      const digits = number.value.replace(/\D/g, '').slice(0, 19);
      number.value = digits.replace(/(.{4})/g, '$1 ').trim();
      number.classList.remove('is-bad');
    });
  }
  const exp = document.getElementById('card-exp');
  if (exp) {
    exp.addEventListener('input', () => {
      const digits = exp.value.replace(/\D/g, '').slice(0, 4);
      exp.value = digits.length > 2 ? digits.slice(0, 2) + '/' + digits.slice(2) : digits;
    });
  }
  const cvv = document.getElementById('card-cvv');
  if (cvv) {
    cvv.addEventListener('input', () => {
      cvv.value = cvv.value.replace(/\D/g, '').slice(0, 3);
    });
  }
  const amount = document.getElementById('card-amount');
  if (amount) {
    amount.addEventListener('input', () => {
      amount.value = amount.value.replace(/\D/g, '').slice(0, 6);
    });
  }
  const form = document.getElementById('wallet-form');
  if (form) {
    form.addEventListener('submit', async (event) => {
      event.preventDefault();
      const digits = document.getElementById('card-number').value.replace(/\D/g, '');
      const expValue = document.getElementById('card-exp').value.trim();
      const cvvValue = document.getElementById('card-cvv').value.trim();
      const amountValue = parseInt(document.getElementById('card-amount').value, 10) || 0;
      if (!digits) return toast('Введите номер карты МИР');
      if (digits.length < 16) return toast('Номер карты МИР — 16 цифр');
      if (!/^220[0-4]/.test(digits)) return toast('Нужна карта МИР: номер начинается с 2200–2204');
      if (!/^\d{2}\/\d{2}$/.test(expValue)) return toast('Срок действия — в формате ММ/ГГ');
      if (cvvValue.length !== 3) return toast('CVV — три цифры');
      if (amountValue < 10) return toast('Минимальная сумма — 10 ₽');
      const button = document.getElementById('wallet-pay');
      button.disabled = true;
      try {
        const res = await api('/api/wallet/topup', {
          body: {
            amount: amountValue,
            card: digits,
            exp: expValue,
            cvv: cvvValue,
            holder: document.getElementById('card-holder').value.trim(),
          },
        });
        walletState = res.wallet || walletState;
        renderWallet();
        document.getElementById('wallet-form').hidden = true;
        walletFormReset();
        toast('Кошелёк пополнен на ' + money(amountValue));
      } catch (err) {
        toast(err.message);
      } finally {
        button.disabled = false;
      }
    });
  }
}
wireWallet();

/* ---------------------------------------------------------------- вывод средств */

let withdrawMethod = 'card';

function withdrawalStatusText(status) {
  if (status === 'paid') return 'выплачено';
  if (status === 'rejected') return 'отклонено';
  return 'на проверке';
}

function renderWithdrawals() {
  const hist = document.getElementById('withdraw-history');
  if (!hist) return;
  hist.replaceChildren();
  const rows = walletState.withdrawals || [];
  if (!rows.length) return;
  hist.append(el('b', { class: 'wallet-hist-title', text: 'Заявки на вывод' }));
  for (const w of rows) {
    const row = el('div', { class: 'wallet-op' });
    row.append(
      el('span', { class: 'wallet-op-ico' }, svgIcon(w.method === 'sbp' ? 'i-phone' : 'i-card')),
      el('span', { class: 'wallet-op-body' },
        el('b', { text: (w.method === 'sbp' ? 'СБП ' : 'Карта ') + (w.destination || '') }),
        el('small', { text: walletDate(w.created_at) + ' · ' + withdrawalStatusText(w.status) })),
      el('b', { class: 'wallet-op-sum is-out', text: '−' + money(w.amount) }),
    );
    hist.append(row);
  }
}

function renderWithdrawAdmin() {
  const box = document.getElementById('withdraw-admin');
  if (!box) return;
  const rows = walletState.withdrawals_all || [];
  box.replaceChildren();
  box.hidden = !walletState.is_owner || !rows.length;
  if (box.hidden) return;
  box.append(el('b', { class: 'wallet-hist-title', text: 'Заявки пользователей' }));
  for (const w of rows) {
    const row = el('div', { class: 'wallet-op wallet-admin-op' });
    row.append(
      el('span', { class: 'wallet-op-ico' }, svgIcon('i-wallet')),
      el('span', { class: 'wallet-op-body' },
        el('b', { text: (w.user || 'Пользователь') + ' · ' + money(w.amount) }),
        el('small', { text: (w.method === 'sbp' ? 'СБП ' : 'Карта ') + (w.destination || '') +
          ' · ' + withdrawalStatusText(w.status) })),
    );
    if (w.status === 'pending') {
      const actions = el('span', { class: 'wallet-admin-actions' });
      const paid = el('button', { class: 'btn btn-filled btn-mini', type: 'button', text: 'Выплатить' });
      const reject = el('button', { class: 'btn btn-text btn-mini', type: 'button', text: 'Отказ' });
      paid.addEventListener('click', () => setWithdrawalStatus(w.id, 'paid'));
      reject.addEventListener('click', () => setWithdrawalStatus(w.id, 'rejected'));
      actions.append(paid, reject);
      row.append(actions);
    }
    box.append(row);
  }
}

async function setWithdrawalStatus(id, status) {
  try {
    const res = await api('/api/wallet/withdrawals/' + id + '/status', { body: { status } });
    walletState = res.wallet || walletState;
    renderWallet();
    renderWithdrawals();
    renderWithdrawAdmin();
    toast(status === 'paid' ? 'Выплата отмечена' : 'Заявка отклонена, деньги возвращены');
  } catch (err) {
    toast(err.message);
  }
}

function setWithdrawMethod(method) {
  withdrawMethod = method;
  document.querySelectorAll('#withdraw-methods .seg-btn').forEach((b) => {
    b.classList.toggle('is-active', b.dataset.method === method);
  });
  const input = document.getElementById('withdraw-destination');
  const label = document.getElementById('withdraw-dest-label');
  if (label) label.textContent = method === 'sbp' ? 'Телефон для СБП' : 'Номер карты';
  if (input) {
    input.inputMode = 'numeric';
    input.placeholder = ' ';
    input.value = '';
  }
}

function renderWalletAll() {
  renderWallet();
  renderWithdrawals();
  renderWithdrawAdmin();
  renderWalletDrop();
}

function wireWithdraw() {
  const open = document.getElementById('wallet-withdraw-open');
  if (open) {
    open.addEventListener('click', () => {
      const form = document.getElementById('withdraw-form');
      const topup = document.getElementById('wallet-form');
      if (topup) topup.hidden = true;
      form.hidden = false;
      document.getElementById('withdraw-amount').value = '';
      document.getElementById('withdraw-destination').value = '';
      document.querySelectorAll('#withdraw-chips .amount-chip').forEach((b) => b.classList.remove('is-active'));
      setWithdrawMethod(withdrawMethod);
      document.getElementById('withdraw-amount').focus();
    });
  }
  const cancel = document.getElementById('withdraw-cancel');
  if (cancel) {
    cancel.addEventListener('click', () => {
      document.getElementById('withdraw-form').hidden = true;
    });
  }
  document.querySelectorAll('#withdraw-methods .seg-btn').forEach((btn) => {
    btn.addEventListener('click', () => setWithdrawMethod(btn.dataset.method));
  });
  document.querySelectorAll('#withdraw-chips .amount-chip').forEach((chip) => {
    chip.addEventListener('click', () => {
      document.querySelectorAll('#withdraw-chips .amount-chip').forEach((b) => b.classList.remove('is-active'));
      chip.classList.add('is-active');
      document.getElementById('withdraw-amount').value = chip.dataset.amount;
    });
  });
  const amount = document.getElementById('withdraw-amount');
  if (amount) {
    amount.addEventListener('input', () => {
      amount.value = amount.value.replace(/\D/g, '').slice(0, 6);
    });
  }
  const dest = document.getElementById('withdraw-destination');
  if (dest) {
    dest.addEventListener('input', () => {
      if (withdrawMethod === 'card') {
        const digits = dest.value.replace(/\D/g, '').slice(0, 19);
        dest.value = digits.replace(/(.{4})/g, '$1 ').trim();
      } else {
        dest.value = dest.value.replace(/[^\d+\s\-()]/g, '').slice(0, 20);
      }
    });
  }
  const form = document.getElementById('withdraw-form');
  if (form) {
    form.addEventListener('submit', async (event) => {
      event.preventDefault();
      const value = parseInt(document.getElementById('withdraw-amount').value, 10) || 0;
      const target = document.getElementById('withdraw-destination').value.trim();
      const digits = target.replace(/\D/g, '');
      if (value < 100) return toast('Минимальная сумма вывода — 100 ₽');
      if (value > (walletState.balance || 0)) {
        return toast('На балансе только ' + money(walletState.balance || 0));
      }
      if (withdrawMethod === 'card' && (digits.length < 16 || digits.length > 19)) {
        return toast('Номер карты — 16–19 цифр');
      }
      if (withdrawMethod === 'sbp' && digits.length < 10) {
        return toast('Введите номер телефона для СБП');
      }
      const button = document.getElementById('withdraw-submit');
      button.disabled = true;
      try {
        const res = await api('/api/wallet/withdraw', {
          body: { amount: value, method: withdrawMethod, destination: target },
        });
        walletState = res.wallet || walletState;
        renderWalletAll();
        form.hidden = true;
        toast('Заявка на вывод ' + money(value) + ' создана');
      } catch (err) {
        toast(err.message);
      } finally {
        button.disabled = false;
      }
    });
  }
}
wireWithdraw();


/* ---------------------------------------------------------------- приз 21:00 */

let walletDropOffset = 0;

function fmtDropLeft(ms) {
  const total = Math.max(0, Math.floor(Number(ms || 0) / 1000));
  const h = Math.floor(total / 3600);
  const m = Math.floor((total % 3600) / 60);
  const s = total % 60;
  if (h > 0) return h + ' ч ' + String(m).padStart(2, '0') + ' мин';
  return String(m).padStart(2, '0') + ':' + String(s).padStart(2, '0');
}

function renderWalletDrop() {
  const box = document.getElementById('wallet-drop');
  if (!box) return;
  const drop = walletState.drop;
  if (!drop || !drop.enabled) {
    box.hidden = true;
    return;
  }
  walletDropOffset = Number(drop.server_now || Date.now()) - Date.now();
  updateWalletDrop();
}

function updateWalletDrop() {
  const box = document.getElementById('wallet-drop');
  if (!box) return;
  const drop = walletState.drop;
  if (!drop || !drop.enabled) {
    box.hidden = true;
    return;
  }
  box.hidden = false;
  const now = Date.now() + walletDropOffset;
  const claimBtn = document.getElementById('wallet-drop-claim-btn');
  const takeForm = document.getElementById('wallet-drop-take');
  const done = document.getElementById('wallet-drop-done');
  const timerEl = document.getElementById('wallet-drop-timer');
  const textEl = document.getElementById('wallet-drop-text');
  if (claimBtn) claimBtn.hidden = true;
  if (takeForm) takeForm.hidden = true;
  if (done) done.hidden = true;
  if (timerEl) timerEl.textContent = '';
  const limit = money(drop.amount_limit || 1000);
  let text = '';

  if (!drop.is_winner) {
    if (now < Number(drop.starts_at)) {
      text = 'Ежедневный приз до ' + limit + ' разыгрывается в 21:00 по МСК. Участвуют все пользователи — возможно, сегодня повезёт вам!';
      if (timerEl) timerEl.textContent = 'до розыгрыша ' + fmtDropLeft(Number(drop.starts_at) - now);
    } else if (Number(drop.claimed_amount) > 0) {
      text = 'Сегодня приз уже забрали. Новый розыгрыш — завтра в 21:00 по МСК.';
    } else {
      text = 'Сегодня повезло другому пользователю — попробуйте завтра в 21:00 по МСК.';
    }
  } else if (Number(drop.claimed_amount) > 0) {
    text = 'Вы забрали ' + money(drop.claimed_amount) + '. Возвращайтесь завтра в 21:00!';
    if (done) { done.hidden = false; done.textContent = '✅ Приз получен'; }
  } else if (Number(drop.take_deadline) > 0) {
    const left = Number(drop.take_deadline) - now;
    if (left > 0) {
      text = 'Вы нажали «Получить»! Введите сумму до ' + limit + ' и заберите её. Осталось ' + fmtDropLeft(left) + '.';
      if (takeForm) takeForm.hidden = false;
      if (timerEl) timerEl.textContent = '⏳ ' + fmtDropLeft(left);
    } else {
      text = 'Время на получение истекло — приз сгорел. Попробуйте завтра в 21:00.';
    }
  } else if (now < Number(drop.starts_at)) {
    text = 'Вы выиграли приз дня до ' + limit + '! Кнопка «Получить» появится в 21:00 по МСК.';
    if (timerEl) timerEl.textContent = 'до старта ' + fmtDropLeft(Number(drop.starts_at) - now);
  } else if (now <= Number(drop.claim_deadline)) {
    text = 'Вы выиграли до ' + limit + '! Успейте нажать «Получить» — после этого будет 2 минуты, чтобы забрать деньги.';
    if (claimBtn) claimBtn.hidden = false;
    if (timerEl) timerEl.textContent = '⏳ ' + fmtDropLeft(Number(drop.claim_deadline) - now);
  } else {
    text = 'Вы не успели нажать «Получить» в 21:00. Попробуйте завтра.';
  }
  if (textEl) textEl.textContent = text;
}

function wireWalletDrop() {
  const claim = document.getElementById('wallet-drop-claim-btn');
  if (claim) {
    claim.addEventListener('click', async () => {
      claim.disabled = true;
      try {
        const res = await api('/api/wallet/drop/claim', { body: {} });
        walletState = res.wallet || walletState;
        renderWalletAll();
        toast('Успели! У вас 2 минуты, чтобы забрать деньги.');
      } catch (err) {
        toast(err.message);
        updateWalletDrop();
      } finally {
        claim.disabled = false;
      }
    });
  }
  document.querySelectorAll('#wallet-drop-chips .amount-chip').forEach((chip) => {
    chip.addEventListener('click', () => {
      document.querySelectorAll('#wallet-drop-chips .amount-chip').forEach((b) => b.classList.remove('is-active'));
      chip.classList.add('is-active');
      const input = document.getElementById('wallet-drop-amount');
      if (input) input.value = chip.dataset.amount;
    });
  });
  const input = document.getElementById('wallet-drop-amount');
  if (input) input.addEventListener('input', () => {
    input.value = input.value.replace(/\D/g, '').slice(0, 4);
  });
  const form = document.getElementById('wallet-drop-take');
  if (form) {
    form.addEventListener('submit', async (event) => {
      event.preventDefault();
      const amountInput = document.getElementById('wallet-drop-amount');
      const amount = parseInt((amountInput && amountInput.value) || '0', 10) || 0;
      const limit = Number((walletState.drop || {}).amount_limit || 1000);
      if (amount < 1) return toast('Введите сумму');
      if (amount > limit) return toast('Максимум ' + money(limit));
      const btn = document.getElementById('wallet-drop-take-btn');
      if (btn) btn.disabled = true;
      try {
        const res = await api('/api/wallet/drop/take', { body: { amount } });
        walletState = res.wallet || walletState;
        renderWalletAll();
        toast('Вы забрали ' + money(amount) + '!');
      } catch (err) {
        toast(err.message);
        updateWalletDrop();
      } finally {
        if (btn) btn.disabled = false;
      }
    });
  }
  setInterval(() => {
    const dlg = document.getElementById('dlg-wallet');
    if (!dlg || dlg.hidden) return;
    if (!walletState.drop || !walletState.drop.enabled) return;
    updateWalletDrop();
  }, 1000);
}
wireWalletDrop();

// Мягкое напоминание победителю розыгрыша 21:00 — один раз за день и состояние.
async function checkWalletDropHint() {
  try {
    const res = await api('/api/wallet');
    walletState = res.wallet || walletState;
    const drop = walletState.drop;
    if (!drop || !drop.enabled || !drop.is_winner) return;
    const stateName = drop.state;
    if (stateName !== 'open' && stateName !== 'take') return;
    const key = 'arpi-drop-hint:' + (drop.day_key || '') + ':' + stateName;
    try {
      if (sessionStorage.getItem(key)) return;
      sessionStorage.setItem(key, '1');
    } catch (e) { /* приватный режим */ }
    if (stateName === 'take') {
      toast('🎁 У вас 2 минуты, чтобы забрать приз. Откройте кошелёк!');
    } else {
      toast('🎁 Вы выиграли до ' + money(drop.amount_limit || 1000) + '! Откройте кошелёк и нажмите «Получить».');
    }
  } catch (e) { /* тихо */ }
}

/* ---------------------------------------------------------------- админ-панель */

let adminState = null;
let adminSearchText = '';

function adminStatCard(label, value) {
  return el('div', { class: 'admin-stat' },
    el('b', { text: String(value) }),
    el('small', { text: label }));
}

function renderAdminStats() {
  const box = document.getElementById('admin-stats');
  if (!box) return;
  const stats = (adminState && adminState.stats) || {};
  box.replaceChildren(
    adminStatCard('Пользователи', stats.users || 0),
    adminStatCard('Сообщения', stats.messages || 0),
    adminStatCard('Каналы', stats.channels || 0),
    adminStatCard('Группы', stats.groups || 0),
    adminStatCard('Подарки', stats.gifts || 0),
    adminStatCard('Баланс ARPI Pay', money(stats.wallet_total || 0)),
    adminStatCard('Заявки на вывод', stats.pending_withdrawals || 0),
    adminStatCard('Заявки на подарки', stats.pending_orders || 0),
  );
}

function renderAdminWithdrawals() {
  const box = document.getElementById('admin-withdrawals');
  if (!box) return;
  const rows = (adminState && adminState.withdrawals) || [];
  box.replaceChildren();
  if (!rows.length) {
    box.append(el('p', { class: 'admin-empty', text: 'Заявок пока нет.' }));
    return;
  }
  for (const w of rows) {
    const row = el('div', { class: 'admin-user' });
    row.append(
      el('span', { class: 'wallet-op-ico' }, svgIcon('i-wallet')),
      el('span', { class: 'admin-user-body' },
        el('b', { text: (w.user_name || 'Пользователь') + ' · ' + money(w.amount) }),
        el('small', { text: (w.method === 'sbp' ? 'СБП ' : 'Карта ') + (w.destination || '') +
          ' · ' + withdrawalStatusText(w.status) })),
    );
    if (w.status === 'pending') {
      const actions = el('span', { class: 'admin-user-actions' });
      const paid = el('button', { class: 'btn btn-filled btn-mini', type: 'button', text: 'Выплатить' });
      const reject = el('button', { class: 'btn btn-text btn-mini', type: 'button', text: 'Отказ' });
      paid.addEventListener('click', () => adminSetWithdrawStatus(w.id, 'paid'));
      reject.addEventListener('click', () => adminSetWithdrawStatus(w.id, 'rejected'));
      actions.append(paid, reject);
      row.append(actions);
    }
    box.append(row);
  }
}

function renderAdminUsers() {
  const box = document.getElementById('admin-users');
  if (!box) return;
  const all = (adminState && adminState.users) || [];
  const q = adminSearchText;
  const rows = all.filter((u) => {
    if (!q) return true;
    return [u.name, u.email, u.username].some((v) => String(v || '').toLowerCase().includes(q));
  });
  box.replaceChildren();
  if (!rows.length) {
    box.append(el('p', { class: 'admin-empty', text: 'Пользователи не найдены.' }));
    return;
  }
  for (const u of rows) {
    const row = el('div', { class: 'admin-user' });
    const actions = el('span', { class: 'admin-user-actions' });
    const plus = el('button', { class: 'btn btn-text btn-mini', type: 'button', text: '+ ₽' });
    const minus = el('button', { class: 'btn btn-text btn-mini', type: 'button', text: '− ₽' });
    const verify = el('button', {
      class: 'btn btn-text btn-mini', type: 'button',
      text: u.verified ? 'Снять ✓' : 'Подтвердить ✓',
    });
    plus.addEventListener('click', () => adminAdjustBalance(u, 1));
    minus.addEventListener('click', () => adminAdjustBalance(u, -1));
    verify.addEventListener('click', () => adminToggleVerify(u));
    actions.append(plus, minus, verify);
    if (!u.is_owner) {
      const del = el('button', {
        class: 'btn btn-text btn-mini is-danger', type: 'button', text: 'Удалить',
      });
      del.addEventListener('click', () => adminDeleteUser(u));
      actions.append(del);
    }
    row.append(
      el('span', { class: 'admin-user-body' },
        el('b', { text: (u.name || 'Без имени') + (u.is_owner ? ' · владелец' : '') }),
        el('small', { text: [u.email, u.username ? '@' + u.username : '',
          u.verified ? 'почта подтверждена' : 'почта не подтверждена'].filter(Boolean).join(' · ') })),
      el('span', { class: 'admin-user-balance', text: money(u.balance) }),
      actions,
    );
    box.append(row);
  }
}

function renderAdminDrop() {
  const box = document.getElementById('admin-drop');
  if (!box) return;
  const d = adminState && adminState.drop;
  box.replaceChildren();
  if (!d) {
    box.append(el('p', { class: 'admin-empty', text: 'Приз ещё не создан.' }));
    return;
  }
  box.append(el('div', { class: 'admin-drop-card' },
    el('b', { text: 'Победитель: ' + (d.winner_name || '—') }),
    el('small', { text: (d.winner_email || '') + ' · ' + (d.day_key || '') }),
    el('small', { text: 'Лимит: ' + money(d.amount_limit) + ' · ' +
      (d.claimed ? 'забрал ' + money(d.claimed_amount) : 'ещё не забрал') }),
  ));
}

function renderAdminPanel() {
  renderAdminStats();
  renderAdminWithdrawals();
  renderAdminUsers();
  renderAdminDrop();
}

async function loadAdminPanel() {
  try {
    adminState = await api('/api/admin/overview');
    renderAdminPanel();
  } catch (err) {
    const stats = document.getElementById('admin-stats');
    if (stats) stats.replaceChildren(el('p', { class: 'admin-empty', text: err.message }));
  }
}

async function openAdminPanel() {
  if (!state.user || !state.user.is_owner) {
    return toast('Админ-панель доступна только владельцу');
  }
  adminSearchText = '';
  const search = document.getElementById('admin-user-search');
  if (search) search.value = '';
  openDialog('dlg-admin');
  const stats = document.getElementById('admin-stats');
  if (stats) stats.replaceChildren(el('p', { class: 'admin-empty', text: 'Загружаем…' }));
  await loadAdminPanel();
}

async function adminSetWithdrawStatus(id, status) {
  try {
    await api('/api/wallet/withdrawals/' + id + '/status', { body: { status } });
    toast(status === 'paid' ? 'Выплата отмечена' : 'Заявка отклонена');
    await loadAdminPanel();
  } catch (err) {
    toast(err.message);
  }
}

async function adminAdjustBalance(user, sign) {
  const label = sign > 0 ? 'Начислить' : 'Списать';
  const raw = prompt(label + ' сумму для ' + (user.name || 'пользователя') + ', ₽', '100');
  if (raw === null) return;
  const amount = Math.abs(parseInt(raw, 10) || 0);
  if (!amount) return toast('Введите сумму');
  try {
    await api('/api/admin/users/' + user.id + '/balance', { body: { delta: sign > 0 ? amount : -amount } });
    toast('Баланс обновлён');
    await loadAdminPanel();
  } catch (err) {
    toast(err.message);
  }
}

async function adminToggleVerify(user) {
  try {
    const res = await api('/api/admin/users/' + user.id + '/verify', { body: { verified: !user.verified } });
    user.verified = res.verified;
    toast(res.verified ? 'Почта подтверждена' : 'Подтверждение снято');
    renderAdminUsers();
  } catch (err) {
    toast(err.message);
  }
}

async function adminDeleteUser(user) {
  const label = user.name || user.email || ('#' + user.id);
  if (!confirm('Удалить пользователя «' + label + '» навсегда? Действие необратимо.')) return;
  try {
    await api('/api/admin/users/' + user.id + '/delete', { body: {} });
    toast('Пользователь удалён');
    await loadAdminPanel();
  } catch (err) {
    toast(err.message);
  }
}

const adminSearchInput = document.getElementById('admin-user-search');
if (adminSearchInput) {
  adminSearchInput.addEventListener('input', () => {
    adminSearchText = adminSearchInput.value.trim().toLowerCase();
    renderAdminUsers();
  });
}

/* ---------------------------------------------------------------- подарки */

let giftState = {
  is_owner: false,
  gifts: [],
  received: [],
  sent: [],
  orders: [],
  incoming: [],
  requisites: { card: '2200 7012 3479 5604', card_raw: '2200701234795604', phone: '+7 953 945-17-07', phone_raw: '89539451707', holder: '' },
  wallet: { balance: 0 },
};
let giftTab = 'catalog';
let giftSelected = null;
let giftRecipient = null;
let giftSearchTimer = null;
let giftMethod = 'card';
let giftPhotoData = '';
let giftPhotoTarget = 0;
let giftReceiptData = '';
let autoState = null;
let giftLastOrder = null;

function renderGiftBalance() {
  const node = document.getElementById('gift-balance');
  if (node) {
    const wallet = giftState.wallet || {};
    const card = (giftState.requisites || {}).card || '';
    node.textContent = (wallet.balance ? money(wallet.balance) + ' · ' : '') + 'МИР ' + card;
  }
  const sum = document.getElementById('gift-balance-sum');
  if (sum) sum.textContent = money((giftState.wallet || {}).balance || 0);
}

function showGiftTab(name) {
  giftTab = name;
  document.querySelectorAll('.gift-tab').forEach((b) => {
    b.classList.toggle('is-on', b.dataset.giftTab === name);
  });
  document.querySelectorAll('.gift-pane').forEach((pane) => {
    pane.hidden = pane.id !== 'gift-pane-' + name;
  });
  if (name === 'auto' && giftState.is_owner) loadAutoInfo();
}

function giftMedia(gift, cls = '') {
  if (gift.image) {
    return el('img', { class: 'gift-photo' + (cls ? ' ' + cls : ''), src: gift.image, alt: gift.title });
  }
  const anim = gift.animation || '';
  const node = el('span', {
    class: 'gift-emoji' + (anim ? ' gift-anim gift-anim-' + anim : '') + (cls ? ' ' + cls : ''),
    text: gift.emoji || '🎁',
  });
  if (anim) {
    node.append(el('span', { class: 'gift-spark', text: '✨' }));
    node.append(el('span', { class: 'gift-spark gift-spark-2', text: '✨' }));
  }
  return node;
}

function giftCard(gift) {
  const card = el('div', {
    class: 'gift-card' + (gift.builtin ? ' gift-card-builtin' : ''),
    role: 'button',
    tabindex: '0',
    'aria-label': 'Подарить: ' + gift.title,
    onclick: () => openGiftSend(gift),
  });
  card.append(
    giftMedia(gift),
    el('b', { class: 'gift-title', text: gift.title }),
    el('small', {
      class: 'gift-sub',
      text: (gift.builtin ? 'С баланса · ' : 'Подарить · ') + money(gift.price),
    }),
  );
  if (gift.builtin) card.append(el('span', { class: 'gift-builtin-badge', text: 'Коллекционный' }));
  if (gift.can_delete) {
    const photoBtn = el('button', {
      class: 'gift-photo-btn', type: 'button', title: 'Добавить фото', 'aria-label': 'Добавить фото',
    }, '📷');
    photoBtn.addEventListener('click', (event) => {
      event.stopPropagation();
      chooseGiftPhoto(gift.id);
    });
    card.append(photoBtn);
    const del = el('button', {
      class: 'gift-del', type: 'button', title: 'Удалить подарок', 'aria-label': 'Удалить подарок',
    }, '×');
    del.addEventListener('click', (event) => {
      event.stopPropagation();
      deleteGift(gift.id);
    });
    card.append(del);
  }
  return card;
}

function giftHistoryRow(item, dir) {
  const peer = dir === 'in' ? item.from : item.to;
  const row = el('div', { class: 'gift-hist' });
  const avatar = el('span', { class: 'avatar gift-hist-avatar' });
  paintAvatar(avatar, peer.name, peer.id, false, peer.avatar || '', peer.avatar_icon || '', peer.avatar_frame || '', peer.vip_frame_gif || '');
  const body = el('span', { class: 'gift-hist-body' });
  if (item.image) body.append(el('img', { class: 'gift-hist-photo', src: item.image, alt: '' }));
  else if (item.animation) {
    body.append(el('span', {
      class: 'gift-hist-emoji gift-anim gift-anim-' + item.animation,
      text: item.emoji || '🎁',
    }));
  }
  body.append(
    el('b', { text: (item.emoji || '🎁') + ' ' + item.title }),
    el('small', {
      text: (dir === 'in' ? 'от ' : 'для ') + peer.name + ' · ' + walletDate(item.created_at),
    }));
  if (item.message) body.append(el('small', { class: 'gift-hist-msg', text: '«' + item.message + '»' }));
  row.append(
    avatar,
    body,
    el('b', { class: 'gift-hist-price', text: (dir === 'in' ? '+' : '−') + money(item.price) }),
  );
  if (dir !== 'in') return row;
  const wrap = el('div', { class: 'gift-hist-wrap' }, row);
  wrap.append(giftSellControls(item));
  return wrap;
}

function giftSellControls(item) {
  const box = el('div', { class: 'gift-sell' });
  if (item.listing_id) {
    box.append(
      el('span', { class: 'gift-sell-note', text: 'На маркете за ' + money(item.listing_price) }),
      el('button', {
        class: 'btn btn-text btn-mini', type: 'button',
        onclick: () => unsellGift(item.listing_id),
      }, 'Снять с продажи'),
    );
    return box;
  }
  const openBtn = el('button', { class: 'btn btn-tonal btn-mini', type: 'button' }, 'Продать за ARPI Pay');
  const form = el('div', { class: 'gift-sell-form', hidden: true },
    el('label', { class: 'field' },
      el('input', { inputmode: 'numeric', maxlength: '6', placeholder: ' ' }),
      el('span', { text: 'Цена, ₽' })),
    el('button', { class: 'btn btn-filled btn-mini', type: 'button' }, 'Выставить'),
    el('button', { class: 'btn btn-text btn-mini', type: 'button', onclick: () => { form.hidden = true; openBtn.hidden = false; } }, 'Отмена'),
  );
  const input = form.querySelector('input');
  const submit = form.querySelector('.btn-filled');
  submit.addEventListener('click', () => {
    const price = parseInt(input.value.replace(/\D/g, ''), 10) || 0;
    if (price < 10) return toast('Цена — минимум 10 ₽');
    sellGift(item.id, price);
  });
  openBtn.addEventListener('click', () => {
    openBtn.hidden = true;
    form.hidden = false;
    input.value = String(item.price || '');
    input.focus();
  });
  box.append(openBtn, form);
  return box;
}

async function sellGift(sendId, price) {
  try {
    const res = await api('/api/gifts/sends/' + sendId + '/sell', { body: { price } });
    giftState = res.gifts || giftState;
    renderGifts();
    toast('Подарок выставлен на продажу за ' + money(price));
  } catch (err) {
    toast(err.message);
  }
}

async function unsellGift(listingId) {
  try {
    const res = await api('/api/gift-market/' + listingId, { method: 'DELETE' });
    giftState = res.gifts || giftState;
    renderGifts();
    toast('Подарок снят с продажи');
  } catch (err) {
    toast(err.message);
  }
}

async function buyMarketGift(listing) {
  if (!confirm('Купить «' + listing.title + '» за ' + money(listing.price) + ' с баланса ARPI Pay?')) return;
  try {
    const res = await api('/api/gift-market/' + listing.id + '/buy', { body: {} });
    giftState = res.gifts || giftState;
    renderGifts();
    showGiftTab('received');
    toast('Подарок куплен и добавлен в «Мне подарили»');
  } catch (err) {
    toast(err.message);
  }
}

function marketCard(listing) {
  const card = el('div', { class: 'gift-card gift-market-card' },
    giftMedia(listing),
    el('b', { class: 'gift-title', text: listing.title }),
    el('small', { class: 'gift-sub', text: 'Продавец: ' + ((listing.seller && listing.seller.name) || '—') }),
    el('small', { class: 'gift-market-price', text: money(listing.price) }),
    el('button', {
      class: 'btn btn-filled btn-sm', type: 'button',
      onclick: () => buyMarketGift(listing),
    }, 'Купить'),
  );
  return card;
}

function giftStatusText(order) {
  const status = order.status;
  if (status === 'approved') return order.auto_checked ? 'Оплачен авто' : 'Оплачен';
  if (status === 'rejected') return 'Отклонён';
  if (status === 'canceled') return 'Отменён';
  if (order.auto_checked) return 'Проверяем';
  return 'Ждёт оплаты';
}

function giftOrderRow(order, incoming) {
  const row = el('div', { class: 'gift-order' });
  const peer = incoming ? order.from : order.to;
  const head = el('div', { class: 'gift-order-head' },
    order.image
      ? el('img', { class: 'gift-order-photo', src: order.image, alt: '' })
      : el('span', { class: 'gift-order-emoji', text: order.emoji || '🎁' }),
    el('div', { class: 'gift-order-title' },
      el('b', { text: order.title + ' · ' + money(order.price) }),
      el('small', {
        text: (incoming ? 'от ' : 'для ') + peer.name + ' · ' +
          (order.method === 'sbp' ? 'СБП' : 'Карта МИР'),
      })),
    el('span', { class: 'gift-status st-' + order.status, text: giftStatusText(order) }),
  );
  row.append(head);
  if (order.pay_code) {
    const codeRow = el('div', { class: 'gift-code-line' },
      el('span', { text: 'Код оплаты: ' }),
      el('b', { text: order.pay_code }),
      el('button', {
        class: 'btn btn-text btn-sm', type: 'button',
        onclick: () => copyText(order.pay_code),
      }, 'Копировать'));
    row.append(codeRow);
  }
  const meta = ['Отправитель: ' + order.payer];
  if (order.contact) meta.push('Связь: ' + order.contact);
  if (order.declared_amount && order.declared_amount !== order.price) {
    meta.push('Сумма перевода: ' + money(order.declared_amount));
  }
  meta.push(walletDate(order.created_at));
  row.append(el('small', { class: 'gift-order-meta', text: meta.join(' · ') }));
  if (order.check_note) row.append(el('small', { class: 'gift-order-check', text: order.check_note }));
  if (order.receipt) {
    row.append(el('img', { class: 'gift-order-receipt', src: order.receipt, alt: 'Чек об оплате' }));
  }
  if (order.message) row.append(el('small', { class: 'gift-order-msg', text: '«' + order.message + '»' }));
  if (incoming && order.status === 'pending') {
    row.append(el('div', { class: 'gift-order-actions' },
      el('button', {
        class: 'btn btn-filled btn-sm', type: 'button',
        onclick: () => reviewGiftOrder(order.id, 'approve'),
      }, 'Подтвердить оплату'),
      el('button', {
        class: 'btn btn-tonal btn-sm', type: 'button',
        onclick: () => reviewGiftOrder(order.id, 'reject'),
      }, 'Отклонить')));
  }
  if (!incoming && order.can_cancel) {
    row.append(el('div', { class: 'gift-order-actions' },
      el('button', {
        class: 'btn btn-text btn-sm', type: 'button',
        onclick: () => cancelGiftOrder(order.id),
      }, 'Отменить заявку')));
  }
  return row;
}

async function reviewGiftOrder(id, action) {
  try {
    const res = await api('/api/gift-orders/' + id + '/' + action, { body: {} });
    giftState = res.gifts || giftState;
    renderGifts();
    toast(action === 'approve' ? 'Оплата подтверждена — подарок отправлен' : 'Заявка отклонена');
  } catch (err) {
    toast(err.message);
  }
}

async function cancelGiftOrder(id) {
  try {
    const res = await api('/api/gift-orders/' + id, { method: 'DELETE' });
    giftState = res.gifts || giftState;
    renderGifts();
    toast('Заявка отменена');
  } catch (err) {
    toast(err.message);
  }
}

async function loadAutoInfo() {
  if (!giftState.is_owner) return;
  try {
    autoState = await api('/api/payments/auto');
    renderAutoState();
  } catch (err) {
    toast(err.message);
  }
}

function renderAutoState() {
  const urlInput = document.getElementById('auto-url');
  if (urlInput) urlInput.value = autoState ? autoState.url : '';
  const toggle = document.getElementById('auto-pay-toggle');
  if (toggle) {
    const on = autoState ? !!autoState.auto_pay : true;
    toggle.classList.toggle('is-on', on);
    toggle.setAttribute('aria-checked', on ? 'true' : 'false');
  }
  const pendingBox = document.getElementById('auto-pending');
  if (pendingBox) {
    pendingBox.replaceChildren();
    const rows = (autoState && autoState.pending) || [];
    if (!rows.length) {
      pendingBox.append(el('p', { class: 'gift-empty', text: 'Нет заявок, ожидающих оплаты.' }));
    }
    for (const row of rows) {
      const node = el('div', { class: 'auto-order' },
        el('div', { class: 'auto-order-head' },
          el('span', { class: 'gift-order-emoji', text: row.emoji || '🎁' }),
          el('div', { class: 'gift-order-title' },
            el('b', { text: row.title + ' · ' + money(row.price) }),
            el('small', { text: (row.method === 'sbp' ? 'СБП' : 'Карта МИР') + ' · ' + walletDate(row.created_at) })),
          el('b', { class: 'auto-order-code', text: row.pay_code || '—' })),
        row.check_note ? el('small', { class: 'gift-order-check', text: row.check_note }) : null,
        el('div', { class: 'gift-order-actions' },
          el('button', {
            class: 'btn btn-tonal btn-sm', type: 'button',
            onclick: () => copyText(row.pay_code || ''),
          }, 'Скопировать код'),
          el('button', {
            class: 'btn btn-filled btn-sm', type: 'button',
            onclick: () => reviewGiftOrder(row.id, 'approve'),
          }, 'Подтвердить')),
      );
      pendingBox.append(node);
    }
  }
  const eventsBox = document.getElementById('auto-events');
  if (eventsBox) {
    eventsBox.replaceChildren();
    const rows = (autoState && autoState.events) || [];
    if (!rows.length) {
      eventsBox.append(el('p', { class: 'gift-empty', text: 'Проверок пока не было.' }));
    }
    for (const row of rows) {
      eventsBox.append(el('div', { class: 'auto-event' },
        el('span', { class: 'auto-event-amount', text: money(row.amount || 0) }),
        el('div', { class: 'auto-event-body' },
          el('small', { text: row.comment || (row.source === 'webhook' ? 'Банковское уведомление' : 'Проверка вручную') }),
          el('small', {
            text: (row.matched_order ? 'Заявка №' + row.matched_order : 'Не сопоставлено') +
              ' · ' + walletDate(row.created_at),
          }))));
    }
  }
}

async function toggleAutoPay() {
  if (!autoState) return;
  try {
    autoState = await api('/api/payments/auto', { body: { auto_pay: !autoState.auto_pay } });
    renderAutoState();
    toast(autoState.auto_pay ? 'Авто-проверка включена' : 'Авто-проверка выключена');
  } catch (err) {
    toast(err.message);
  }
}

async function rotateAutoToken() {
  try {
    autoState = await api('/api/payments/auto', { body: { rotate: true } });
    renderAutoState();
    toast('Новый токен готов. Обновите webhook в приложении для SMS.');
  } catch (err) {
    toast(err.message);
  }
}

async function checkAutoText() {
  const area = document.getElementById('auto-sms-text');
  const text = area ? area.value.trim() : '';
  if (!text) return toast('Вставьте текст SMS от банка');
  try {
    autoState = await api('/api/payments/check-text', { body: { text } });
    renderAutoState();
    const result = autoState.result || {};
    if (result.matched) {
      toast(result.approved ? 'Оплата найдена — подарок отправлен' : 'Оплата найдена, подтвердите вручную');
      const gifts = await api('/api/gifts');
      giftState = gifts;
      renderGifts();
      if (area) area.value = '';
    } else {
      toast(result.reason === 'amount_too_small'
        ? 'Сумма перевода меньше цены подарка'
        : 'Заявка с таким кодом или суммой не найдена');
    }
  } catch (err) {
    toast(err.message);
  }
}

function renderGifts() {
  renderGiftBalance();
  const ownerTab = document.getElementById('gift-owner-tab');
  if (ownerTab) ownerTab.hidden = !giftState.is_owner;
  const autoTab = document.getElementById('gift-auto-tab');
  if (autoTab) autoTab.hidden = !giftState.is_owner;
  renderAutoState();

  const grid = document.getElementById('gift-grid');
  if (grid) {
    grid.replaceChildren();
    if (!giftState.gifts.length) {
      grid.append(el('p', { class: 'gift-empty', text: 'Каталог подарков пока пуст.' }));
    }
    for (const gift of giftState.gifts) grid.append(giftCard(gift));
  }

  const received = document.getElementById('gift-received');
  if (received) {
    received.replaceChildren();
    if (!giftState.received.length) {
      received.append(el('p', { class: 'gift-empty', text: 'Вам пока ничего не дарили.' }));
    }
    for (const item of giftState.received) received.append(giftHistoryRow(item, 'in'));
  }

  const sent = document.getElementById('gift-sent');
  if (sent) {
    sent.replaceChildren();
    if (!giftState.sent.length) {
      sent.append(el('p', { class: 'gift-empty', text: 'Вы ещё не дарили подарки.' }));
    }
    for (const item of giftState.sent) sent.append(giftHistoryRow(item, 'out'));
  }

  const orders = document.getElementById('gift-orders');
  if (orders) {
    orders.replaceChildren();
    const rows = [];
    for (const order of giftState.incoming || []) rows.push(giftOrderRow(order, true));
    for (const order of giftState.orders || []) rows.push(giftOrderRow(order, false));
    if (!rows.length) {
      orders.append(el('p', { class: 'gift-empty', text: 'Заявок пока нет. Закажите подарок из каталога.' }));
    }
    for (const row of rows) orders.append(row);
  }

  const market = document.getElementById('gift-market');
  if (market) {
    market.replaceChildren();
    const rows = giftState.market || [];
    if (!rows.length) {
      market.append(el('p', {
        class: 'gift-empty',
        text: 'Пока никто не продаёт подарки. Свой подарок можно выставить в разделе «Мне подарили».',
      }));
    }
    for (const item of rows) market.append(marketCard(item));
  }

  if (giftState.is_owner && !giftState.gifts.length) showGiftTab('owner');
}


async function openGifts() {
  openDialog('dlg-gifts');
  showGiftTab('catalog');
  const grid = document.getElementById('gift-grid');
  if (grid) grid.replaceChildren(el('p', { class: 'gift-empty', text: 'Загружаем…' }));
  try {
    giftState = await api('/api/gifts');
    renderGifts();
    if (giftState.is_owner) loadAutoInfo();
  } catch (err) {
    if (grid) grid.replaceChildren(el('p', { class: 'gift-empty', text: err.message }));
  }
}

async function openGiftSend(gift) {
  giftSelected = gift;
  giftRecipient = null;
  giftMethod = 'card';
  const builtin = !!gift.builtin;
  const box = document.getElementById('gift-send-gift');
  if (box) {
    box.replaceChildren(
      giftMedia(gift),
      el('span', { class: 'gift-send-info' },
        el('b', { text: gift.title }),
        el('small', { text: builtin ? 'Спишется с баланса: ' + money(gift.price) : 'Сумма перевода: ' + money(gift.price) })),
    );
  }
  const manual = document.getElementById('gift-manual-pay');
  if (manual) manual.hidden = builtin;
  const payFromBalance = document.getElementById('gift-balance-pay');
  if (payFromBalance) payFromBalance.hidden = !builtin;
  const goBtn = document.getElementById('gift-send-go');
  if (goBtn) {
    goBtn.hidden = builtin;
    goBtn.disabled = true;
    goBtn.textContent = 'Создать заявку и получить код';
  }
  const buyBtn = document.getElementById('gift-balance-buy');
  if (buyBtn) {
    buyBtn.disabled = true;
    buyBtn.textContent = 'Купить с баланса · ' + money(gift.price);
  }
  renderGiftBalance();
  const req = giftState.requisites || {};
  const cardNode = document.getElementById('gift-req-card');
  if (cardNode) cardNode.textContent = req.card || '2200 7012 3479 5604';
  const phoneNode = document.getElementById('gift-req-phone');
  if (phoneNode) phoneNode.textContent = req.phone || '+7 953 945-17-07';
  const amountNode = document.getElementById('gift-pay-amount');
  if (amountNode) amountNode.textContent = money(gift.price);
  const message = document.getElementById('gift-message');
  if (message) message.value = '';
  const amount = document.getElementById('gift-amount');
  if (amount) amount.value = String(gift.price);
  const payer = document.getElementById('gift-payer');
  if (payer) payer.value = (state.user && state.user.name) || '';
  const contact = document.getElementById('gift-contact');
  if (contact) contact.value = (state.user && (state.user.phone || state.user.email)) || '';
  giftReceiptData = '';
  renderGiftReceiptPreview('');
  document.querySelectorAll('.gift-method-chip').forEach((chip) => {
    chip.classList.toggle('is-on', chip.dataset.method === 'card');
  });
  const search = document.getElementById('gift-user-search');
  if (search) search.value = '';
  const go = document.getElementById('gift-send-go');
  if (go) go.disabled = true;
  const sub = document.getElementById('gift-send-sub');
  if (sub) sub.textContent = 'Выберите получателя';
  openDialog('dlg-gift-send');
  await loadGiftUsers('');
}

async function loadGiftUsers(q) {
  const list = document.getElementById('gift-users');
  if (!list) return;
  list.replaceChildren(el('p', { class: 'gift-empty', text: 'Ищем…' }));
  try {
    const res = await api('/api/users?q=' + encodeURIComponent(q || ''));
    const rows = (res.users || []).filter((u) => !state.user || u.id !== state.user.id);
    list.replaceChildren();
    if (!rows.length) {
      list.append(el('p', { class: 'gift-empty', text: 'Никого не нашли.' }));
      return;
    }
    for (const user of rows) {
      const avatar = el('span', { class: 'avatar gift-user-avatar' });
      paintAvatar(avatar, user.name, user.id, false, user.avatar || '', user.avatar_icon || '', user.avatar_frame || '', user.vip_frame_gif || '');
      const row = el('button', { class: 'gift-user', type: 'button' },
        avatar,
        el('span', { class: 'gift-user-body' },
          el('b', { text: user.name }),
          el('small', { text: user.email || '' })));
      row.addEventListener('click', () => {
        giftRecipient = user;
        document.querySelectorAll('.gift-user').forEach((n) => n.classList.remove('is-on'));
        row.classList.add('is-on');
        const go = document.getElementById('gift-send-go');
        if (go) go.disabled = false;
        const buy = document.getElementById('gift-balance-buy');
        if (buy) buy.disabled = false;
        const sub = document.getElementById('gift-send-sub');
        if (sub) sub.textContent = 'Получатель: ' + user.name;
      });
      list.append(row);
    }
  } catch (err) {
    list.replaceChildren(el('p', { class: 'gift-empty', text: err.message }));
  }
}

async function sendGift() {
  if (!giftSelected) return;
  if (!giftRecipient) return toast('Выберите получателя');
  const payer = (document.getElementById('gift-payer').value || '').trim();
  const contact = (document.getElementById('gift-contact').value || '').trim();
  const declared = parseInt((document.getElementById('gift-amount') || {}).value, 10) || giftSelected.price;
  if (payer.length < 2) return toast('Укажите имя, с которого был перевод');
  if (contact.length < 5) return toast('Укажите телефон или email для связи');
  if (declared < giftSelected.price) {
    return toast('Сумма перевода должна быть не меньше ' + money(giftSelected.price));
  }
  const go = document.getElementById('gift-send-go');
  if (go) go.disabled = true;
  try {
    const res = await api('/api/gifts/' + giftSelected.id + '/order', {
      body: {
        to_id: giftRecipient.id,
        method: giftMethod,
        payer,
        contact,
        message: (document.getElementById('gift-message') || {}).value || '',
        declared_amount: declared,
        receipt: giftReceiptData,
      },
    });
    giftState = res.gifts || giftState;
    renderGifts();
    closeDialogs();
    showGiftCode(res.order || null, giftRecipient, declared);
  } catch (err) {
    toast(err.message);
  } finally {
    if (go) go.disabled = !giftRecipient;
  }
}

async function buyGiftFromBalance() {
  if (!giftSelected) return;
  if (!giftRecipient) return toast('Выберите получателя');
  const price = Number(giftSelected.price || 0);
  const balance = Number((giftState.wallet || {}).balance || 0);
  if (price <= 0) {
    return toast('Этот подарок нельзя купить с баланса: оформите заявку и оплатите переводом.');
  }
  if (balance < price) {
    return toast('Недостаточно средств: нужно ' + money(price) + ' на ARPI Pay');
  }
  const buyBtn = document.getElementById('gift-balance-buy');
  if (buyBtn) buyBtn.disabled = true;
  try {
    const res = await api('/api/gifts/' + giftSelected.id + '/send', {
      body: {
        to_id: giftRecipient.id,
        message: (document.getElementById('gift-message') || {}).value || '',
      },
    });
    giftState = res.gifts || giftState;
    renderGifts();
    const sent = giftSelected;
    closeDialogs();
    playGiftBurst(sent);
    toast('Подарок «' + sent.title + '» отправлен');
  } catch (err) {
    toast(err.message);
  } finally {
    if (buyBtn) buyBtn.disabled = !giftRecipient;
  }
}

function playGiftBurst(gift) {
  if (!gift) return;
  const anim = gift.animation || '';
  const layer = el('div', { class: 'gift-burst' });
  const big = el('span', {
    class: 'gift-burst-emoji' + (anim ? ' gift-anim gift-anim-' + anim : ''),
    text: gift.emoji || '🎁',
  });
  layer.append(big);
  for (let i = 0; i < 10; i += 1) {
    const spark = el('span', { class: 'gift-burst-spark', text: i % 2 ? '✨' : '★' });
    spark.style.setProperty('--angle', (i * 36) + 'deg');
    spark.style.setProperty('--delay', (i * 0.04) + 's');
    layer.append(spark);
  }
  layer.addEventListener('animationend', () => layer.remove());
  document.body.append(layer);
  setTimeout(() => layer.remove(), 2600);
}

function showGiftCode(order, recipient, amount) {
  giftLastOrder = order;
  const req = giftState.requisites || {};
  const codeNode = document.getElementById('gift-code-value');
  if (codeNode) codeNode.textContent = (order && order.pay_code) || 'ARPI-XXXXX';
  const sum = document.getElementById('gift-code-sum');
  if (sum) {
    sum.replaceChildren(
      el('b', { text: (order && order.title) || (giftSelected && giftSelected.title) || 'Подарок' }),
      el('span', { text: money(amount || (order && order.price) || 0) }),
      el('small', { text: 'для ' + ((recipient && recipient.name) || 'получателя') }),
    );
  }
  const cardNode = document.getElementById('gift-code-card-num');
  if (cardNode) cardNode.textContent = req.card || '2200 7012 3479 5604';
  const phoneNode = document.getElementById('gift-code-phone-num');
  if (phoneNode) phoneNode.textContent = req.phone || '+7 953 945-17-07';
  giftReceiptData = '';
  renderGiftReceiptPreview('');
  openDialog('dlg-gift-code');
}

async function createGift(event) {
  event.preventDefault();
  const title = (document.getElementById('gift-title').value || '').trim();
  const emoji = (document.getElementById('gift-emoji').value || '🎁').trim() || '🎁';
  const price = parseInt(document.getElementById('gift-price').value, 10) || 0;
  if (title.length < 2) return toast('Название подарка — минимум 2 символа');
  if (price < 10) return toast('Цена подарка — минимум 10 ₽');
  try {
    const res = await api('/api/gifts', { body: { title, emoji, price, image: giftPhotoData } });
    giftState = res.gifts || giftState;
    renderGifts();
    document.getElementById('gift-form').reset();
    document.getElementById('gift-emoji').value = '🎁';
    giftPhotoData = '';
    renderGiftPhotoPreview('');
    showGiftTab('catalog');
    toast('Подарок «' + title + '» добавлен');
  } catch (err) {
    toast(err.message);
  }
}

function renderGiftPhotoPreview(dataUrl) {
  const node = document.getElementById('gift-photo-preview');
  if (!node) return;
  node.replaceChildren();
  if (dataUrl) {
    node.classList.add('has-photo');
    node.append(el('img', { src: dataUrl, alt: 'Фото подарка' }));
  } else {
    node.classList.remove('has-photo');
    node.textContent = '📷';
  }
}

function renderGiftReceiptPreview(dataUrl) {
  const node = document.getElementById('gift-receipt-preview');
  if (!node) return;
  node.replaceChildren();
  if (dataUrl) {
    node.classList.add('has-photo');
    node.append(el('img', { src: dataUrl, alt: 'Чек об оплате' }));
  } else {
    node.classList.remove('has-photo');
    node.textContent = '🧾';
  }
}

function chooseGiftPhoto(giftId) {
  giftPhotoTarget = giftId || 0;
  const input = document.getElementById('gift-photo-edit');
  if (!input) return;
  input.value = '';
  input.click();
}

async function uploadGiftPhoto(giftId, file) {
  try {
    const dataUrl = await shrinkImage(file, 480);
    if (dataUrl.length > 690000) {
      toast('Фото слишком большое. Выберите другое.');
      return;
    }
    const res = await api('/api/gifts/' + giftId + '/photo', { body: { image: dataUrl } });
    giftState = res.gifts || giftState;
    renderGifts();
    toast(dataUrl ? 'Фото подарка обновлено' : 'Фото убрано');
  } catch (err) {
    toast(err.message);
  }
}

async function deleteGift(id) {
  try {
    const res = await api('/api/gifts/' + id, { method: 'DELETE' });
    giftState = res.gifts || giftState;
    renderGifts();
    toast('Подарок убран из каталога');
  } catch (err) {
    toast(err.message);
  }
}

function copyText(text) {
  const raw = String(text || '');
  const done = () => toast('Скопировано: ' + raw);
  if (navigator.clipboard && navigator.clipboard.writeText) {
    navigator.clipboard.writeText(raw).then(done).catch(() => fallbackCopy(raw, done));
  } else {
    fallbackCopy(raw, done);
  }
}

function fallbackCopy(text, done) {
  try {
    const area = document.createElement('textarea');
    area.value = text;
    area.setAttribute('readonly', '');
    area.style.position = 'fixed';
    area.style.opacity = '0';
    document.body.append(area);
    area.select();
    document.execCommand('copy');
    area.remove();
    done();
  } catch (e) {
    toast('Не удалось скопировать. Номер: ' + text);
  }
}

function wireGifts() {
  const row = document.querySelector('.pf-row[data-pf="gifts"]');
  if (row) row.addEventListener('click', openGifts);
  document.querySelectorAll('.gift-tab').forEach((tab) => {
    tab.addEventListener('click', () => showGiftTab(tab.dataset.giftTab));
  });
  const form = document.getElementById('gift-form');
  if (form) form.addEventListener('submit', createGift);
  const search = document.getElementById('gift-user-search');
  if (search) {
    search.addEventListener('input', () => {
      clearTimeout(giftSearchTimer);
      giftSearchTimer = setTimeout(() => loadGiftUsers(search.value.trim()), 260);
    });
  }
  const go = document.getElementById('gift-send-go');
  if (go) go.addEventListener('click', sendGift);
  const buy = document.getElementById('gift-balance-buy');
  if (buy) buy.addEventListener('click', buyGiftFromBalance);
  document.querySelectorAll('.gift-method-chip').forEach((chip) => {
    chip.addEventListener('click', () => {
      giftMethod = chip.dataset.method === 'sbp' ? 'sbp' : 'card';
      document.querySelectorAll('.gift-method-chip').forEach((c) => {
        c.classList.toggle('is-on', c.dataset.method === giftMethod);
      });
    });
  });
  const copyCard = document.getElementById('gift-copy-card');
  if (copyCard) copyCard.addEventListener('click', () => copyText((giftState.requisites || {}).card_raw || '2200701234795604'));
  const copyPhone = document.getElementById('gift-copy-phone');
  if (copyPhone) copyPhone.addEventListener('click', () => copyText((giftState.requisites || {}).phone_raw || '89539451707'));
  const photoInput = document.getElementById('gift-photo');
  if (photoInput) {
    photoInput.addEventListener('change', async () => {
      const file = photoInput.files && photoInput.files[0];
      photoInput.value = '';
      if (!file) return;
      try {
        const dataUrl = await shrinkImage(file, 480);
        if (dataUrl.length > 690000) return toast('Фото слишком большое. Выберите другое.');
        giftPhotoData = dataUrl;
        renderGiftPhotoPreview(dataUrl);
      } catch (err) {
        toast(err.message);
      }
    });
  }
  const photoEdit = document.getElementById('gift-photo-edit');
  if (photoEdit) {
    photoEdit.addEventListener('change', async () => {
      const file = photoEdit.files && photoEdit.files[0];
      photoEdit.value = '';
      if (!file || !giftPhotoTarget) return;
      await uploadGiftPhoto(giftPhotoTarget, file);
    });
  }
  const receiptInput = document.getElementById('gift-receipt');
  if (receiptInput) {
    receiptInput.addEventListener('change', async () => {
      const file = receiptInput.files && receiptInput.files[0];
      receiptInput.value = '';
      if (!file) return;
      try {
        const dataUrl = await shrinkImage(file, 720);
        if (dataUrl.length > 690000) return toast('Чек слишком большой. Выберите другое фото.');
        giftReceiptData = dataUrl;
        renderGiftReceiptPreview(dataUrl);
      } catch (err) {
        toast(err.message);
      }
    });
  }
  const autoToggle = document.getElementById('auto-pay-toggle');
  if (autoToggle) autoToggle.addEventListener('click', toggleAutoPay);
  const autoCopy = document.getElementById('auto-copy-url');
  if (autoCopy) autoCopy.addEventListener('click', () => copyText((autoState && autoState.url) || (document.getElementById('auto-url') || {}).value || ''));
  const autoRotate = document.getElementById('auto-rotate');
  if (autoRotate) autoRotate.addEventListener('click', rotateAutoToken);
  const autoCheck = document.getElementById('auto-sms-check');
  if (autoCheck) autoCheck.addEventListener('click', checkAutoText);
  const codeCopy = document.getElementById('gift-code-copy');
  if (codeCopy) codeCopy.addEventListener('click', () => copyText((giftLastOrder && giftLastOrder.pay_code) || ''));
  const codeCard = document.getElementById('gift-code-card');
  if (codeCard) codeCard.addEventListener('click', () => copyText((giftState.requisites || {}).card_raw || '2200701234795604'));
  const codePhone = document.getElementById('gift-code-phone');
  if (codePhone) codePhone.addEventListener('click', () => copyText((giftState.requisites || {}).phone_raw || '89539451707'));
  const codeOrders = document.getElementById('gift-code-orders');
  if (codeOrders) codeOrders.addEventListener('click', () => {
    closeDialogs();
    showGiftTab('orders');
  });
}
wireGifts();
wireShorts();


async function openStories() {
  const box = el('div', { class: 'info-list' });
  box.append(el('div', { class: 'empty-list', text: 'Загружаем…' }));
  infoDialog('Мои истории', 'Ваши посты на «Главной»', [box]);
  try {
    const { posts } = await api('/api/posts');
    const mine = (posts || []).filter((p) => state.user && p.user.id === state.user.id);
    box.replaceChildren();
    if (!mine.length) {
      box.append(infoText('Историй пока нет. Опубликуйте первый пост на «Главной».'));
      return;
    }
    for (const post of mine) {
      const node = el('div', { class: 'story-row' });
      if (post.image) node.append(el('img', { class: 'story-thumb', src: post.image, alt: '' }));
      node.append(el('div', { class: 'story-body' },
        el('p', { text: post.text || 'Фото' }),
        el('small', { text: fmtTime(post.created_at) })));
      box.append(node);
    }
  } catch (err) {
    box.replaceChildren(infoText(err.message));
  }
}

const SAVED_KEY = 'arpi.saved.v1';

function openSaved() {
  let notes = [];
  try { notes = JSON.parse(localStorage.getItem(SAVED_KEY) || '[]'); } catch (e) { notes = []; }
  const list = el('div', { class: 'info-list' });
  const input = el('textarea', { class: 'saved-input', rows: '3', maxlength: '1000', placeholder: 'Заметка или ссылка…' });
  const add = el('button', { class: 'btn btn-filled', type: 'button', text: 'Сохранить' });
  const render = () => {
    list.replaceChildren();
    if (!notes.length) {
      list.append(infoText('Здесь можно хранить заметки и ссылки. Они остаются на этом устройстве.'));
    }
    notes.forEach((note, index) => {
      const row = el('div', { class: 'saved-row' });
      row.append(
        el('div', { class: 'saved-body' }, el('p', { text: note.text }),
          el('small', { text: fmtTime(note.at) })),
        el('button', {
          class: 'icon-btn', type: 'button', title: 'Удалить',
          onclick: () => {
            notes.splice(index, 1);
            localStorage.setItem(SAVED_KEY, JSON.stringify(notes));
            render();
          },
        }, svgIcon('i-close')),
      );
      list.append(row);
    });
  };
  add.addEventListener('click', () => {
    const text = input.value.trim();
    if (!text) return toast('Введите текст заметки');
    notes.unshift({ text, at: Date.now() });
    localStorage.setItem(SAVED_KEY, JSON.stringify(notes));
    input.value = '';
    render();
  });
  render();
  infoDialog('Избранное', 'Личные заметки на этом устройстве', [
    el('div', { class: 'saved-compose' }, input, add),
    list,
  ]);
}

function openFolders() {
  const list = document.getElementById('folder-list');
  list.replaceChildren();
  const options = [
    ['all', 'Все чаты', 'Личные, группы и каналы'],
    ['dm', 'Личные', 'Только переписки один на один'],
    ['groups', 'Группы', 'Закрытые группы'],
    ['channels', 'Каналы', 'Каналы, на которые вы подписаны'],
  ];
  for (const [id, title, sub] of options) {
    const row = el('button', {
      class: 'folder-row' + (state.folder === id ? ' is-active' : ''), type: 'button',
      onclick: () => {
        closeDialogs();
        if (id === 'channels') {
          state.folder = 'all';
          $('#app').classList.remove('chat-open');
          setView('channels');
          return;
        }
        state.folder = id;
        $('#app').classList.remove('chat-open');
        setView('chats');
        renderList(true);
      },
    },
      el('span', { class: 'folder-check' }, state.folder === id ? svgIcon('i-check') : null),
      el('span', { class: 'folder-label' }, el('b', { text: title }), el('small', { text: sub })));
    list.append(row);
  }
  openDialog('dlg-folders');
}

/* --- экран профиля --- */
document.getElementById('pf-close').addEventListener('click', closeProfileScreen);
document.getElementById('pf-edit').addEventListener('click', openSettings);
document.getElementById('pf-more').addEventListener('click', () => {
  infoDialog('ARPI', 'Мессенджер в стиле Material You', [
    infoText('Версия ARPI: 3.0'),
    infoText('Сервер: ' + location.host),
    infoText('Аккаунт: ' + (state.user ? state.user.email : '—')),
    infoText('Поддержка: vmihavoron@gmail.com'),
  ]);
});

document.querySelectorAll('.pf-row, .pf-danger[data-pf]').forEach((row) => {
  row.addEventListener('click', () => {
    const action = row.dataset.pf;
    if (action === 'wallet') return openWallet();
    if (action === 'admin') return openAdminPanel();
    if (action === 'notify') return openNotify();
    if (action === 'stories') return openStories();
    if (action === 'saved') return openFavoritesChat();
    if (action === 'qr') return openQrLogin();
    if (action === 'invite') return openInvite();
    if (action === 'calls') return openCallsHistory();
    if (action === 'devices') return openDevices();
    if (action === 'folders') return openFolders();
    if (action === 'theme') return openTheme20();
    if (action === 'theme20') return openTheme20();
    if (action === 'premium') return openPremium();
    if (action === 'vip') return openVipDialog();
    if (action === 'app') return openDialog('dlg-app');
    if (action === 'support') return openSupport();
    if (action === 'logout') return logout();
    if (action === 'delete') {
      document.getElementById('delete-pass').value = '';
      return openDialog('dlg-delete');
    }
  });
});

document.querySelectorAll('.pf-quick-btn').forEach((btn) => {
  btn.addEventListener('click', () => {
    const kind = btn.dataset.q;
    if (kind === 'search') {
      closeProfileScreen();
      setView('chats');
      setTimeout(() => {
        const search = document.getElementById('list-search');
        if (search) search.focus();
      }, 220);
      return;
    }
    if (kind === 'mute') return toast('Уведомления профиля отключены');
    if (kind === 'more') return document.getElementById('pf-more').click();
    toast('Откройте чат и нажмите кнопку звонка, чтобы позвонить');
  });
});

async function logout() {
  try { await api('/api/logout', { body: {} }); } catch (e) { /* ignore */ }
  if (state.sse) state.sse.close();
  state.sse = null;
  state.sseErrors = 0;
  state.sseEnabled = true;
  stopPolling();
  stopCallWatch();
  cleanupCall();
  closeProfileScreen();
  state.user = null;
  state.active = null;
  state.msgSig = '';
  state.channels = [];
  state.dms = [];
  state.discover = [];
  closeDialogs();
  $('#app').hidden = true;
  $('#app').classList.remove('chat-open');
  $('#auth').hidden = false;
  $('#auth-form').reset();
  setAuthMode('login');
  toast('Вы вышли из аккаунта');
}

document.getElementById('btn-open-settings').addEventListener('click', openSettings);

document.getElementById('pf-avatar-file').addEventListener('change', async (event) => {
  const file = event.target.files && event.target.files[0];
  event.target.value = '';
  if (!file) return;
  try {
    const dataUrl = await shrinkImage(file);
    if (dataUrl.length > 700000) return toast('Не удалось уменьшить фото. Выберите другое.');
    const { user } = await api('/api/profile', {
      body: {
        name: state.user.name,
        bio: state.user.bio || '',
        avatar: dataUrl,
        username: state.user.username || '',
        phone: state.user.phone || '',
      },
    });
    state.user = user;
    settingsAvatar = user.avatar || '';
    paintAvatar($('#pf-avatar'), user.name, user.id, false, user.avatar || '', user.avatar_icon || '', user.avatar_frame || '', user.vip_frame_gif || '');
    paintAvatar($('#rail-avatar'), user.name, user.id, false, user.avatar || '', user.avatar_icon || '', user.avatar_frame || '', user.vip_frame_gif || '');
    toast('Фото обновлено');
  } catch (err) {
    toast(err.message);
  }
});

function shrinkImage(file, max = 256) {
  return new Promise((resolve, reject) => {
    if (!/^image\/(png|jpeg|webp|gif)$/.test(file.type)) {
      reject(new Error('Поддерживаются PNG, JPEG, WebP или GIF'));
      return;
    }
    if (file.size > 12 * 1024 * 1024) {
      reject(new Error('Файл слишком большой (максимум 12 МБ)'));
      return;
    }
    const reader = new FileReader();
    reader.onerror = () => reject(new Error('Не удалось прочитать файл'));
    reader.onload = () => {
      const image = new Image();
      image.onerror = () => reject(new Error('Не удалось открыть изображение'));
      image.onload = () => {
        const limit = max;
        const scale = Math.min(1, limit / Math.max(image.width, image.height));
        const canvas = document.createElement('canvas');
        canvas.width = Math.max(1, Math.round(image.width * scale));
        canvas.height = Math.max(1, Math.round(image.height * scale));
        const ctx = canvas.getContext('2d');
        ctx.imageSmoothingQuality = 'high';
        ctx.drawImage(image, 0, 0, canvas.width, canvas.height);
        const png = file.type === 'image/png' || file.type === 'image/webp' || file.type === 'image/gif';
        resolve(canvas.toDataURL(png ? 'image/png' : 'image/jpeg', 0.88));
      };
      image.src = reader.result;
    };
    reader.readAsDataURL(file);
  });
}

$('#set-avatar-file').addEventListener('change', async (event) => {
  const file = event.target.files && event.target.files[0];
  event.target.value = '';
  if (!file) return;
  try {
    const dataUrl = await shrinkImage(file);
    if (dataUrl.length > 700000) {
      toast('Не удалось уменьшить фото. Выберите другое.');
      return;
    }
    settingsAvatar = dataUrl;
    previewSettingsAvatar();
  } catch (err) {
    toast(err.message);
  }
});

$('#set-avatar-clear').addEventListener('click', () => {
  settingsAvatar = '';
  previewSettingsAvatar();
});

$('#set-save').addEventListener('click', async () => {
  const name = $('#set-name').value.trim();
  const bio = $('#set-bio').value.trim();
  const username = $('#set-username').value.trim();
  const phone = $('#set-phone').value.trim();
  const moodField = document.getElementById('set-mood');
  const mood = moodField ? moodField.value.trim() : (state.user.mood || '');
  if (name.length < 2) return toast('Имя должно быть не короче 2 символов');
  const button = $('#set-save');
  button.disabled = true;
  try {
    const { user } = await api('/api/profile', {
      body: {
        name, bio, avatar: settingsAvatar, avatar_icon: settingsIcon,
        avatar_frame: settingsFrame, vip_frame_gif: settingsFrameGif || '',
        username, phone, mood,
      },
    });
    state.user = user;
    paintAvatar($('#rail-avatar'), user.name, user.id, false, user.avatar || '', user.avatar_icon || '', user.avatar_frame || '', user.vip_frame_gif || '');
    const pf = document.getElementById('pf-avatar');
    if (pf) paintAvatar(pf, user.name, user.id, false, user.avatar || '', user.avatar_icon || '', user.avatar_frame || '', user.vip_frame_gif || '');
    savePrefs();
    applyPrefs();
    closeDialogs();
    toast('Профиль сохранён');
  } catch (err) {
    toast(err.message);
  } finally {
    button.disabled = false;
  }
});

/* --- профиль --- */
function openProfile() {
  const user = state.user;
  if (!user) return;
  paintAvatar($('#prof-avatar'), user.name, user.id, false, user.avatar || '', user.avatar_icon || '', user.avatar_frame || '', user.vip_frame_gif || '');
  $('#prof-name').replaceChildren(nameWithBadge(user.name, user));
  $('#prof-email').textContent = user.email;
  const status = $('#prof-status');
  status.textContent = user.verified ? 'Почта подтверждена' : 'Почта не подтверждена — доступны все функции';
  status.className = 'profile-status' + (user.verified ? ' ok' : '');
  $('#prof-bio').textContent = user.bio || 'Без описания';
  $('#btn-verify').hidden = !!user.verified;
  openDialog('dlg-profile');
}

let viewedPublicUser = null;
function renderPublicProfile(user) {
  if (!user) return;
  paintAvatar($('#public-prof-avatar'), user.name, user.id, false,
    user.avatar || '', user.avatar_icon || '', user.avatar_frame || '', user.vip_frame_gif || '');
  $('#public-prof-name').replaceChildren(nameWithBadge(user.name || 'Пользователь', user));
  $('#public-prof-username').textContent = user.username ? '@' + user.username : '';
  $('#public-prof-presence').textContent = presenceText(user);
  $('#public-prof-bio').textContent = user.bio || 'Описание пока не добавлено';
  const date = user.created_at ? new Intl.DateTimeFormat('ru-RU', { month: 'long', year: 'numeric' })
    .format(new Date(user.created_at)) : '';
  $('#public-prof-date').textContent = date ? 'В ARPI с ' + date : '';
}

async function openPublicProfile(user) {
  if (!user || !Number(user.id)) return;
  if (state.user && Number(user.id) === Number(state.user.id)) {
    openProfileScreen();
    return;
  }
  viewedPublicUser = user;
  renderPublicProfile(user);
  openDialog('dlg-public-profile');
  try {
    const result = await api('/api/users/' + Number(user.id));
    if (viewedPublicUser && Number(viewedPublicUser.id) === Number(user.id)) {
      viewedPublicUser = result.user;
      renderPublicProfile(result.user);
    }
  } catch (err) {
    // Profile basics from the message/list remain visible when details are offline.
  }
}

$('#public-prof-message').addEventListener('click', () => {
  if (!viewedPublicUser) return;
  const id = Number(viewedPublicUser.id);
  viewedPublicUser = null;
  closeDialogs();
  startDm(id);
});

$('#btn-verify').addEventListener('click', async () => {
  try {
    const { demo_code } = await api('/api/verify/start', { body: {} });
    toast('Демо-режим: код подтверждения ' + demo_code);
    const code = await askCode(demo_code);
    if (!code) return;
    const { user } = await api('/api/verify/confirm', { body: { code } });
    state.user = user;
    paintAvatar($('#rail-avatar'), user.name, user.id, false, user.avatar || '', user.avatar_icon || '', user.avatar_frame || '', user.vip_frame_gif || '');
    openProfile();
    toast('Почта подтверждена');
  } catch (err) {
    toast(err.message);
  }
});

function askCode(demo) {
  return new Promise((resolve) => {
    const wrap = el('div', { class: 'dialog-wrap' });
    const dialog = el('div', { class: 'dialog' });
    const input = el('input', { type: 'text', placeholder: ' ', maxlength: '6', inputmode: 'numeric' });
    const field = el('label', { class: 'field' }, input, el('span', { text: 'Код из письма' }));
    const cancel = el('button', { class: 'btn btn-text', type: 'button', text: 'Отмена' });
    const confirm = el('button', { class: 'btn btn-filled', type: 'button', text: 'Подтвердить' });
    dialog.append(
      el('h2', { text: 'Подтверждение почты' }),
      el('p', { class: 'dialog-sub', text: 'Письма в демо-режиме не отправляются. Ваш код: ' + demo }),
      field,
      el('div', { class: 'dialog-actions' }, cancel, confirm),
    );
    wrap.append(dialog);
    document.body.append(wrap);
    setTimeout(() => input.focus(), 60);

    const finish = (value) => { wrap.remove(); resolve(value); };
    cancel.addEventListener('click', () => finish(null));
    confirm.addEventListener('click', () => finish(input.value.trim() || null));
    input.addEventListener('keydown', (event) => {
      if (event.key === 'Enter') finish(input.value.trim() || null);
    });
  });
}

$('#btn-logout').addEventListener('click', logout);

/* ------------------------------------------------------------ ripple */
document.addEventListener('pointerdown', (event) => {
  if (!prefs.animations) return;
  const host = event.target.closest('.btn, .icon-btn, .fab, .rail-item, .item, .send-btn, .user-row, .seg-btn');
  if (!host) return;
  host.classList.add('ripple-host');
  const rect = host.getBoundingClientRect();
  const size = Math.max(rect.width, rect.height) * 2;
  const ripple = document.createElement('span');
  ripple.className = 'ripple';
  ripple.style.width = ripple.style.height = size + 'px';
  ripple.style.left = (event.clientX - rect.left - size / 2) + 'px';
  ripple.style.top = (event.clientY - rect.top - size / 2) + 'px';
  host.append(ripple);
  setTimeout(() => {
    ripple.remove();
    if (!host.querySelector('.ripple, .ripple-dot')) host.classList.remove('ripple-host');
  }, 650);
});

/* ------------------------------------------------------------ запуск */
(async function init() {
  setAuthMode('login');
  try {
    await enterApp();
  } catch (err) {
    state.authShown = true;
    $('#auth').hidden = false;
    $('#app').hidden = true;
  }
})();

/* ============================================================
   Поддержка: локальный ИИ отвечает, затем предлагает почту
   ============================================================ */
const SUPPORT_EMAIL = 'vmihavoron@gmail.com';
let supportBooted = false;

function linkifyText(text) {
  const frag = document.createDocumentFragment();
  const re = /(https?:\/\/[^\s]+|[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,})/g;
  let last = 0;
  let m;
  while ((m = re.exec(text))) {
    if (m.index > last) frag.append(document.createTextNode(text.slice(last, m.index)));
    const isMail = m[1].indexOf('@') >= 0 && m[1].indexOf('http') !== 0;
    frag.append(el('a', {
      href: isMail ? 'mailto:' + m[1] : m[1],
      target: isMail ? null : '_blank',
      rel: 'noopener',
      text: m[1],
    }));
    last = m.index + m[1].length;
  }
  if (last < text.length) frag.append(document.createTextNode(text.slice(last)));
  return frag;
}

function supportAdd(text, who) {
  const log = $('#support-log');
  const row = el('div', { class: 'support-msg ' + who });
  const bubble = el('div', { class: 'support-bubble' });
  bubble.append(linkifyText(String(text || '')));
  row.append(bubble);
  log.append(row);
  log.scrollTop = log.scrollHeight;
  return row;
}

function supportTyping() {
  const log = $('#support-log');
  const row = el('div', { class: 'support-msg bot' },
    el('div', { class: 'support-bubble' },
      el('div', { class: 'support-typing' }, el('i'), el('i'), el('i'))));
  log.append(row);
  log.scrollTop = log.scrollHeight;
  return row;
}

async function supportGreet() {
  const typing = supportTyping();
  try {
    const res = await api('/api/support', { body: { text: '' } });
    typing.remove();
    supportAdd(res.reply, 'bot');
  } catch (err) {
    typing.remove();
    supportAdd('Здравствуйте! Я ИИ-помощник ARPI.\n\nОпишите проблему — отвечу сразу. ' +
      'Если не поможет, напишите на почту ' + SUPPORT_EMAIL + '.', 'bot');
  }
}

function openSupport() {
  openDialog('dlg-support');
  if (!supportBooted) {
    supportBooted = true;
    supportGreet();
  }
  setTimeout(() => {
    const log = $('#support-log');
    if (log) log.scrollTop = log.scrollHeight;
    if (window.innerWidth > 560) $('#support-input').focus();
  }, 120);
}

function supportAutosize(textarea) {
  textarea.style.height = 'auto';
  textarea.style.height = Math.min(96, Math.max(44, textarea.scrollHeight)) + 'px';
}

async function sendSupport() {
  const input = $('#support-input');
  const text = input.value.trim();
  if (!text) return;
  input.value = '';
  supportAutosize(input);
  supportAdd(text, 'user');
  const typing = supportTyping();
  const button = $('#support-send');
  button.disabled = true;
  try {
    const res = await api('/api/support', { body: { text } });
    typing.remove();
    supportAdd(res.reply, 'bot');
  } catch (err) {
    typing.remove();
    supportAdd('Не удалось получить ответ. Проверьте интернет и попробуйте ещё раз.\n\n' +
      'Если не помогло — напишите на почту ' + SUPPORT_EMAIL + '.', 'bot');
  } finally {
    button.disabled = false;
    input.focus();
  }
}

document.getElementById('support-form').addEventListener('submit', (event) => {
  event.preventDefault();
  sendSupport();
});
document.getElementById('support-input').addEventListener('input', (event) => supportAutosize(event.target));
document.getElementById('support-input').addEventListener('keydown', (event) => {
  if (event.key === 'Enter' && !event.shiftKey) {
    event.preventDefault();
    sendSupport();
  }
});
document.getElementById('auth-support').addEventListener('click', openSupport);

/* ============================================================
   Удаление аккаунта (ключ восстановления на сайте не показан)
   ============================================================ */

document.getElementById('delete-confirm').addEventListener('click', async () => {
  const password = document.getElementById('delete-pass').value;
  if (!password) return toast('Введите пароль');
  if (!window.confirm('Удалить аккаунт навсегда? Это действие необратимо.')) return;
  try {
    await api('/api/account/delete', { body: { password } });
    closeDialogs();
    toast('Аккаунт удалён');
    setTimeout(() => location.reload(), 600);
  } catch (err) {
    toast(err.message);
  }
});

/* ============================================================
   Уведомления и звук входящего звонка
   ============================================================ */
function nativeBridge() {
  return window.ArpiNative || null;
}

function notificationPermission() {
  if (nativeBridge()) return 'native';
  if (typeof Notification === 'undefined') return 'unsupported';
  return Notification.permission;
}

async function requestNotifications() {
  const native = nativeBridge();
  if (native && native.requestNotifications) {
    try { native.requestNotifications(); } catch (e) { /* ignore */ }
    prefs.notify = true;
    savePrefs();
    updateNotifySub();
    toast('Уведомления включены');
    return true;
  }
  if (typeof Notification === 'undefined') {
    toast('Звук звонка будет работать и без уведомлений');
    return false;
  }
  let permission = Notification.permission;
  if (permission === 'default') {
    try { permission = await Notification.requestPermission(); } catch (e) { permission = 'denied'; }
  }
  if (permission === 'granted') {
    prefs.notify = true;
    savePrefs();
    updateNotifySub();
    toast('Уведомления включены');
    return true;
  }
  toast('Уведомления запрещены в настройках браузера');
  return false;
}

function notifyUser(title, body, opts) {
  if (!prefs.notify) return;
  const native = nativeBridge();
  if (native && native.notify) {
    try {
      native.notify(String(title || 'ARPI'), String(body || ''));
      return;
    } catch (e) { /* есть веб-вариант */ }
  }
  if (typeof Notification === 'undefined' || Notification.permission !== 'granted') return;
  try {
    const note = new Notification(String(title || 'ARPI'), {
      body: String(body || ''),
      tag: (opts && opts.tag) || 'arpi',
      renotify: true,
      silent: true,
    });
    note.onclick = () => {
      try { window.focus(); note.close(); } catch (e) { /* ignore */ }
    };
  } catch (e) { /* ignore */ }
}

let ringCtx = null;
let ringTimer = null;

function ringBurst() {
  if (!ringCtx) return;
  try {
    const t0 = ringCtx.currentTime;
    const gain = ringCtx.createGain();
    gain.connect(ringCtx.destination);
    gain.gain.setValueAtTime(0.0001, t0);
    gain.gain.exponentialRampToValueAtTime(0.22, t0 + 0.03);
    gain.gain.exponentialRampToValueAtTime(0.0001, t0 + 0.7);
    const tones = [[880, 0], [1174.7, 0.22], [880, 0.44]];
    for (const tone of tones) {
      const osc = ringCtx.createOscillator();
      osc.type = 'sine';
      osc.frequency.value = tone[0];
      osc.connect(gain);
      osc.start(t0 + tone[1]);
      osc.stop(t0 + tone[1] + 0.2);
    }
  } catch (e) { /* ignore */ }
}

function startRingtone(force) {
  if (!prefs.ring && !force) return;
  const native = nativeBridge();
  if (native && native.ring) {
    try { native.ring(); return; } catch (e) { /* веб-звук */ }
  }
  if (ringTimer) return;
  try {
    const Ctx = window.AudioContext || window.webkitAudioContext;
    if (Ctx) {
      if (!ringCtx) ringCtx = new Ctx();
      if (ringCtx.state === 'suspended' && ringCtx.resume) ringCtx.resume();
      ringBurst();
      ringTimer = setInterval(ringBurst, 2100);
    }
  } catch (e) { /* без звука */ }
  if (navigator.vibrate) {
    try { navigator.vibrate([700, 500, 700, 500]); } catch (e) { /* ignore */ }
  }
}

function stopRingtone() {
  const native = nativeBridge();
  if (native && native.stopRing) {
    try { native.stopRing(); } catch (e) { /* ignore */ }
  }
  if (ringTimer) {
    clearInterval(ringTimer);
    ringTimer = null;
  }
  if (navigator.vibrate) {
    try { navigator.vibrate(0); } catch (e) { /* ignore */ }
  }
}

function updateNotifySub() {
  const sub = document.getElementById('pf-notify-sub');
  if (!sub) return;
  const permission = notificationPermission();
  if (!prefs.notify) sub.textContent = 'Выключены';
  else if (permission === 'denied') sub.textContent = 'Запрещены в системе';
  else if (permission === 'granted' || permission === 'native') sub.textContent = 'Звук и вибрация включены';
  else sub.textContent = 'Нажмите, чтобы включить';
}

function openNotify() {
  const status = el('p', { class: 'info-text' });
  const ringState = el('p', { class: 'info-text' });
  const refresh = () => {
    const permission = notificationPermission();
    const labels = {
      granted: 'разрешены',
      native: 'разрешены в приложении',
      denied: 'запрещены в системе',
      unsupported: 'не поддерживаются браузером',
      default: 'ещё не запрошены',
    };
    status.textContent = 'Уведомления: ' + (labels[permission] || 'неизвестно');
    ringState.textContent = 'Звук входящего звонка: ' + (prefs.ring ? 'включён' : 'выключен');
  };
  const enableBtn = el('button', {
    class: 'btn btn-filled', type: 'button', text: 'Разрешить уведомления',
    onclick: () => { requestNotifications().then(refresh); },
  });
  const ringBtn = el('button', {
    class: 'btn btn-tonal', type: 'button', text: 'Звук и вибрация',
    onclick: () => {
      prefs.ring = !prefs.ring;
      savePrefs();
      if (!prefs.ring) stopRingtone();
      refresh();
      updateNotifySub();
      toast(prefs.ring ? 'Звук звонка включён' : 'Звук звонка выключен');
    },
  });
  const testBtn = el('button', {
    class: 'btn btn-text', type: 'button', text: 'Проверить звук',
    onclick: () => {
      startRingtone(true);
      setTimeout(stopRingtone, 2300);
    },
  });
  refresh();
  infoDialog('Уведомления', 'Входящие звонки и сообщения', [
    status,
    ringState,
    el('div', { class: 'notify-actions' }, enableBtn),
    el('div', { class: 'notify-actions' }, ringBtn, testBtn),
    infoText('На iPhone и Android уведомления работают, если приложение установлено на главный экран или открыто как APK.'),
  ]);
}

/* ============================================================
   Звонки: WebRTC + сигнализация через обычные HTTP-запросы
   ============================================================ */
let callSession = null;
let callWatchTimer = null;
let callPollTimer = null;

function setCallStatus(text) {
  const node = document.getElementById('call-status');
  if (node) node.textContent = text;
}

function startCallWatch() {
  if (callWatchTimer) return;
  callWatchTimer = setInterval(checkActiveCall, 3000);
}

function stopCallWatch() {
  if (callWatchTimer) {
    clearInterval(callWatchTimer);
    callWatchTimer = null;
  }
}

function showCallScreen(session, status) {
  const peer = session.peer || {};
  paintAvatar(document.getElementById('call-avatar'), peer.name || 'ARPI', peer.id || 0, false, peer.avatar || '', peer.avatar_icon || '', peer.avatar_frame || '', peer.vip_frame_gif || '');
  document.getElementById('call-name').textContent = peer.name || 'Собеседник';
  setCallStatus(status);
  const screen = document.getElementById('call-screen');
  screen.classList.toggle('is-video', !!session.video);
  const cam = document.getElementById('call-cam');
  if (cam) {
    cam.hidden = !session.video;
    cam.classList.remove('is-off');
  }
  const mic = document.getElementById('call-mic');
  if (mic) mic.classList.remove('is-off');
  document.getElementById('call-hint').textContent = session.video
    ? 'Видео и звук идут напрямую между устройствами'
    : 'Звук идёт напрямую между устройствами';
  document.getElementById('call-accept').hidden = !(session.role === 'callee' && session.state === 'ringing');
  screen.hidden = false;
}

function startRelay(session) {
  if (!session || session.relay || !session.id) return;
  session.relay = true;
  const callId = session.id;
  const stream = session.localStream;
  const mimeOk = window.MediaRecorder && MediaRecorder.isTypeSupported
    && MediaRecorder.isTypeSupported('audio/webm;codecs=opus');
  let stopped = false;

  const sendBlob = (blob) => {
    if (!blob || blob.size < 200 || blob.size > 280000) return;
    const reader = new FileReader();
    reader.onloadend = () => {
      const raw = String(reader.result || '');
      const base64 = raw.indexOf(',') >= 0 ? raw.split(',')[1] : raw;
      if (!base64) return;
      api('/api/calls/' + callId + '/relay', { body: { data: base64 } }).catch(() => {});
    };
    reader.readAsDataURL(blob);
  };

  if (stream && window.MediaRecorder) {
    const cycle = () => {
      if (stopped || !callSession || callSession.id !== callId) return;
      let recorder;
      try {
        recorder = mimeOk
          ? new MediaRecorder(stream, { mimeType: 'audio/webm;codecs=opus' })
          : new MediaRecorder(stream);
      } catch (e) {
        return;
      }
      const parts = [];
      recorder.ondataavailable = (event) => {
        if (event.data && event.data.size) parts.push(event.data);
      };
      recorder.onstop = () => {
        if (parts.length) sendBlob(new Blob(parts, { type: 'audio/webm' }));
        if (!stopped) setTimeout(cycle, 80);
      };
      try { recorder.start(); } catch (e) { return; }
      setTimeout(() => { try { recorder.stop(); } catch (e) { /* ignore */ } }, 950);
    };
    cycle();
  }

  let cursor = 0;
  const pending = [];
  let playing = false;
  const player = document.createElement('audio');
  player.autoplay = true;
  player.playsInline = true;
  player.style.display = 'none';
  document.body.append(player);
  session.relayAudio = player;

  const playNext = () => {
    if (playing) return;
    const next = pending.shift();
    if (!next) return;
    let url = '';
    try {
      const bytes = atob(next.data);
      const arr = new Uint8Array(bytes.length);
      for (let i = 0; i < bytes.length; i++) arr[i] = bytes.charCodeAt(i);
      url = URL.createObjectURL(new Blob([arr], { type: 'audio/webm' }));
      player.src = url;
      playing = true;
      player.play().catch(() => {});
    } catch (e) {
      return;
    }
    const done = () => {
      playing = false;
      player.onended = null;
      player.onerror = null;
      if (url) URL.revokeObjectURL(url);
      playNext();
    };
    player.onended = done;
    player.onerror = done;
  };

  session.relayTimer = setInterval(async () => {
    if (!callSession || callSession.id !== callId) return;
    try {
      const res = await api('/api/calls/' + callId + '/relay?after=' + cursor);
      cursor = res.last || cursor;
      for (const chunk of res.chunks || []) pending.push(chunk);
      if (pending.length > 24) pending.splice(0, pending.length - 24);
      if (pending.length) playNext();
    } catch (e) { /* сеть */ }
  }, 800);

  session.relayStop = () => {
    stopped = true;
    if (session.relayTimer) { clearInterval(session.relayTimer); session.relayTimer = null; }
    try { player.pause(); player.src = ''; } catch (e) { /* ignore */ }
  };

  setCallStatus('На связи · через сервер (без VPN)');
  const hint = document.getElementById('call-hint');
  if (hint) hint.textContent = 'Звук идёт через сервер ARPI — VPN не нужен';
}

function cleanupCall() {
  const session = callSession;
  stopRingtone();
  if (session) {
    if (session.ringTimeout) clearTimeout(session.ringTimeout);
    if (session.relayStop) { try { session.relayStop(); } catch (e) { /* ignore */ } }
    if (session.relayTimer) clearInterval(session.relayTimer);
    if (session.relayAudio) {
      try { session.relayAudio.src = ''; session.relayAudio.remove(); } catch (e) { /* ignore */ }
    }
    try { if (session.pc) session.pc.close(); } catch (e) { /* ignore */ }
    try {
      if (session.localStream) session.localStream.getTracks().forEach((t) => t.stop());
    } catch (e) { /* ignore */ }
    try {
      if (session.audio) {
        session.audio.srcObject = null;
        session.audio.remove();
      }
    } catch (e) { /* ignore */ }
  }
  callSession = null;
  if (callPollTimer) {
    clearInterval(callPollTimer);
    callPollTimer = null;
  }
  const screen = document.getElementById('call-screen');
  if (screen) {
    screen.hidden = true;
    screen.classList.remove('is-video');
  }
  const remote = document.getElementById('call-remote');
  if (remote) {
    try { remote.srcObject = null; } catch (e) { /* ignore */ }
    remote.hidden = true;
  }
  const local = document.getElementById('call-local');
  if (local) {
    try { local.srcObject = null; } catch (e) { /* ignore */ }
    local.hidden = true;
  }
  const accept = document.getElementById('call-accept');
  if (accept) accept.hidden = true;
}

async function callPrepareMedia(session) {
  if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) {
    throw new Error('Микрофон недоступен');
  }
  const constraints = {
    audio: { echoCancellation: true, noiseSuppression: true, autoGainControl: true },
    video: session.video
      ? { width: { ideal: 1280 }, height: { ideal: 720 }, facingMode: 'user' }
      : false,
  };
  const stream = await navigator.mediaDevices.getUserMedia(constraints);
  session.localStream = stream;
  session.videoOn = session.video && stream.getVideoTracks().length > 0;
  if (session.video) {
    const local = document.getElementById('call-local');
    if (local && session.videoOn) {
      local.srcObject = stream;
      local.hidden = false;
      local.play().catch(() => {});
    }
  }

  const pc = window.RTCPeerConnection ? new RTCPeerConnection({
    iceServers: [
      { urls: 'stun:stun.l.google.com:19302' },
      { urls: 'stun:stun1.l.google.com:19302' },
      { urls: 'stun:stun2.l.google.com:19302' },
    ],
  }) : null;
  session.pc = pc;
  if (!pc) return;
  stream.getTracks().forEach((track) => pc.addTrack(track, stream));

  const remote = document.getElementById('call-remote');
  const audio = document.createElement('audio');
  audio.autoplay = true;
  audio.playsInline = true;
  audio.style.display = 'none';
  document.body.append(audio);
  session.audio = audio;

  pc.ontrack = (event) => {
    session.gotRemote = true;
    const incoming = event.streams[0];
    const hasVideo = event.track && event.track.kind === 'video';
    if (remote) {
      remote.srcObject = incoming;
      if (hasVideo) {
        remote.hidden = false;
        remote.classList.add('has-video');
        document.getElementById('call-screen').classList.add('is-video');
      }
      remote.play().catch(() => {});
    }
    audio.srcObject = incoming;
    audio.play().catch(() => {});
  };
  pc.onicecandidate = (event) => {
    if (event.candidate) callSignal({ type: 'ice', candidate: event.candidate });
  };
  pc.onconnectionstatechange = () => {
    if (pc.connectionState === 'connected') {
      session.connected = true;
      setCallStatus('На связи');
    } else if (pc.connectionState === 'failed') {
      toast('Связь прервалась');
      hangupCall();
    }
  };
}

async function callSignal(payload) {
  const session = callSession;
  if (!session || !session.id) return;
  try {
    await api('/api/calls/' + session.id + '/signal', { body: { payload } });
  } catch (e) { /* следующий сигнал */ }
}

async function applyCallSignal(payload) {
  const session = callSession;
  if (!session || !session.pc || !payload || !payload.type) return;
  const pc = session.pc;
  try {
    if (payload.type === 'offer') {
      await pc.setRemoteDescription(new RTCSessionDescription(payload.sdp));
      session.remoteSet = true;
      for (const candidate of session.pendingIce) {
        try { await pc.addIceCandidate(new RTCIceCandidate(candidate)); } catch (e) { /* ignore */ }
      }
      session.pendingIce = [];
      const answer = await pc.createAnswer();
      await pc.setLocalDescription(answer);
      await callSignal({ type: 'answer', sdp: pc.localDescription });
    } else if (payload.type === 'answer') {
      if (pc.signalingState !== 'have-local-offer') return;
      await pc.setRemoteDescription(new RTCSessionDescription(payload.sdp));
      session.remoteSet = true;
      for (const candidate of session.pendingIce) {
        try { await pc.addIceCandidate(new RTCIceCandidate(candidate)); } catch (e) { /* ignore */ }
      }
      session.pendingIce = [];
    } else if (payload.type === 'ice') {
      if (!session.remoteSet) session.pendingIce.push(payload.candidate);
      else await pc.addIceCandidate(new RTCIceCandidate(payload.candidate));
    }
  } catch (e) { /* пропускаем битый сигнал */ }
}

function startCallPolling() {
  if (callPollTimer) return;
  callPollTimer = setInterval(async () => {
    const session = callSession;
    if (!session) {
      clearInterval(callPollTimer);
      callPollTimer = null;
      return;
    }
    let res;
    try {
      res = await api('/api/calls/' + session.id + '/signals?after=' + session.after);
    } catch (e) {
      return;
    }
    for (const item of res.signals || []) {
      session.after = Math.max(session.after, item.id);
      await applyCallSignal(item.payload);
    }
    if (res.state === 'active') session.state = 'active';
    if (session.state === 'active') {
      if (!session.activeSince) session.activeSince = Date.now();
      if (!session.gotRemote && !session.relay && Date.now() - session.activeSince > 6500) {
        startRelay(session);
      }
    }
    if (res.state === 'ended') {
      toast('Звонок завершён');
      cleanupCall();
    } else if (res.state === 'declined') {
      toast('Собеседник отклонил звонок');
      cleanupCall();
    }
  }, 1200);
}

async function startCall(video = false) {
  if (!state.active || state.active.kind !== 'dm') {
    return toast('Звонки доступны в личных чатах');
  }
  if (state.active.data.self) {
    return toast('Нельзя позвонить самому себе');
  }
  return startCallWithUser(state.active.data.peer, video);
}

async function startCallWithUser(peer, video = false) {
  if (!peer || !peer.id) return;
  if (callSession) return toast('Вы уже в звонке');
  if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) {
    return toast('Это устройство не поддерживает звонки');
  }
  callSession = {
    id: 0, role: 'caller', peer, state: 'ringing', pc: null, video: !!video,
    videoOn: false, localStream: null, audio: null, after: 0, remoteSet: false,
    pendingIce: [], connected: false,
  };
  showCallScreen(callSession, video ? 'Видеозвонок…' : 'Звоним…');
  callSession.ringTimeout = setTimeout(() => {
    const current = callSession;
    if (current && current.role === 'caller' && current.state === 'ringing' && !current.connected) {
      toast('Нет ответа');
      hangupCall();
    }
  }, 60000);
  try {
    await callPrepareMedia(callSession);
  } catch (err) {
    cleanupCall();
    return toast(video
      ? 'Не удалось включить камеру. Разрешите доступ к камере и микрофону.'
      : 'Не удалось включить микрофон. Разрешите доступ к нему.');
  }
  try {
    const res = await api('/api/calls', { body: { user_id: peer.id, video: !!video } });
    callSession.id = res.call.id;
    callSession.state = res.call.state;
    const pc = callSession.pc;
    if (!pc) {
      startRelay(callSession);
      startCallPolling();
      return;
    }
    const offer = await pc.createOffer();
    await pc.setLocalDescription(offer);
    await callSignal({ type: 'offer', sdp: pc.localDescription });
    startCallPolling();
  } catch (err) {
    cleanupCall();
    toast(err.message || 'Не удалось позвонить');
  }
}

function showIncomingCall(call) {
  callSession = {
    id: call.id, role: 'callee', peer: call.peer, state: 'ringing',
    pc: null, video: !!call.video, videoOn: false, localStream: null, audio: null,
    after: 0, remoteSet: false, pendingIce: [], connected: false,
  };
  showCallScreen(callSession, call.video ? 'Входящий видеозвонок…' : 'Входящий звонок…');
  startRingtone();
  const peerName = (call.peer && call.peer.name) || 'Собеседник';
  notifyUser('Входящий звонок', peerName + (call.video ? ' звонит по видео' : ' звонит вам'), { tag: 'arpi-call-' + call.id });
  callSession.ringTimeout = setTimeout(() => {
    const current = callSession;
    if (current && current.id === call.id && current.state === 'ringing') {
      toast('Пропущенный звонок');
      hangupCall();
    }
  }, 60000);
}

async function acceptCall() {
  const session = callSession;
  if (!session) return;
  stopRingtone();
  if (session.ringTimeout) { clearTimeout(session.ringTimeout); session.ringTimeout = null; }
  document.getElementById('call-accept').hidden = true;
  setCallStatus('Соединяем…');
  try {
    await callPrepareMedia(session);
    await api('/api/calls/' + session.id + '/answer', { body: { accept: true } });
    session.state = 'active';
    startCallPolling();
  } catch (err) {
    toast(session.video
      ? 'Не удалось включить камеру. Разрешите доступ.'
      : 'Не удалось включить микрофон');
    hangupCall();
  }
}

async function hangupCall() {
  const session = callSession;
  if (!session) return;
  if (session.id) {
    try {
      if (session.role === 'callee' && session.state === 'ringing') {
        await api('/api/calls/' + session.id + '/answer', { body: { accept: false } });
      } else {
        await api('/api/calls/' + session.id + '/end', { body: {} });
      }
    } catch (e) { /* ignore */ }
  }
  cleanupCall();
}

async function checkActiveCall() {
  if (!state.user) return;
  let res;
  try {
    res = await api('/api/calls/active');
  } catch (e) {
    return;
  }
  const call = res.call;
  if (!call) {
    // Пока идёт создание звонка, id ещё 0 — не сбрасываем его.
    if (callSession && callSession.id) {
      cleanupCall();
      toast('Звонок завершён');
    }
    return;
  }
  if (!callSession) {
    if (call.role === 'callee' && call.state === 'ringing') showIncomingCall(call);
    return;
  }
  if (!callSession.id || call.id !== callSession.id) return;
  callSession.state = call.state;
  if (call.state === 'ringing') {
    if (callSession.role === 'caller') setCallStatus(call.video ? 'Видеозвонок…' : 'Звоним…');
    return;
  }
  if (callSession.ringTimeout) {
    clearTimeout(callSession.ringTimeout);
    callSession.ringTimeout = null;
  }
  if (call.state === 'active' && !callSession.connected) setCallStatus(callSession.role === 'callee' ? 'На связи' : 'Соединяем…');
  if (call.state === 'ended') {
    toast('Звонок завершён');
    cleanupCall();
  } else if (call.state === 'declined') {
    toast('Собеседник отклонил звонок');
    cleanupCall();
  }
}

document.getElementById('call-hangup').addEventListener('click', hangupCall);
document.getElementById('call-accept').addEventListener('click', acceptCall);

document.getElementById('call-mic').addEventListener('click', () => {
  const session = callSession;
  if (!session || !session.localStream) return;
  const tracks = session.localStream.getAudioTracks();
  if (!tracks.length) return;
  const on = !tracks[0].enabled;
  tracks.forEach((t) => { t.enabled = on; });
  document.getElementById('call-mic').classList.toggle('is-off', !on);
  toast(on ? 'Микрофон включён' : 'Микрофон выключен');
});

document.getElementById('call-cam').addEventListener('click', () => {
  const session = callSession;
  if (!session || !session.video) return;
  const tracks = session.localStream ? session.localStream.getVideoTracks() : [];
  if (!tracks.length) return toast('Камера недоступна');
  const on = !tracks[0].enabled;
  tracks.forEach((t) => { t.enabled = on; });
  session.videoOn = on;
  document.getElementById('call-cam').classList.toggle('is-off', !on);
  const local = document.getElementById('call-local');
  if (local) local.hidden = !on;
  toast(on ? 'Камера включена' : 'Камера выключена');
});


/* ------------------------------------------------------------ Shorts */
const SHORTS_MUTED_KEY = 'arpi.shorts.muted.v1';

function shortsStoredMuted() {
  try {
    const raw = localStorage.getItem(SHORTS_MUTED_KEY);
    if (raw === null) return true;
    return raw !== '0';
  } catch (e) {
    return true;
  }
}

const shortsState = {
  items: [],
  pending: null,
  commentsFor: null,
  uploading: false,
  observer: null,
  muted: shortsStoredMuted(),
  focusId: 0,
  previewMuted: true,
};

function updateShortsSoundUi() {
  const muted = !!shortsState.muted;
  const btn = document.getElementById('shorts-sound');
  if (btn) {
    btn.replaceChildren(svgIcon(muted ? 'i-volume-off' : 'i-volume'));
    btn.title = muted ? 'Включить звук' : 'Выключить звук';
    btn.setAttribute('aria-label', muted ? 'Включить звук' : 'Выключить звук');
    btn.classList.toggle('is-on', !muted);
  }
  document.querySelectorAll('#shorts-feed video').forEach((v) => {
    v.muted = muted;
  });
  const previewSound = document.getElementById('short-preview-sound');
  if (previewSound) {
    const pMuted = !!shortsState.previewMuted;
    previewSound.replaceChildren(svgIcon(pMuted ? 'i-volume-off' : 'i-volume'));
    previewSound.title = pMuted ? 'Включить звук' : 'Выключить звук';
    previewSound.setAttribute('aria-label', pMuted ? 'Включить звук' : 'Выключить звук');
    previewSound.classList.toggle('is-on', !pMuted);
  }
}

function setShortsMuted(muted) {
  shortsState.muted = !!muted;
  try { localStorage.setItem(SHORTS_MUTED_KEY, shortsState.muted ? '1' : '0'); } catch (e) { /* ignore */ }
  updateShortsSoundUi();
  toast(shortsState.muted ? 'Звук выключен' : 'Звук включён');
}

function openShorts() {
  const screen = document.getElementById('shorts-screen');
  if (!screen) return;
  screen.hidden = false;
  document.body.classList.add('shorts-open');
  updateShortsSoundUi();
  pushHistoryState();
  loadShorts();
}

function closeShorts() {
  const screen = document.getElementById('shorts-screen');
  if (!screen || screen.hidden) return false;
  closeShortsComments();
  document.querySelectorAll('#shorts-feed video').forEach((v) => {
    try { v.pause(); } catch (e) { /* ignore */ }
  });
  screen.hidden = true;
  document.body.classList.remove('shorts-open');
  return true;
}

async function loadShorts() {
  const feed = document.getElementById('shorts-feed');
  if (!feed) return;
  try {
    const res = await api('/api/shorts');
    shortsState.items = res.shorts || [];
    renderShorts();
  } catch (err) {
    toast(err.message);
  }
}

function renderShorts() {
  const feed = document.getElementById('shorts-feed');
  const empty = document.getElementById('shorts-empty');
  if (!feed) return;
  feed.replaceChildren();
  const items = shortsState.items || [];
  if (empty) empty.hidden = items.length > 0;
  if (!items.length) return;

  for (const item of items) {
    const slide = el('div', { class: 'shorts-slide', 'data-id': item.id });
    const video = el('video', {
      playsinline: '',
      loop: '',
      muted: '',
      preload: 'metadata',
    });
    video.muted = !!shortsState.muted;
    video.loop = true;
    video.playsInline = true;
    if (item.has_poster) video.poster = '/api/shorts/' + item.id + '/poster?v=26';
    video.src = '/api/shorts/' + item.id + '/video?v=26';
    video.addEventListener('click', () => {
      if (video.muted) {
        setShortsMuted(false);
        video.play().catch(() => {});
        return;
      }
      if (video.paused) {
        video.play().catch(() => {});
        slide.classList.remove('is-paused');
      } else {
        video.pause();
        slide.classList.add('is-paused');
      }
    });
    video.addEventListener('pause', () => {
      if (document.body.classList.contains('shorts-open')) slide.classList.add('is-paused');
    });
    video.addEventListener('play', () => slide.classList.remove('is-paused'));
    slide.append(video, el('div', { class: 'shorts-shade' }));

    const playBtn = el('button', { class: 'shorts-play', type: 'button', 'aria-label': 'Смотреть' },
      el('span', {}, svgIcon('i-play')));
    playBtn.addEventListener('click', (event) => {
      event.stopPropagation();
      video.play().catch(() => {});
    });
    slide.append(playBtn);

    const author = el('div', { class: 'shorts-author' });
    const av = el('span', { class: 'avatar avatar-sm' });
    paintAvatar(av, item.user.name, item.user.id, false,
      item.user.avatar || '', item.user.avatar_icon || '', item.user.avatar_frame || '', item.user.vip_frame_gif || '');
    enableAvatarProfile(av, item.user);
    author.append(av, el('div', { class: 'shorts-author-info' },
      nameWithBadge(item.user.name, item.user),
      el('small', { text: walletDate(item.created_at) })));

    const meta = el('div', { class: 'shorts-meta' }, author);
    if (item.caption) meta.append(el('div', { class: 'shorts-caption', text: item.caption }));
    meta.append(el('small', { class: 'shorts-views', text: (item.views || 0) + ' просмотров' }));
    if (item.is_mine && item.audience && item.audience !== 'public') {
      meta.append(el('span', {
        class: 'shorts-audience',
        text: item.audience === 'private' ? '🔒 Только я' : '👥 Мои контакты',
      }));
    }
    slide.append(meta);

    const likeBtn = el('button', {
      class: 'shorts-act' + (item.liked ? ' is-liked' : ''),
      type: 'button',
      'aria-label': 'Нравится',
    }, svgIcon('i-heart'),
       el('span', { text: String(item.likes || 0) }));
    likeBtn.addEventListener('click', async (event) => {
      event.stopPropagation();
      try {
        const res = await api('/api/shorts/' + item.id + '/like', { body: {} });
        item.liked = !!res.liked;
        item.likes = res.likes || 0;
        likeBtn.classList.toggle('is-liked', item.liked);
        likeBtn.querySelector('span').textContent = String(item.likes);
        if (item.liked) toast('Понравилось');
      } catch (err) {
        toast(err.message);
      }
    });

    const commentsBtn = el('button', {
      class: 'shorts-act', type: 'button', 'aria-label': 'Комментарии', 'data-act': 'comments',
    }, svgIcon('i-comment'),
       el('span', { text: String(item.comments || 0) }));
    commentsBtn.addEventListener('click', (event) => {
      event.stopPropagation();
      openShortsComments(item);
    });

    const shareBtn = el('button', {
      class: 'shorts-act', type: 'button', 'aria-label': 'Поделиться',
    }, svgIcon('i-share'),
       el('span', { text: 'Поделиться' }));
    shareBtn.addEventListener('click', (event) => {
      event.stopPropagation();
      openShortShare(item);
    });

    const side = el('div', { class: 'shorts-side' }, likeBtn, commentsBtn, shareBtn);
    if (item.can_delete) {
      const del = el('button', {
        class: 'shorts-act shorts-act-del', type: 'button', 'aria-label': 'Удалить',
      }, svgIcon('i-trash'),
         el('span', { text: 'Удалить' }));
      del.addEventListener('click', async (event) => {
        event.stopPropagation();
        deleteShort(item);
      });
      side.append(del);
    }
    slide.append(side);
    feed.append(slide);
  }

  if (shortsState.observer) shortsState.observer.disconnect();
  shortsState.observer = new IntersectionObserver((entries) => {
    for (const entry of entries) {
      const slide = entry.target;
      const video = slide.querySelector('video');
      if (!video) continue;
      if (entry.isIntersecting && entry.intersectionRatio >= 0.6) {
        video.play().catch(() => {});
        if (!slide.dataset.viewed) {
          slide.dataset.viewed = '1';
          const id = slide.dataset.id;
          api('/api/shorts/' + id + '/view', { body: {} }).catch(() => {});
        }
      } else {
        video.pause();
      }
    }
  }, { root: feed, threshold: [0.35, 0.6, 0.9] });
  feed.querySelectorAll('.shorts-slide').forEach((slide) => shortsState.observer.observe(slide));
  updateShortsSoundUi();
  if (shortsState.focusId) {
    const focusId = String(shortsState.focusId);
    shortsState.focusId = 0;
    setTimeout(() => {
      const target = feed.querySelector('.shorts-slide[data-id="' + focusId + '"]');
      if (target) target.scrollIntoView({ block: 'start' });
      else toast('Видео недоступно или скрыто');
    }, 60);
  }
}

async function deleteShort(item) {
  if (!confirm('Удалить это видео?')) return;
  try {
    const res = await api('/api/shorts/' + item.id, { method: 'DELETE' });
    shortsState.items = res.shorts || [];
    renderShorts();
    toast('Видео удалено');
  } catch (err) {
    toast(err.message);
  }
}

function openShortsComments(item) {
  const sheet = document.getElementById('shorts-sheet');
  if (!sheet) return;
  shortsState.commentsFor = item;
  sheet.hidden = false;
  const list = document.getElementById('shorts-comments-list');
  if (list) list.replaceChildren(el('p', { class: 'gift-empty', text: 'Загружаем…' }));
  loadShortsComments();
}

function closeShortsComments() {
  const sheet = document.getElementById('shorts-sheet');
  if (sheet) sheet.hidden = true;
  shortsState.commentsFor = null;
}

async function loadShortsComments() {
  const item = shortsState.commentsFor;
  const list = document.getElementById('shorts-comments-list');
  if (!item || !list) return;
  try {
    const res = await api('/api/shorts/' + item.id + '/comments');
    list.replaceChildren();
    if (!res.comments.length) {
      list.append(el('p', { class: 'gift-empty', text: 'Комментариев пока нет. Напишите первым!' }));
      return;
    }
    for (const c of res.comments) {
      const av = el('span', { class: 'avatar avatar-sm' });
      paintAvatar(av, c.user.name, c.user.id, false,
        c.user.avatar || '', c.user.avatar_icon || '', c.user.avatar_frame || '', c.user.vip_frame_gif || '');
      enableAvatarProfile(av, c.user);
      const body = el('div', { class: 'shorts-comment-body' },
        nameWithBadge(c.user.name, c.user),
        el('p', { text: c.text }),
        el('small', { text: walletDate(c.created_at) }));
      const row = el('div', { class: 'shorts-comment' }, av, body);
      if (c.can_delete) {
        const del = el('button', {
          class: 'shorts-comment-del', type: 'button',
          title: 'Удалить комментарий', 'aria-label': 'Удалить комментарий',
        }, svgIcon('i-trash'));
        del.addEventListener('click', () => deleteShortComment(item, c));
        row.append(del);
      }
      list.append(row);
    }
  } catch (err) {
    if (list) list.replaceChildren(el('p', { class: 'gift-empty', text: err.message }));
  }
}

async function deleteShortComment(item, comment) {
  if (!item || !comment || !comment.can_delete) return;
  if (!confirm('Удалить этот комментарий?')) return;
  try {
    const res = await api('/api/shorts/' + item.id + '/comments/' + comment.id, { method: 'DELETE' });
    item.comments = res.comments !== undefined ? Number(res.comments) : Math.max(0, (item.comments || 1) - 1);
    const slide = document.querySelector('#shorts-feed .shorts-slide[data-id="' + item.id + '"]');
    const commentBtn = slide && slide.querySelector('[data-act="comments"]');
    const label = commentBtn && commentBtn.querySelector('span');
    if (label) label.textContent = String(item.comments || 0);
    if (shortsState.commentsFor && shortsState.commentsFor.id === item.id) loadShortsComments();
    toast('Комментарий удалён');
  } catch (err) {
    toast(err.message);
  }
}

async function sendShortsComment() {
  const input = document.getElementById('shorts-comment-input');
  const item = shortsState.commentsFor;
  if (!input || !item) return;
  const text = input.value.trim();
  if (!text) return;
  try {
    await api('/api/shorts/' + item.id + '/comments', { body: { text } });
    input.value = '';
    item.comments = (item.comments || 0) + 1;
    loadShortsComments();
  } catch (err) {
    toast(err.message);
  }
}

function shortLink(item) {
  return location.origin + '/#short-' + item.id;
}

function shortShareText(item) {
  const who = item && item.user && item.user.name ? item.user.name : 'ARPI';
  const caption = item && item.caption ? ': ' + item.caption : '';
  return '🎬 Shorts от ' + who + caption + '\n' + shortLink(item);
}

function openShortShare(item) {
  const box = el('div', { class: 'short-share-list' });
  box.append(
    el('button', {
      class: 'btn btn-filled pf-sheet-btn', type: 'button',
      onclick: () => openShortSendPicker(item),
    }, svgIcon('i-send'), el('span', { text: 'Отправить другу' })),
  );
  if (!item.audience || item.audience === 'public') {
    box.append(el('button', {
      class: 'btn btn-tonal pf-sheet-btn', type: 'button',
      onclick: () => repostShort(item),
    }, svgIcon('i-share'), el('span', { text: 'Репост в ленту' })));
  }
  box.append(
    el('button', {
      class: 'btn btn-tonal pf-sheet-btn', type: 'button',
      onclick: () => saveShort(item),
    }, svgIcon('i-download'), el('span', { text: 'Сохранить видео' })),
    el('button', {
      class: 'btn btn-tonal pf-sheet-btn', type: 'button',
      onclick: () => shareShortLink(item),
    }, svgIcon('i-share'), el('span', { text: 'Поделиться ссылкой' })),
    el('button', {
      class: 'btn btn-text pf-sheet-btn', type: 'button',
      onclick: () => copyShortLink(item),
    }, svgIcon('i-send'), el('span', { text: 'Скопировать ссылку' })),
  );
  infoDialog('Поделиться видео', item.caption || 'Shorts ARPI', [box]);
}

function openShortSendPicker(item) {
  const box = el('div', { class: 'short-share-list' });
  const myId = state.user && state.user.id;
  const dms = (state.dms || []).filter((d) => d && d.peer && d.peer.id && d.peer.id !== myId && !d.self);
  if (!dms.length) {
    box.append(infoText('Пока нет личных чатов. Напишите пользователю в разделе «Чаты», и он появится здесь.'));
    infoDialog('Отправить другу', 'Выберите получателя', [box]);
    return;
  }
  dms.sort((a, b) => {
    const at = a.last ? a.last.created_at : a.created_at;
    const bt = b.last ? b.last.created_at : b.created_at;
    return (bt || 0) - (at || 0);
  });
  for (const dm of dms.slice(0, 80)) {
    const av = el('span', { class: 'avatar avatar-sm' });
    paintAvatar(av, dm.peer.name, dm.peer.id, false,
      dm.peer.avatar || '', dm.peer.avatar_icon || '', dm.peer.avatar_frame || '', dm.peer.vip_frame_gif || '');
    const row = el('button', { class: 'short-share-contact', type: 'button' },
      av,
      el('div', {},
        el('b', { text: dm.peer.name || 'Пользователь' }),
        el('small', { text: dm.last && dm.last.text ? dm.last.text.slice(0, 60) : 'Личный чат' })));
    row.addEventListener('click', () => sendShortToDm(item, dm));
    box.append(row);
  }
  infoDialog('Отправить другу', 'Видео придёт сообщением со ссылкой', [box]);
}

async function sendShortToDm(item, dm) {
  if (!item || !dm || !dm.peer) return;
  try {
    const res = await api('/api/dm', { body: { user_id: dm.peer.id } });
    const fresh = (res && res.dm) || dm;
    await api('/api/dm/' + fresh.id + '/messages', { body: { text: shortShareText(item) } });
    closeDialogs();
    toast('Видео отправлено: ' + (dm.peer.name || 'другу'));
  } catch (err) {
    toast(err.message);
  }
}

async function repostShort(item) {
  if (!item) return;
  try {
    const res = await api('/api/shorts/' + item.id + '/repost', { body: { text: item.caption || '' } });
    if (res.post) {
      state.posts = state.posts || [];
      if (!state.posts.some((p) => p.id === res.post.id)) state.posts.unshift(res.post);
      if (state.view === 'home') renderList(true);
    }
    closeDialogs();
    toast('Репост опубликован в ленте');
  } catch (err) {
    toast(err.message);
  }
}

function saveShort(item) {
  if (!item) return;
  try {
    const a = document.createElement('a');
    a.href = '/api/shorts/' + item.id + '/video?download=1';
    a.download = 'ARPI-shorts-' + item.id + '.mp4';
    a.rel = 'noopener';
    document.body.append(a);
    a.click();
    a.remove();
    toast('Видео сохраняется…');
  } catch (err) {
    toast('Не удалось сохранить видео');
  }
}

async function copyShortLink(item) {
  const link = shortLink(item);
  try {
    await navigator.clipboard.writeText(link);
    toast('Ссылка скопирована');
  } catch (err) {
    toast(link);
  }
}

async function shareShortLink(item) {
  const link = shortLink(item);
  if (navigator.share) {
    try {
      await navigator.share({ title: 'ARPI Shorts', text: 'Видео в ARPI', url: link });
      return;
    } catch (err) { /* пользователь закрыл окно */ }
  }
  copyShortLink(item);
}

function openShortsById(id) {
  const num = Number(id) || 0;
  if (!num) return;
  shortsState.focusId = num;
  const screen = document.getElementById('shorts-screen');
  if (screen && !screen.hidden) loadShorts();
  else openShorts();
}

function pickShortVideo() {
  const input = document.getElementById('shorts-file');
  if (input) input.click();
}

function shortProgress(percent, text) {
  const box = document.getElementById('shorts-progress');
  const fill = document.getElementById('shorts-progress-fill');
  const label = document.getElementById('shorts-progress-text');
  if (!box) return;
  if (percent === null) {
    box.hidden = true;
    return;
  }
  box.hidden = false;
  if (fill) fill.style.width = Math.max(0, Math.min(100, percent)) + '%';
  if (label && text) label.textContent = text;
}

function readFileDataUrl(file, onProgress) {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onprogress = (event) => {
      if (event.lengthComputable && onProgress) {
        onProgress(Math.round((event.loaded / event.total) * 55));
      }
    };
    reader.onload = () => resolve(String(reader.result || ''));
    reader.onerror = () => reject(new Error('Не удалось прочитать видео'));
    reader.readAsDataURL(file);
  });
}

function makeShortPoster(url) {
  return new Promise((resolve) => {
    const video = document.createElement('video');
    video.preload = 'auto';
    video.muted = true;
    video.playsInline = true;
    video.src = url;
    const done = (value) => resolve(value || '');
    video.onloadedmetadata = () => {
      const t = Math.min(0.4, (video.duration || 1) / 3);
      try { video.currentTime = t; } catch (e) { done(''); }
    };
    video.onseeked = () => {
      try {
        const width = 480;
        const ratio = (video.videoHeight || 9) / (video.videoWidth || 16);
        const canvas = document.createElement('canvas');
        canvas.width = width;
        canvas.height = Math.max(1, Math.round(width * ratio));
        canvas.getContext('2d').drawImage(video, 0, 0, canvas.width, canvas.height);
        done(canvas.toDataURL('image/jpeg', 0.72));
      } catch (e) {
        done('');
      }
    };
    video.onerror = () => done('');
    setTimeout(() => done(''), 6000);
  });
}

async function handleShortFile(file) {
  if (!file) return;
  if (!/^video\//.test(file.type || '')) return toast('Выберите видеофайл');
  if (file.size > 6.5 * 1024 * 1024) {
    return toast('Видео больше 6,5 МБ. Сожмите его или запишите короче.');
  }
  shortProgress(2, 'Готовим видео…');
  try {
    const objectUrl = URL.createObjectURL(file);
    const duration = await new Promise((resolve) => {
      const probe = document.createElement('video');
      probe.preload = 'metadata';
      probe.onloadedmetadata = () => resolve(probe.duration || 0);
      probe.onerror = () => resolve(0);
      probe.src = objectUrl;
      setTimeout(() => resolve(0), 5000);
    });
    if (duration > 120) {
      URL.revokeObjectURL(objectUrl);
      shortProgress(null);
      return toast('Слишком длинное видео: до 2 минут');
    }
    const poster = await makeShortPoster(objectUrl);
    const dataUrl = await readFileDataUrl(file, (p) => shortProgress(p, 'Читаем видео…'));
    shortProgress(null);
    shortsState.pending = { dataUrl, poster, size: file.size, duration };
    shortsState.previewMuted = true;
    const preview = document.getElementById('short-preview');
    if (preview) {
      preview.src = dataUrl;
      preview.muted = true;
      preview.loop = true;
      preview.play().catch(() => {});
    }
    const meta = document.getElementById('short-preview-meta');
    if (meta) {
      const secs = Math.max(1, Math.round(duration || 0));
      const mb = (file.size / (1024 * 1024)).toFixed(1);
      meta.textContent = 'Предпросмотр · ' + secs + ' с · ' + mb + ' МБ — звук можно включить кнопкой на видео';
    }
    const audience = document.getElementById('short-audience');
    if (audience) audience.value = 'public';
    const caption = document.getElementById('short-caption');
    if (caption) caption.value = '';
    updateShortsSoundUi();
    openDialog('dlg-short');
    URL.revokeObjectURL(objectUrl);
  } catch (err) {
    shortProgress(null);
    toast(err.message);
  }
}

async function publishShort() {
  if (!shortsState.pending || shortsState.uploading) return;
  const caption = (document.getElementById('short-caption').value || '').trim();
  const audienceEl = document.getElementById('short-audience');
  const audience = audienceEl ? audienceEl.value : 'public';
  const btn = document.getElementById('short-publish');
  shortsState.uploading = true;
  if (btn) btn.disabled = true;
  shortProgress(62, 'Отправляем на сервер…');
  try {
    const res = await api('/api/shorts', {
      body: { video: shortsState.pending.dataUrl, poster: shortsState.pending.poster, caption, audience },
    });
    shortsState.items = res.shorts || shortsState.items;
    shortsState.pending = null;
    shortProgress(100, 'Готово');
    setTimeout(() => shortProgress(null), 600);
    closeDialogs();
    renderShorts();
    const preview = document.getElementById('short-preview');
    if (preview) { preview.pause(); preview.removeAttribute('src'); }
    const meta = document.getElementById('short-preview-meta');
    if (meta) meta.textContent = '';
    const feed = document.getElementById('shorts-feed');
    if (feed) feed.scrollTop = 0;
    toast('Видео опубликовано');
  } catch (err) {
    shortProgress(null);
    toast(err.message);
  } finally {
    shortsState.uploading = false;
    if (btn) btn.disabled = false;
  }
}

function wireShorts() {
  const close = document.getElementById('shorts-close');
  if (close) close.addEventListener('click', () => closeShorts());
  const upload = document.getElementById('shorts-upload');
  if (upload) upload.addEventListener('click', pickShortVideo);
  const soundBtn = document.getElementById('shorts-sound');
  if (soundBtn) soundBtn.addEventListener('click', () => setShortsMuted(!shortsState.muted));
  const previewSound = document.getElementById('short-preview-sound');
  if (previewSound) {
    previewSound.addEventListener('click', () => {
      const preview = document.getElementById('short-preview');
      shortsState.previewMuted = !shortsState.previewMuted;
      if (preview) preview.muted = shortsState.previewMuted;
      updateShortsSoundUi();
    });
  }
  const previewVideo = document.getElementById('short-preview');
  if (previewVideo) {
    previewVideo.addEventListener('volumechange', () => {
      shortsState.previewMuted = !!previewVideo.muted;
      updateShortsSoundUi();
    });
  }
  const input = document.getElementById('shorts-file');
  if (input) {
    input.addEventListener('change', () => {
      const file = input.files && input.files[0];
      input.value = '';
      handleShortFile(file);
    });
  }
  const sheetClose = document.getElementById('shorts-sheet-close');
  if (sheetClose) sheetClose.addEventListener('click', closeShortsComments);
  const form = document.getElementById('shorts-comment-form');
  if (form) {
    form.addEventListener('submit', (event) => {
      event.preventDefault();
      sendShortsComment();
    });
  }
  const publish = document.getElementById('short-publish');
  if (publish) publish.addEventListener('click', publishShort);
  const whatsnew = document.getElementById('whatsnew-video');
  const dlgWhats = document.getElementById('dlg-whatsnew');
  if (dlgWhats && whatsnew) {
    whatsnew.addEventListener('play', () => document.getElementById('wn-film')?.classList.add('is-playing'));
    whatsnew.addEventListener('ended', () => document.getElementById('wn-film')?.classList.remove('is-playing'));
    document.querySelectorAll('[data-pf="whatsnew"]').forEach((row) => {
      row.addEventListener('click', () => {
        openDialog('dlg-whatsnew');
        whatsnew.currentTime = 0;
        whatsnew.playbackRate = 1;
        solveSpeedButtons(1);
        // preload="none": ролик качается только когда его действительно открыли.
        try { whatsnew.load(); } catch (e) { /* ignore */ }
        whatsnew.play().catch(() => {});
      });
    });

    // Функции плеера: скорость, звук, полный экран.
    dlgWhats.querySelectorAll('[data-speed]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const rate = Number(btn.dataset.speed) || 1;
        whatsnew.playbackRate = rate;
        solveSpeedButtons(rate);
        toast('Скорость ' + rate + '×');
      });
    });
    const muteBtn = document.getElementById('wn-mute');
    if (muteBtn) {
      muteBtn.addEventListener('click', () => {
        whatsnew.muted = !whatsnew.muted;
        muteBtn.classList.toggle('is-active', whatsnew.muted);
        muteBtn.setAttribute('aria-pressed', whatsnew.muted ? 'true' : 'false');
        muteBtn.lastChild.textContent = whatsnew.muted ? 'Без звука' : 'Звук';
      });
    }
    const fullBtn = document.getElementById('wn-full');
    if (fullBtn) {
      fullBtn.addEventListener('click', () => {
        const film = document.getElementById('wn-film') || whatsnew;
        const req = film.requestFullscreen || film.webkitRequestFullscreen;
        if (req) Promise.resolve(req.call(film)).catch(() => toast('Полный экран недоступен'));
        else if (whatsnew.webkitEnterFullscreen) whatsnew.webkitEnterFullscreen();
        else toast('Полный экран недоступен');
      });
    }

    // Галерея скриншотов в стиле Material You.
    const shotDlg = document.getElementById('dlg-shot');
    const shotImg = document.getElementById('shot-img');
    const shotTitle = document.getElementById('shot-title');
    if (shotDlg && shotImg) {
      dlgWhats.querySelectorAll('.shot').forEach((btn) => {
        btn.addEventListener('click', () => {
          shotImg.src = btn.dataset.shot;
          shotImg.alt = btn.dataset.title || 'Скриншот ARPI';
          if (shotTitle) shotTitle.textContent = btn.dataset.title || 'Скриншот';
          try { whatsnew.pause(); } catch (e) { /* ignore */ }
          openDialog('dlg-shot');
        });
      });
    }
  }
}

function solveSpeedButtons(rate) {
  document.querySelectorAll('#dlg-whatsnew [data-speed]').forEach((btn) => {
    btn.classList.toggle('is-active', Number(btn.dataset.speed) === rate);
  });
}

/* ---------------------------------------------------- возврат назад (Android + свайп) */
function arpiBack() {
  const sheet = document.getElementById('shorts-sheet');
  if (sheet && !sheet.hidden) {
    closeShortsComments();
    return true;
  }
  const shorts = document.getElementById('shorts-screen');
  if (shorts && !shorts.hidden) {
    closeShorts();
    return true;
  }
  const openDlg = Array.from(document.querySelectorAll('.dialog-wrap')).find((d) => !d.hidden);
  if (openDlg) {
    closeDialogs();
    closeStickers();
    return true;
  }
  const picker = document.getElementById('emoji-picker');
  if (picker && !picker.hidden) {
    closeStickers();
    return true;
  }
  const profile = document.getElementById('profile-screen');
  if (profile && !profile.hidden) {
    closeProfileScreen();
    return true;
  }
  const callScreen = document.getElementById('call-screen');
  if (callScreen && !callScreen.hidden) {
    const hang = document.getElementById('call-hangup');
    if (hang) hang.click();
    return true;
  }
  if (!document.getElementById('app').hidden && document.getElementById('app').classList.contains('chat-open')) {
    const back = document.getElementById('btn-back');
    if (back) back.click();
    return true;
  }
  // Свайп «назад» выходит из текущей вкладки, а не из браузера/приложения.
  if (state.view && state.view !== 'home') {
    let prev = viewStack.pop();
    if (!prev || prev === state.view || prev === 'shorts') prev = 'home';
    setView(prev, false);
    return true;
  }
  return false;
}
window.arpiBackPress = arpiBack;

(function installHistoryBack() {
  try { history.replaceState({ arpi: 1 }, ''); } catch (e) { /* ignore */ }
  let exitArmedAt = 0;
  window.addEventListener('popstate', () => {
    const handled = arpiBack();
    if (handled) {
      exitArmedAt = 0;
      pushHistoryState();
      return;
    }
    // На главной стек вкладок пуст. Чтобы системный «назад» и свайп не
    // выбрасывали из приложения с первого раза, просим нажать ещё раз.
    if (state.user) {
      const now = Date.now();
      if (now - exitArmedAt > 2500) {
        exitArmedAt = now;
        pushHistoryState();
        toast('Нажмите «Назад» ещё раз, чтобы выйти');
      }
    }
  });
  window.addEventListener('pageshow', (event) => {
    // Возврат из bfcache не должен показывать экран входа поверх сессии.
    if (!event.persisted) return;
    if (state.user) return;
    const app = document.getElementById('app');
    if (app && !app.hidden) return;
    if (document.cookie.indexOf('arpi_token=') !== -1) location.reload();
  });
})();

(function installSwipeBack() {
  const app = document.getElementById('app');
  if (!app) return;
  let startX = 0;
  let startY = 0;
  let tracking = false;
  app.addEventListener('touchstart', (event) => {
    if (event.touches.length !== 1) return;
    const t = event.touches[0];
    if (t.clientX <= 40) {
      startX = t.clientX;
      startY = t.clientY;
      tracking = true;
    }
  }, { passive: true });
  app.addEventListener('touchmove', (event) => {
    if (!tracking) return;
    const t = event.touches[0];
    if (t.clientX - startX > 16 && Math.abs(t.clientY - startY) < 48 && event.cancelable) {
      event.preventDefault();
    }
  }, { passive: false });
  app.addEventListener('touchend', (event) => {
    if (!tracking) return;
    tracking = false;
    const t = event.changedTouches[0];
    if (t.clientX - startX > 70 && Math.abs(t.clientY - startY) < 60) arpiBack();
  }, { passive: true });
})();

/* ---------------------------------------------------- PWA: офлайн-оболочка */
let deferredInstallPrompt = null;
window.addEventListener('beforeinstallprompt', (event) => {
  event.preventDefault();
  deferredInstallPrompt = event;
  const installButton = document.getElementById('app-install-pwa');
  const installHint = document.getElementById('app-install-hint');
  if (installButton) installButton.hidden = false;
  if (installHint) installHint.hidden = true;
});
document.getElementById('app-install-pwa')?.addEventListener('click', async () => {
  if (!deferredInstallPrompt) return;
  const promptEvent = deferredInstallPrompt;
  deferredInstallPrompt = null;
  const installButton = document.getElementById('app-install-pwa');
  const installHint = document.getElementById('app-install-hint');
  try {
    await promptEvent.prompt();
    const result = await promptEvent.userChoice;
    if (installButton) installButton.hidden = true;
    if (result && result.outcome === 'accepted') toast('ARPI добавлен на главный экран');
    else if (installHint) {
      installHint.textContent = 'Установка отменена. APK для Android можно скачать ниже.';
      installHint.hidden = false;
    }
  } catch (error) {
    if (installHint) {
      installHint.textContent = 'Не удалось открыть установку. Скачай APK для Android ниже.';
      installHint.hidden = false;
    }
  }
});
window.addEventListener('appinstalled', () => {
  deferredInstallPrompt = null;
  const installButton = document.getElementById('app-install-pwa');
  if (installButton) installButton.hidden = true;
  toast('ARPI установлен');
});

if ('serviceWorker' in navigator && (location.protocol === 'https:' || location.hostname === '127.0.0.1' || location.hostname === 'localhost')) {
  window.addEventListener('load', () => {
    navigator.serviceWorker.register('/sw.js', { updateViaCache: 'none' }).catch(() => {});
  });
}

/* ---------------------------------------------------- Material You ripple */
(function installRipple() {
  const selector = '.btn, .pf-row, .pf-danger, .icon-btn, .fab, .gift-card, .gift-tab, ' +
    '.gift-user, .frame-choice, .font-chip, .amount-chip, .icon-choice, .call-btn, .chip';
  document.addEventListener('pointerdown', (event) => {
    if (!prefs.animations) return;
    const host = event.target.closest(selector);
    if (!host) return;
    const rect = host.getBoundingClientRect();
    if (!rect.width || !rect.height) return;
    const size = Math.max(rect.width, rect.height) * 1.7;
    const dot = document.createElement('span');
    dot.className = 'ripple-dot';
    dot.style.width = size + 'px';
    dot.style.height = size + 'px';
    dot.style.left = (event.clientX - rect.left - size / 2) + 'px';
    dot.style.top = (event.clientY - rect.top - size / 2) + 'px';
    host.classList.add('ripple-host');
    host.append(dot);
    setTimeout(() => {
      dot.remove();
      if (!host.querySelector('.ripple, .ripple-dot')) host.classList.remove('ripple-host');
    }, 520);
  });
})();


/* ============================================================
   ARPI 25: маркет @ников, домашка, игры, команда
   ============================================================ */

/* ---------------- маркет @ников ---------------- */
let unameState = { mine: '', listings: [], sales: [], fee: 10 };

async function openUsernames() {
  const form = document.getElementById('uname-sell-form');
  if (form) form.hidden = true;
  openDialog('dlg-usernames');
  await loadUsernames();
}

async function loadUsernames() {
  const box = document.getElementById('uname-list');
  if (box) box.replaceChildren(el('p', { class: 'uname-empty', text: 'Загружаем лоты…' }));
  try {
    const res = await api('/api/usernames');
    unameState = {
      mine: res.mine || '',
      listings: res.listings || [],
      sales: res.sales || [],
      fee: res.fee || 10,
    };
    renderUsernames();
  } catch (err) {
    if (box) box.replaceChildren(el('p', { class: 'uname-empty', text: err.message }));
  }
}

function renderUsernames() {
  const mineNode = document.getElementById('uname-mine');
  if (mineNode) mineNode.textContent = unameState.mine ? '@' + unameState.mine : 'не задан';
  const sellBtn = document.getElementById('uname-sell-open');
  if (sellBtn) {
    sellBtn.disabled = !unameState.mine;
    sellBtn.textContent = unameState.mine ? 'Продать @' + unameState.mine : 'Сначала задайте @ник в профиле';
  }

  const box = document.getElementById('uname-list');
  if (box) {
    box.replaceChildren();
    const rows = unameState.listings || [];
    if (!rows.length) {
      box.append(el('p', {
        class: 'uname-empty',
        text: 'Пока никто не продаёт @ники. Вы можете выставить свой первым.',
      }));
    }
    for (const lot of rows) {
      const card = el('div', { class: 'uname-card' + (lot.mine ? ' is-mine' : '') });
      const title = el('div', { class: 'uname-name' }, '@' + lot.username);
      if (lot.mine) title.append(el('span', { class: 'uname-badge', text: ' мой' }));
      const left = el('div', {}, title,
        el('small', { text: 'Продавец: ' + ((lot.seller && lot.seller.name) || '—') }));
      const side = el('div', { class: 'uname-side' }, el('b', { class: 'uname-price', text: money(lot.price) }));
      if (lot.mine) {
        const btn = el('button', { class: 'btn btn-text btn-mini', type: 'button' }, 'Снять');
        btn.addEventListener('click', () => unsellUsername(lot.id));
        side.append(btn);
      } else {
        const btn = el('button', { class: 'btn btn-filled btn-mini', type: 'button' }, 'Купить');
        btn.addEventListener('click', () => buyUsername(lot));
        side.append(btn);
      }
      card.append(left, side);
      box.append(card);
    }
  }

  const hist = document.getElementById('uname-history');
  if (hist) {
    hist.replaceChildren();
    const sales = unameState.sales || [];
    if (sales.length) {
      hist.append(el('b', { class: 'wallet-hist-title', text: 'Последние сделки' }));
      for (const sale of sales) {
        hist.append(el('div', { class: 'wallet-op' },
          el('span', { class: 'wallet-op-ico' }, svgIcon('i-verified')),
          el('span', { class: 'wallet-op-body' },
            el('b', { text: '@' + sale.username }),
            el('small', { text: (sale.buyer || 'Покупатель') + ' · ' + walletDate(sale.created_at) })),
          el('b', { class: 'wallet-op-sum', text: money(sale.price) })));
      }
    }
  }
}

async function sellMyUsername(price) {
  try {
    const res = await api('/api/usernames/sell', { body: { price } });
    unameState = res.usernames || unameState;
    const form = document.getElementById('uname-sell-form');
    if (form) form.hidden = true;
    renderUsernames();
    toast('@' + unameState.mine + ' выставлен за ' + money(price));
  } catch (err) {
    toast(err.message);
  }
}

async function unsellUsername(id) {
  try {
    const res = await api('/api/usernames/' + id, { method: 'DELETE' });
    unameState = res.usernames || unameState;
    renderUsernames();
    toast('Лот снят с продажи');
  } catch (err) {
    toast(err.message);
  }
}

async function buyUsername(lot) {
  if (!confirm('Купить @' + lot.username + ' за ' + money(lot.price) + ' с баланса ARPI Pay?')) return;
  try {
    const res = await api('/api/usernames/' + lot.id + '/buy', { body: {} });
    unameState = res.usernames || unameState;
    if (res.wallet) {
      walletState = res.wallet;
      renderWalletAll();
    }
    if (state.user) {
      state.user.username = unameState.mine || '';
      const sub = document.getElementById('pf-sub');
      if (sub && !document.getElementById('profile-screen').hidden) openProfileScreen();
    }
    renderUsernames();
    toast('@' + lot.username + ' теперь ваш');
  } catch (err) {
    toast(err.message);
  }
}

document.querySelectorAll('.pf-row[data-pf]').forEach((row) => {
  const action = row.dataset.pf;
  if (action === 'usernames') row.addEventListener('click', openUsernames);
  if (action === 'homework') row.addEventListener('click', openHomework);
  if (action === 'games') row.addEventListener('click', openGames);
});

(() => {
  const openBtn = document.getElementById('uname-sell-open');
  const form = document.getElementById('uname-sell-form');
  const cancel = document.getElementById('uname-sell-cancel');
  if (openBtn && form) {
    openBtn.addEventListener('click', () => {
      if (!unameState.mine) return toast('Сначала задайте @username в профиле');
      form.hidden = false;
      const input = document.getElementById('uname-price');
      input.value = '';
      input.focus();
    });
  }
  if (cancel && form) cancel.addEventListener('click', () => { form.hidden = true; });
  document.querySelectorAll('#uname-chips .amount-chip').forEach((chip) => {
    chip.addEventListener('click', () => {
      document.querySelectorAll('#uname-chips .amount-chip').forEach((b) => b.classList.remove('is-active'));
      chip.classList.add('is-active');
      document.getElementById('uname-price').value = chip.dataset.amount;
    });
  });
  if (form) {
    form.addEventListener('submit', (event) => {
      event.preventDefault();
      const price = parseInt(document.getElementById('uname-price').value.replace(/\D/g, ''), 10) || 0;
      if (price < 100) return toast('Цена — минимум 100 ₽');
      sellMyUsername(price);
    });
  }
})();

/* ---------------- домашка (общая для всех) ---------------- */
// ARPI 2.0: домашку хранит сервер — её видят и могут менять все пользователи.
// Локальный кэш нужен только для мгновенной отрисовки и офлайна.
const HW_CACHE_KEY = 'arpi.homework.shared.v2';
let homework = [];
let hwEditId = null;

function hwNormalize(item, index) {
  return {
    id: Number(item.id) || (Date.now() + index),
    subject: String(item.subject || 'Предмет'),
    task: String(item.task || ''),
    done: !!item.done,
    editor: String(item.editor || ''),
    updated_at: Number(item.updated_at || 0),
  };
}

function loadHomework() {
  try {
    const raw = localStorage.getItem(HW_CACHE_KEY);
    const list = raw ? JSON.parse(raw) : null;
    if (Array.isArray(list)) return list.map(hwNormalize);
  } catch (err) { /* ignore */ }
  return [];
}

function cacheHomework() {
  try { localStorage.setItem(HW_CACHE_KEY, JSON.stringify(homework)); } catch (err) { /* ignore */ }
}

function hwApply(item) {
  const norm = hwNormalize(item, 0);
  const idx = homework.findIndex((x) => x.id === norm.id);
  if (idx >= 0) homework[idx] = norm;
  else homework.push(norm);
  cacheHomework();
  renderHomework();
}

async function refreshHomework() {
  try {
    const data = await api('/api/homework');
    homework = (data.items || []).map(hwNormalize);
    cacheHomework();
    renderHomework();
  } catch (err) { /* офлайн — остаётся кэш */ }
}

function openHomework() {
  homework = loadHomework();
  renderHomework();
  openDialog('dlg-homework');
  refreshHomework();
}

function openHomeworkEdit(item) {
  hwEditId = item.id;
  const subject = document.getElementById('hwe-subject');
  const task = document.getElementById('hwe-task');
  if (subject) subject.value = item.subject;
  if (task) task.value = item.task;
  openDialog('dlg-hw-edit');
}

function renderHomework() {
  const box = document.getElementById('hw-list');
  if (!box) return;
  box.replaceChildren();
  if (!homework.length) {
    box.append(el('p', { class: 'hw-empty', text: 'Список пуст — добавьте первое задание ниже.' }));
    return;
  }
  for (const item of homework) {
    const row = el('div', { class: 'hw-item' + (item.done ? ' is-done' : '') });
    const check = el('button', { class: 'hw-check', type: 'button', 'aria-label': 'Готово' }, item.done ? '✓' : '');
    check.addEventListener('click', () => toggleHomework(item));
    const edit = el('button', { class: 'hw-edit', type: 'button', 'aria-label': 'Изменить' }, '✎');
    edit.addEventListener('click', () => openHomeworkEdit(item));
    const del = el('button', { class: 'hw-del', type: 'button', 'aria-label': 'Удалить' }, '×');
    del.addEventListener('click', () => deleteHomework(item));
    const body = el('div', {},
      el('div', { class: 'hw-subject', text: item.subject }),
      el('div', { class: 'hw-task', text: item.task || 'Без описания' }));
    if (item.editor) body.append(el('div', { class: 'hw-meta', text: 'изменил(а) ' + item.editor }));
    row.append(check, body, edit, del);
    box.append(row);
  }
}

async function toggleHomework(item) {
  const next = !item.done;
  item.done = next;
  renderHomework();
  try {
    const res = await api('/api/homework/' + item.id, { body: { done: next } });
    if (res.item) hwApply(res.item);
    else refreshHomework();
  } catch (err) {
    item.done = !next;
    renderHomework();
    toast(err.message);
  }
}

async function deleteHomework(item) {
  const before = homework.slice();
  homework = homework.filter((x) => x.id !== item.id);
  cacheHomework();
  renderHomework();
  try {
    await api('/api/homework/' + item.id, { method: 'DELETE' });
    toast('Задание удалено');
  } catch (err) {
    homework = before;
    cacheHomework();
    renderHomework();
    toast(err.message);
  }
}

async function submitHomeworkEdit() {
  const item = homework.find((x) => x.id === hwEditId);
  if (!item) return;
  const subject = document.getElementById('hwe-subject').value.trim();
  const task = document.getElementById('hwe-task').value.trim();
  if (subject.length < 2) return toast('Введите предмет');
  const prev = { subject: item.subject, task: item.task };
  item.subject = subject;
  item.task = task;
  cacheHomework();
  renderHomework();
  closeDialogs();
  try {
    const res = await api('/api/homework/' + item.id, { body: { subject, task } });
    if (res.item) hwApply(res.item);
    toast('Задание сохранено — увидят все');
  } catch (err) {
    item.subject = prev.subject;
    item.task = prev.task;
    cacheHomework();
    renderHomework();
    toast(err.message);
  }
}

(() => {
  const form = document.getElementById('hw-form');
  if (form) {
    form.addEventListener('submit', async (event) => {
      event.preventDefault();
      const subject = document.getElementById('hw-subject').value.trim();
      const task = document.getElementById('hw-task').value.trim();
      if (subject.length < 2) return toast('Введите предмет');
      const item = { id: Date.now(), subject, task, done: false, editor: '', updated_at: 0 };
      homework.push(item);
      cacheHomework();
      renderHomework();
      document.getElementById('hw-subject').value = '';
      document.getElementById('hw-task').value = '';
      document.getElementById('hw-subject').focus();
      try {
        const res = await api('/api/homework', { body: { subject, task } });
        if (res.item) {
          homework = homework.filter((x) => x.id !== item.id);
          homework.push(hwNormalize(res.item, 0));
          cacheHomework();
          renderHomework();
        }
        toast('Задание добавлено — увидят все');
      } catch (err) {
        homework = homework.filter((x) => x.id !== item.id);
        cacheHomework();
        renderHomework();
        toast(err.message);
      }
    });
  }
  const saveBtn = document.getElementById('hwe-save');
  if (saveBtn) saveBtn.addEventListener('click', submitHomeworkEdit);
})();

/* ---------------- премиум подписка ---------------- */
// Премиум выдаётся секретным кодом после доната. Коды создаёт владелец,
// пользователь вводит код — сервер проверяет его и включает значок.
const premiumState = {
  premium: false,
  is_owner: false,
  link: 'https://pay.cloudtips.ru/p/95e6ecd1',
  price: 199,
  codes: [],
};

function renderPremium() {
  const status = document.getElementById('premium-status');
  if (status) {
    status.textContent = premiumState.premium
      ? 'VIP активен — спасибо за поддержку проекта! Рамки, ник и значок можно выбрать в VIP-оформлении.'
      : 'VIP ещё не активирован. Оплата на CloudTips → секретный код → VIP на 30 дней.';
    status.classList.toggle('is-active', premiumState.premium);
  }
  const buy = document.getElementById('premium-buy');
  if (buy && premiumState.link) buy.href = premiumState.link;
  if (buy) buy.textContent = 'Оформить VIP за ' + premiumState.price + ' ₽';
  const owner = document.getElementById('premium-owner');
  if (owner) owner.hidden = !premiumState.is_owner;
  const box = document.getElementById('premium-codes');
  if (box) {
    box.replaceChildren();
    if (!premiumState.codes.length) {
      box.append(el('p', { class: 'premium-hint', text: 'Кодов пока нет — создайте первую партию.' }));
    }
    for (const item of premiumState.codes) {
      const row = el('div', { class: 'premium-code-row' + (item.used ? ' is-used' : '') });
      const code = el('code', { text: item.code });
      const meta = el('span', { text: item.used ? 'использован: ' + (item.used_by || '—') : 'свободен' });
      const copy = el('button', { class: 'btn btn-text btn-mini', type: 'button', text: 'Копировать' });
      copy.addEventListener('click', async () => {
        try {
          await navigator.clipboard.writeText(item.code);
          toast('Код скопирован');
        } catch (err) {
          toast(item.code);
        }
      });
      row.append(code, meta, copy);
      box.append(row);
    }
  }
}

async function openPremium() {
  renderPremium();
  openDialog('dlg-premium');
  try {
    const data = await api('/api/premium/check', { body: {} });
    premiumState.premium = !!data.premium;
    premiumState.is_owner = !!data.is_owner;
    premiumState.link = data.link || premiumState.link;
    premiumState.price = data.price || premiumState.price;
    premiumState.codes = data.codes || [];
    if (data.user && state.user) state.user = { ...state.user, ...data.user };
    else if (state.user) state.user.premium = premiumState.premium;
    renderPremium();
    refreshPremiumName();
  } catch (err) {
    toast(err.message);
  }
}

function refreshPremiumName() {
  if (!state.user) return;
  const name = document.getElementById('pf-name');
  if (name) name.replaceChildren(nameWithBadge(state.user.name, state.user));
}

async function redeemPremiumCode() {
  const input = document.getElementById('premium-code');
  const code = (input ? input.value : '').trim().toUpperCase();
  if (code.length < 6) return toast('Введите секретный код');
  const btn = document.getElementById('premium-redeem');
  if (btn) btn.disabled = true;
  try {
    const data = await api('/api/premium/redeem', { body: { code } });
    premiumState.premium = !!data.premium;
    premiumState.codes = data.codes || premiumState.codes;
    if (data.user && state.user) state.user = { ...state.user, ...data.user };
    else if (state.user) state.user.premium = premiumState.premium;
    if (input) input.value = '';
    renderPremium();
    refreshPremiumName();
    renderFramePicker();
    toast('VIP активирован — выберите рамку, ник и значок');
  } catch (err) {
    toast(err.message);
  } finally {
    if (btn) btn.disabled = false;
  }
}

async function generatePremiumCodes() {
  const btn = document.getElementById('premium-gen');
  if (btn) btn.disabled = true;
  try {
    const data = await api('/api/premium/codes', { body: { count: 5 } });
    premiumState.codes = data.codes || [];
    renderPremium();
    toast('Коды созданы');
  } catch (err) {
    toast(err.message);
  } finally {
    if (btn) btn.disabled = false;
  }
}

(() => {
  const redeem = document.getElementById('premium-redeem');
  if (redeem) redeem.addEventListener('click', redeemPremiumCode);
  const gen = document.getElementById('premium-gen');
  if (gen) gen.addEventListener('click', generatePremiumCodes);
  const input = document.getElementById('premium-code');
  if (input) {
    input.addEventListener('keydown', (event) => {
      if (event.key === 'Enter') {
        event.preventDefault();
        redeemPremiumCode();
      }
    });
  }
})();

/* ---------------- VIP-оформление ---------------- */
const vipState = {
  premium: false,
  is_owner: false,
  frame: '',
  frameGif: '',
  badge: 'gold',
  badgeGif: '',
  nick: 'none',
};

function vipPreviewAvatar(frameId, gif) {
  const wrap = el('span', { class: 'vip-preview' });
  const dot = el('span', { class: 'frame-dot' + (frameId ? ' frame-' + frameId : '') });
  dot.append(el('span', { class: 'frame-dot-shape', text: 'АБ' }));
  wrap.append(dot);
  const src = normalizeAssetUrl(gif || FRAME_GIFS[frameId] || '');
  if (src) wrap.append(el('img', { class: 'vip-preview-gif', src, alt: '', loading: 'lazy' }));
  return wrap;
}

function vipLockedClick(label) {
  toast('«' + label + '» — Доступно с Premium (Available with Premium)');
  openPremium();
}

function renderVipDialog() {
  const active = !!(vipState.premium || vipState.is_owner);
  const status = document.getElementById('vip-status');
  if (status) {
    status.textContent = active
      ? 'VIP активен — оформление видят все пользователи ARPI.'
      : 'VIP не активирован. Функции показаны с замком.';
    status.classList.toggle('is-active', active);
  }
  const hint = document.getElementById('vip-lock-hint');
  if (hint) hint.hidden = active;

  const frameGrid = document.getElementById('vip-frame-grid');
  if (frameGrid) {
    frameGrid.replaceChildren();
    const options = [{ id: '', label: 'Без рамки' }].concat(AVATAR_FRAMES.filter((f) => f.vip));
    for (const opt of options) {
      const locked = !!opt.vip && !active;
      const selected = vipState.frame === opt.id && !vipState.frameGif;
      const btn = el('button', {
        class: 'vip-option' + (selected ? ' is-active' : '') + (locked ? ' is-locked' : ''),
        type: 'button',
        title: opt.label + (locked ? ' — Доступно с Premium (Available with Premium)' : ''),
        onclick: () => {
          if (locked) return vipLockedClick(opt.label);
          vipState.frame = opt.id;
          vipState.frameGif = '';
          renderVipDialog();
        },
      });
      btn.append(vipPreviewAvatar(opt.id, ''), el('small', { text: opt.label }));
      if (locked) btn.append(el('span', { class: 'vip-lock', text: '🔒' }));
      frameGrid.append(btn);
    }
  }

  const nickBox = document.getElementById('vip-nick-chips');
  if (nickBox) {
    nickBox.replaceChildren();
    for (const [id, label] of Object.entries(VIP_NICK_LABELS)) {
      const locked = id !== 'none' && !active;
      const btn = el('button', {
        class: 'vip-chip' + (vipState.nick === id ? ' is-active' : '') + (locked ? ' is-locked' : ''),
        type: 'button',
        onclick: () => {
          if (locked) return vipLockedClick(label);
          vipState.nick = id;
          renderVipDialog();
        },
      }, el('span', { class: 'vip-nick-demo' + (id !== 'none' ? ' vip-nick vip-nick-' + id : ''), text: label }));
      if (locked) btn.append(el('span', { class: 'vip-lock', text: '🔒' }));
      nickBox.append(btn);
    }
  }

  const badgeGrid = document.getElementById('vip-badge-grid');
  if (badgeGrid) {
    badgeGrid.replaceChildren();
    for (const [id, label] of Object.entries(VIP_BADGE_LABELS)) {
      const locked = !active;
      const selected = vipState.badge === id && !vipState.badgeGif;
      const btn = el('button', {
        class: 'vip-option vip-badge-option' + (selected ? ' is-active' : '') + (locked ? ' is-locked' : ''),
        type: 'button',
        title: label + (locked ? ' — Доступно с Premium (Available with Premium)' : ''),
        onclick: () => {
          if (locked) return vipLockedClick(label);
          vipState.badge = id;
          vipState.badgeGif = '';
          renderVipDialog();
        },
      });
      btn.append(
        el('img', { class: 'vip-badge-preview', src: VIP_BADGE_GIFS[id] || VIP_BADGE_GIFS.gold, alt: '', loading: 'lazy' }),
        el('small', { text: label }),
      );
      if (locked) btn.append(el('span', { class: 'vip-lock', text: '🔒' }));
      badgeGrid.append(btn);
    }
  }

  const gifGrid = document.getElementById('vip-gif-grid');
  if (gifGrid) {
    gifGrid.replaceChildren();
    for (const item of VIP_GIF_CATALOG) {
      const locked = !active;
      const selected = normalizeAssetUrl(vipState.frameGif) === normalizeAssetUrl(item.url);
      const btn = el('button', {
        class: 'vip-option' + (selected ? ' is-active' : '') + (locked ? ' is-locked' : ''),
        type: 'button',
        title: item.label + (locked ? ' — Доступно с Premium (Available with Premium)' : ''),
        onclick: () => {
          if (locked) return vipLockedClick(item.label);
          vipState.frameGif = item.url;
          vipState.frame = '';
          renderVipDialog();
        },
      });
      btn.append(vipPreviewAvatar('', item.url), el('small', { text: item.label }));
      if (locked) btn.append(el('span', { class: 'vip-lock', text: '🔒' }));
      gifGrid.append(btn);
    }
  }
  const frameUrl = document.getElementById('vip-frame-gif-url');
  if (frameUrl && document.activeElement !== frameUrl) frameUrl.value = vipState.frameGif || '';
  const badgeUrl = document.getElementById('vip-badge-gif-url');
  if (badgeUrl && document.activeElement !== badgeUrl) badgeUrl.value = vipState.badgeGif || '';
}

async function openVipDialog() {
  const user = state.user || {};
  vipState.premium = !!user.premium;
  vipState.is_owner = !!user.is_owner;
  vipState.frame = user.avatar_frame || '';
  vipState.frameGif = user.vip_frame_gif || '';
  vipState.badge = user.vip_badge || 'gold';
  vipState.badgeGif = user.vip_badge_gif || '';
  vipState.nick = user.vip_nick || 'none';
  renderVipDialog();
  openDialog('dlg-vip');
  try {
    const data = await api('/api/premium/check', { body: {} });
    vipState.premium = !!data.premium;
    vipState.is_owner = !!data.is_owner;
    if (data.user) state.user = { ...state.user, ...data.user };
    renderVipDialog();
  } catch (err) {
    // офлайн — показываем данные из профиля
  }
}

async function saveVip() {
  const user = state.user;
  if (!user) return;
  const btn = document.getElementById('vip-save');
  if (btn) btn.disabled = true;
  let frameGif = vipState.frameGif.trim();
  let badgeGif = vipState.badgeGif.trim();
  if (frameGif && !/^https:\/\//i.test(frameGif)) return toast('GIF-рамка: нужна https-ссылка');
  if (badgeGif && !/^https:\/\//i.test(badgeGif)) return toast('GIF-значок: нужна https-ссылка');
  try {
    const body = {
      name: user.name,
      bio: user.bio || '',
      avatar: user.avatar || '',
      avatar_icon: user.avatar_icon || '',
      avatar_frame: frameGif ? '' : vipState.frame,
      username: user.username || '',
      phone: user.phone || '',
      mood: user.mood || '',
      vip_badge: vipState.badge || 'gold',
      vip_nick: vipState.nick || 'none',
      vip_badge_gif: badgeGif,
      vip_frame_gif: frameGif,
    };
    const { user: fresh } = await api('/api/profile', { body });
    state.user = fresh;
    paintAvatar($('#rail-avatar'), fresh.name, fresh.id, false, fresh.avatar || '', fresh.avatar_icon || '', fresh.avatar_frame || '', fresh.vip_frame_gif || '');
    const pf = document.getElementById('pf-avatar');
    if (pf) paintAvatar(pf, fresh.name, fresh.id, false, fresh.avatar || '', fresh.avatar_icon || '', fresh.avatar_frame || '', fresh.vip_frame_gif || '');
    const pfName = document.getElementById('pf-name');
    if (pfName) pfName.replaceChildren(nameWithBadge(fresh.name, fresh));
    renderVipDialog();
    renderFramePicker();
    toast('VIP-оформление сохранено');
  } catch (err) {
    toast(err.message);
  } finally {
    if (btn) btn.disabled = false;
  }
}

document.querySelectorAll('#vip-save').forEach((btn) => btn.addEventListener('click', saveVip));
document.querySelectorAll('#premium-vip-open').forEach((btn) => btn.addEventListener('click', () => {
  closeDialogs();
  openVipDialog();
}));
['vip-frame-gif-url', 'vip-badge-gif-url'].forEach((id) => {
  const input = document.getElementById(id);
  if (!input) return;
  input.addEventListener('input', () => {
    if (id === 'vip-frame-gif-url') {
      vipState.frameGif = input.value.trim();
      if (vipState.frameGif) vipState.frame = '';
    } else {
      vipState.badgeGif = input.value.trim();
    }
  });
});

async function syncPremiumStatus() {
  if (!state.user) return;
  try {
    const data = await api('/api/premium/check', { body: {} });
    if (data.user) {
      const was = !!state.user.premium;
      state.user = { ...state.user, ...data.user };
      if (was !== !!state.user.premium) {
        paintAvatar($('#rail-avatar'), state.user.name, state.user.id, false, state.user.avatar || '', state.user.avatar_icon || '', state.user.avatar_frame || '', state.user.vip_frame_gif || '');
        const pfName = document.getElementById('pf-name');
        if (pfName) pfName.replaceChildren(nameWithBadge(state.user.name, state.user));
      }
    }
  } catch (err) {
    // статус обновится при открытии Premium
  }
}

/* ---------------- игры ---------------- */
let gameKind = 'ttt';
let gameTimers = [];
let tttBoard = ['', '', '', '', '', '', '', '', ''];
let tttBusy = false;
let memState = null;
const REACT_KEY = 'arpi.react.best.v1';

function clearGameTimers() {
  for (const id of gameTimers) clearTimeout(id);
  gameTimers = [];
}

function openGames() {
  openDialog('dlg-games');
  setGame(gameKind);
}

function setGame(kind) {
  gameKind = kind;
  document.querySelectorAll('#games-tabs .gift-tab').forEach((btn) => {
    btn.classList.toggle('is-active', btn.dataset.game === kind);
  });
  renderGame();
}

function renderGame() {
  clearGameTimers();
  const pane = document.getElementById('game-pane');
  if (!pane) return;
  pane.replaceChildren();
  if (gameKind === 'ttt') return renderTtt(pane);
  if (gameKind === 'memory') return renderMemory(pane);
  return renderReaction(pane);
}

document.querySelectorAll('#games-tabs .gift-tab').forEach((btn) => {
  btn.addEventListener('click', () => setGame(btn.dataset.game));
});

document.querySelectorAll('#dlg-games [data-close]').forEach((btn) => {
  btn.addEventListener('click', clearGameTimers);
});

/* крестики-нолики */
const TTT_LINES = [
  [0, 1, 2], [3, 4, 5], [6, 7, 8],
  [0, 3, 6], [1, 4, 7], [2, 5, 8],
  [0, 4, 8], [2, 4, 6],
];

function tttWinner(board) {
  for (const line of TTT_LINES) {
    const [a, b, c] = line;
    if (board[a] && board[a] === board[b] && board[a] === board[c]) {
      return { mark: board[a], line };
    }
  }
  if (board.every(Boolean)) return { mark: 'draw', line: [] };
  return null;
}

function tttMinimax(board, isO) {
  const win = tttWinner(board);
  if (win) {
    if (win.mark === 'draw') return 0;
    return win.mark === 'O' ? 1 : -1;
  }
  let best = isO ? -Infinity : Infinity;
  for (let i = 0; i < 9; i += 1) {
    if (board[i]) continue;
    board[i] = isO ? 'O' : 'X';
    const score = tttMinimax(board, !isO);
    board[i] = '';
    best = isO ? Math.max(best, score) : Math.min(best, score);
  }
  return best;
}

function tttAiMove() {
  let bestScore = -Infinity;
  let move = -1;
  for (let i = 0; i < 9; i += 1) {
    if (tttBoard[i]) continue;
    tttBoard[i] = 'O';
    const score = tttMinimax(tttBoard, false);
    tttBoard[i] = '';
    if (score > bestScore) {
      bestScore = score;
      move = i;
    }
  }
  if (move >= 0) tttBoard[move] = 'O';
  tttBusy = false;
  renderGame();
}

function tttPlay(index) {
  if (tttBusy || tttBoard[index]) return;
  const win = tttWinner(tttBoard);
  if (win) return;
  tttBoard[index] = 'X';
  const after = tttWinner(tttBoard);
  renderGame();
  if (after) return;
  tttBusy = true;
  const timer = setTimeout(tttAiMove, 260);
  gameTimers.push(timer);
}

function resetTtt() {
  tttBoard = ['', '', '', '', '', '', '', '', ''];
  tttBusy = false;
  renderGame();
}

function renderTtt(pane) {
  const win = tttWinner(tttBoard);
  let status = 'Ваш ход: ✕';
  if (win) {
    if (win.mark === 'draw') status = 'Ничья — сыграйте ещё';
    else if (win.mark === 'X') status = 'Вы победили!';
    else status = 'Победил компьютер';
  }
  const head = el('div', { class: 'game-stat' },
    el('span', { text: status }),
    el('button', { class: 'btn btn-tonal btn-mini', type: 'button', onclick: resetTtt }, 'Заново'));
  const grid = el('div', { class: 'ttt-grid' });
  tttBoard.forEach((mark, index) => {
    const cell = el('button', {
      class: 'ttt-cell' + (mark ? ' is-' + mark.toLowerCase() : '') +
        (win && win.line && win.line.includes(index) ? ' is-win' : ''),
      type: 'button',
      'aria-label': 'Клетка ' + (index + 1),
    }, mark || ' ');
    cell.addEventListener('click', () => tttPlay(index));
    grid.append(cell);
  });
  pane.append(head, grid);
  pane.append(el('p', { class: 'note', text: 'Компьютер играет без ошибок — ничья уже хороший результат.' }));
}

/* память */
function newMemory() {
  const faces = ['🌹', '🧸', '💖', '👑', '🚀', '💎'];
  const deck = [];
  faces.forEach((face, id) => {
    deck.push({ face, id });
    deck.push({ face, id });
  });
  for (let i = deck.length - 1; i > 0; i -= 1) {
    const j = Math.floor(Math.random() * (i + 1));
    const tmp = deck[i];
    deck[i] = deck[j];
    deck[j] = tmp;
  }
  return {
    deck: deck.map((card, idx) => ({ ...card, idx })),
    open: [],
    done: {},
    moves: 0,
    busy: false,
  };
}

function renderMemory(pane) {
  if (!memState) memState = newMemory();
  const stateRef = memState;
  const left = stateRef.deck.length - Object.keys(stateRef.done).length;
  const head = el('div', { class: 'game-stat' },
    el('span', { text: 'Осталось пар: ' + Math.ceil(left / 2) + ' · ходов: ' + stateRef.moves }),
    el('button', {
      class: 'btn btn-tonal btn-mini', type: 'button',
      onclick: () => { memState = newMemory(); renderGame(); },
    }, 'Заново'));
  const grid = el('div', { class: 'mem-grid' });
  for (const card of stateRef.deck) {
    const open = stateRef.open.includes(card.idx) || stateRef.done[card.idx];
    const btn = el('button', {
      class: 'mem-card' + (stateRef.done[card.idx] ? ' is-done' : open ? ' is-open' : ''),
      type: 'button',
      'aria-label': 'Карточка ' + (card.idx + 1),
    }, open ? card.face : '?');
    btn.addEventListener('click', () => memClick(card));
    grid.append(btn);
  }
  pane.append(head, grid);
}

function memClick(card) {
  const current = memState;
  if (!current || current.busy) return;
  if (current.done[card.idx] || current.open.includes(card.idx)) return;
  current.open.push(card.idx);
  if (current.open.length < 2) {
    renderGame();
    return;
  }
  current.moves += 1;
  current.busy = true;
  const [a, b] = current.open;
  if (current.deck[a].id === current.deck[b].id) {
    current.done[a] = true;
    current.done[b] = true;
    current.open = [];
    current.busy = false;
    const finished = Object.keys(current.done).length === current.deck.length;
    renderGame();
    if (finished) toast('Все пары найдены за ' + current.moves + ' ходов!');
    return;
  }
  renderGame();
  const timer = setTimeout(() => {
    current.open = [];
    current.busy = false;
    renderGame();
  }, 680);
  gameTimers.push(timer);
}

/* реакция */
function renderReaction(pane, message) {
  let best = 0;
  try { best = Number(localStorage.getItem(REACT_KEY) || 0); } catch (err) { best = 0; }
  const head = el('div', { class: 'game-stat' },
    el('span', { text: 'Лучшее время: ' }, el('b', { text: best ? best + ' мс' : '—' })),
    el('button', {
      class: 'btn btn-tonal btn-mini', type: 'button',
      onclick: () => {
        try { localStorage.removeItem(REACT_KEY); } catch (err) { /* ignore */ }
        renderGame();
      },
    }, 'Сброс'));
  const box = el('div', { class: 'react-box' },
    el('span', { text: message || 'Нажмите «Старт»: зелёный круг появится в случайном месте.' }));
  const start = el('button', { class: 'btn btn-filled btn-block', type: 'button' }, 'Старт');
  start.style.marginTop = '10px';
  start.addEventListener('click', () => startReaction(box));
  pane.append(head, box, start);
}

function startReaction(box) {
  clearGameTimers();
  box.replaceChildren(el('span', { text: 'Приготовьтесь…' }));
  const timer = setTimeout(() => {
    const size = 66;
    const maxLeft = Math.max(0, box.clientWidth - size);
    const maxTop = Math.max(0, box.clientHeight - size);
    const target = el('button', {
      class: 'react-target', type: 'button', 'aria-label': 'Нажмите',
    });
    target.style.left = Math.round(Math.random() * maxLeft) + 'px';
    target.style.top = Math.round(Math.random() * maxTop) + 'px';
    const spawned = performance.now();
    target.addEventListener('click', (event) => {
      event.stopPropagation();
      const ms = Math.round(performance.now() - spawned);
      target.remove();
      let best = 0;
      try { best = Number(localStorage.getItem(REACT_KEY) || 0); } catch (err) { best = 0; }
      if (!best || ms < best) {
        try { localStorage.setItem(REACT_KEY, String(ms)); } catch (err) { /* ignore */ }
        toast('Новый рекорд: ' + ms + ' мс');
      } else {
        toast('Ваше время: ' + ms + ' мс');
      }
      renderGame();
    });
    box.append(target);
  }, 700 + Math.random() * 1500);
  gameTimers.push(timer);
}

/* ---------------- команда поддержки ---------------- */
const SUPPORT_AGENTS = {
  'Алексей': 'Алексей: привет! Я из команды ARPI. Опишите, что случилось — подскажу по шагам. Если вопрос срочный, пишите на vmihavoron@gmail.com.',
  'Ирина': 'Ирина: здравствуйте! Помогу с аккаунтом, подарками и ARPI Pay. Напишите, что именно не получается. Почта для деталей: vmihavoron@gmail.com.',
  'Коч братан': 'Коч братан: здарова! Если что-то сломалось или не проходит оплата — кидай скрин и подробности. Резервная почта: vmihavoron@gmail.com.',
  'Егор': 'Егор: привет! Я по технической части: звонки, Shorts, приложение на iPhone. Опишите устройство и что видите на экране. Почта: vmihavoron@gmail.com.',
};

document.querySelectorAll('#support-team [data-agent]').forEach((btn) => {
  btn.addEventListener('click', () => {
    const name = btn.dataset.agent;
    supportAdd('Позвать в чат: ' + name, 'user');
    const typing = supportTyping();
    const timer = setTimeout(() => {
      typing.remove();
      supportAdd(SUPPORT_AGENTS[name] || (name + ': здравствуйте! Чем помочь?'), 'bot');
    }, 700);
    gameTimers.push(timer);
  });
});

/* версия */
(() => {
  const version = document.querySelector('.pf-version');
  if (version) version.textContent = 'ARPI · версия 3.0';
})();

/* ============================================================
   ARPI 2.0 beta
   Палитры Material You, редактор формы иконок, лента сообщества,
   комментарии/лайки.
   ============================================================ */

const PALETTE_INFO = [
  { id: 'auto', label: 'Авто', color: 'conic-gradient(#f44336,#ffeb3b,#4caf50,#2196f3,#9c27b0,#f44336)' },
  { id: 'red', label: 'Красный', color: '#b3261e' },
  { id: 'blue', label: 'Синий', color: '#0b57d0' },
  { id: 'yellow', label: 'Жёлтый', color: '#e0b000' },
  { id: 'lime', label: 'Салатовый', color: '#7cb342' },
  { id: 'green', label: 'Зелёный', color: '#146c2e' },
  { id: 'forest', label: 'Тёмно-зелёный', color: '#12372a' },
  { id: 'rose', label: 'Розовый', color: '#e91e63' },
  { id: 'pink', label: 'Фуксия', color: '#f06292' },
  { id: 'magenta', label: 'Пурпурный', color: '#c026d3' },
  { id: 'purple', label: 'Фиолетовый', color: '#7e57c2' },
  { id: 'indigo', label: 'Индиго', color: '#3f51b5' },
  { id: 'cyan', label: 'Бирюзовый', color: '#00acc1' },
  { id: 'teal', label: 'Морской', color: '#00897b' },
  { id: 'orange', label: 'Оранжевый', color: '#f57c00' },
  { id: 'brown', label: 'Коричневый', color: '#8d6e63' },
  { id: 'graphite', label: 'Графит', color: '#546e7a' },
];
const SHAPE_INFO = [
  { id: 'squircle', label: 'Скверкл', css: 'border-radius: var(--icon-radius);' },
  { id: 'circle', label: 'Круг', css: 'border-radius: 50%;' },
  { id: 'rounded', label: 'Квадрат', css: 'border-radius: calc(var(--icon-radius) * .55);' },
  { id: 'hex', label: 'Гекс', css: 'border-radius: 0; clip-path: polygon(50% 0%, 93% 25%, 93% 75%, 50% 100%, 7% 75%, 7% 25%);' },
  { id: 'diamond', label: 'Ромб', css: 'border-radius: 0; clip-path: polygon(50% 2%, 98% 50%, 50% 98%, 2% 50%);' },
  { id: 'leaf', label: 'Лист', css: 'border-radius: 4px 50% 4px 50%;' },
];

function paletteLabel(id) {
  const hit = PALETTE_INFO.find((p) => p.id === id);
  return hit ? hit.label : 'Авто';
}

function clearDynamicColors() {
  const root = document.documentElement;
  for (const token of ['--primary', '--primary-container', '--on-primary-container',
    '--secondary-container', '--on-secondary-container', '--tertiary',
    '--tertiary-container', '--on-tertiary-container']) {
    root.style.removeProperty(token);
  }
}

function commitTheme20() {
  savePrefs();
  applyPrefs();
  if (prefs.palette === 'auto') applyDynamicColor(state.user);
  else clearDynamicColors();
  syncTheme20();
  updateProfileTheme();
}

function setPalette20(id) {
  prefs.palette = id || 'auto';
  if (prefs.palette === 'forest') prefs.theme = 'dark';
  commitTheme20();
  toast('Палитра: ' + paletteLabel(prefs.palette));
}

function setThemeMode20(mode) {
  prefs.theme = mode === 'light' || mode === 'dark' ? mode : 'auto';
  commitTheme20();
  toast('Тема: ' + (THEME_LABELS[prefs.theme] || THEME_LABELS.auto));
}

function setIconShape20(id) {
  prefs.iconShape = id || 'squircle';
  commitTheme20();
  toast('Форма иконок: ' + ((SHAPE_INFO.find((s) => s.id === prefs.iconShape) || {}).label || 'Скверкл'));
}

function setIconRadius20(value) {
  const v = Math.min(50, Math.max(4, Number(value) || 28));
  prefs.iconRadius = v;
  savePrefs();
  document.documentElement.style.setProperty('--icon-radius', v + 'px');
  const out = document.getElementById('t20-radius-val');
  if (out) out.textContent = v + ' px';
}

function setWallpaper(id) {
  prefs.wallpaper = WALLPAPER_IDS.has(id) ? id : 'forest';
  commitTheme20();
  toast('Фон: ' + (WALLPAPER_INFO.find((w) => w.id === prefs.wallpaper) || {}).label);
}

function syncTheme20() {
  const palBox = document.getElementById('t20-palettes');
  if (palBox) {
    for (const btn of palBox.querySelectorAll('[data-palette]')) {
      btn.classList.toggle('is-active', btn.dataset.palette === (prefs.palette || 'auto'));
    }
  }
  const shapeBox = document.getElementById('t20-shapes');
  if (shapeBox) {
    for (const btn of shapeBox.querySelectorAll('[data-shape]')) {
      btn.classList.toggle('is-active', btn.dataset.shape === (prefs.iconShape || 'squircle'));
    }
  }
  const modes = document.getElementById('t20-modes');
  if (modes) {
    for (const btn of modes.querySelectorAll('[data-mode]')) {
      btn.classList.toggle('is-active', btn.dataset.mode === (prefs.theme || 'auto'));
    }
  }
  const wallBox = document.getElementById('t20-wallpapers');
  if (wallBox) {
    for (const btn of wallBox.querySelectorAll('[data-wallpaper]')) {
      btn.classList.toggle('is-active', btn.dataset.wallpaper === (prefs.wallpaper || 'forest'));
    }
  }
  const range = document.getElementById('t20-radius');
  if (range) range.value = String(Math.min(50, Math.max(4, Number(prefs.iconRadius) || 28)));
  const out = document.getElementById('t20-radius-val');
  if (out) out.textContent = (Math.min(50, Math.max(4, Number(prefs.iconRadius) || 28))) + ' px';
  renderThemePreview();
}

function renderThemePreview() {
  const box = document.getElementById('t20-preview');
  if (!box) return;
  box.replaceChildren();
  const av = el('div', { class: 'avatar t20-preview-avatar' });
  const u = state.user || { name: 'ARPI', id: 1 };
  paintAvatar(av, u.name, u.id, false, u.avatar || '', u.avatar_icon || '', u.avatar_frame || '', u.vip_frame_gif || '');
  box.append(
    av,
    el('button', { class: 'icon-btn', type: 'button', title: 'Иконка' }, svgIcon('i-heart')),
    el('button', { class: 'btn btn-filled t20-preview-btn', type: 'button', text: 'Кнопка' }),
    el('span', { class: 'chip', text: 'Material You' }),
  );
}

function openTheme20() {
  syncTheme20();
  openDialog('dlg-theme20');
}

/* ---------- лента: истории, лайки, комментарии, репост ---------- */

function openStoryPreview(item) {
  const nodes = [];
  if (item.post.image) nodes.push(el('img', { class: 'story-preview-img', src: item.post.image, alt: '' }));
  nodes.push(infoText(item.post.text || 'Без текста'));
  nodes.push(el('small', { class: 'muted', text: fmtTime(item.post.created_at) }));
  nodes.push(el('button', {
    class: 'btn btn-tonal', type: 'button', text: 'Открыть комментарии',
    onclick: () => { closeDialogs(); openPostComments(item.post); },
  }));
  infoDialog('История · ' + item.user.name, item.user.username ? '@' + item.user.username : '', nodes);
}

function renderFeedStories() {
  const box = document.getElementById('feed-stories');
  if (!box) return;
  if (state.view !== 'home' || !state.user) {
    box.hidden = true;
    box.replaceChildren();
    return;
  }
  const seen = new Set([state.user.id]);
  const authors = [];
  for (const post of state.posts || []) {
    if (!post.user || seen.has(post.user.id)) continue;
    seen.add(post.user.id);
    authors.push({ user: post.user, post });
    if (authors.length >= 10) break;
  }
  // Если у людей ещё нет постов-историй, всё равно показываем их в оболочке историй.
  for (const user of state.users || []) {
    if (authors.length >= 10) break;
    if (!user || seen.has(user.id)) continue;
    seen.add(user.id);
    authors.push({ user, post: null });
  }
  box.hidden = false;
  box.replaceChildren();

  const mine = el('button', { class: 'feed-story is-mine', type: 'button', title: 'Мои истории', onclick: () => openStories() });
  const myAv = el('div', { class: 'avatar feed-story-av' });
  paintAvatar(myAv, state.user.name, state.user.id, false, state.user.avatar || '', state.user.avatar_icon || '', state.user.avatar_frame || '', state.user.vip_frame_gif || '');
  myAv.append(el('span', { class: 'feed-story-plus', text: '+' }));
  mine.append(myAv, el('span', { class: 'feed-story-name', text: 'Ваша история' }));
  box.append(mine);

  for (const item of authors) {
    const hasStory = !!item.post;
    const btn = el('button', {
      class: 'feed-story' + (hasStory ? '' : ' is-person'),
      type: 'button',
      title: (hasStory ? 'История · ' : 'Профиль · ') + item.user.name,
      onclick: () => (hasStory ? openStoryPreview(item) : openPublicProfile(item.user)),
    });
    const av = el('div', { class: 'avatar feed-story-av' });
    paintAvatar(av, item.user.name, item.user.id, false, item.user.avatar || '', item.user.avatar_icon || '', item.user.avatar_frame || '', item.user.vip_frame_gif || '');
    btn.append(av, el('span', { class: 'feed-story-name', text: (item.user.name || item.user.username || 'Гость').split(' ')[0] }));
    box.append(btn);
  }
}

async function togglePostLike(pid, btn) {
  try {
    const res = await api('/api/posts/' + pid + '/like', { body: {} });
    const post = (state.posts || []).find((p) => p.id === pid);
    if (post) {
      post.liked = !!res.liked;
      post.likes = Number(res.likes) || 0;
    }
    if (btn) {
      btn.classList.toggle('is-liked', !!res.liked);
      const label = btn.querySelector('span');
      if (label) label.textContent = res.likes ? String(res.likes) : 'Нравится';
    }
  } catch (err) {
    toast(err.message);
  }
}

async function sharePost(post) {
  const url = location.origin + location.pathname + '#post-' + post.id;
  const text = post.text ? post.text.slice(0, 120) : 'Пост в ARPI';
  if (navigator.share) {
    try {
      await navigator.share({ title: 'ARPI', text, url });
      return;
    } catch (err) { /* пользователь закрыл окно */ }
  }
  try {
    await navigator.clipboard.writeText(url);
    toast('Ссылка на пост скопирована');
  } catch (err) {
    toast(url);
  }
}

let postDialogPost = null;

function renderPostDialogHead(post) {
  const head = document.getElementById('post-dlg-head');
  const title = document.getElementById('post-dlg-title');
  const sub = document.getElementById('post-dlg-sub');
  if (title) title.textContent = 'Комментарии';
  if (sub) sub.textContent = post && post.text ? post.text.slice(0, 140) : 'Обсуждение поста';
  if (!head) return;
  head.replaceChildren();
  if (!post) return;
  const av = el('div', { class: 'avatar avatar-sm' });
  paintAvatar(av, post.user.name, post.user.id, false, post.user.avatar || '', post.user.avatar_icon || '', post.user.avatar_frame || '', post.user.vip_frame_gif || '');
  head.append(av, el('div', { class: 'post-dlg-author' },
    el('b', { text: post.user.name }),
    el('small', { text: post.user.username ? '@' + post.user.username : fmtTime(post.created_at) })));
}

async function openPostComments(post) {
  postDialogPost = post;
  renderPostDialogHead(post);
  const list = document.getElementById('post-comments-list');
  if (list) list.replaceChildren(el('div', { class: 'empty-list', text: 'Загружаем комментарии…' }));
  openDialog('dlg-post');
  await loadPostComments(post.id);
}

async function loadPostComments(pid) {
  const list = document.getElementById('post-comments-list');
  if (!list) return;
  try {
    const { comments } = await api('/api/posts/' + pid + '/comments');
    if (!postDialogPost || postDialogPost.id !== pid) return;
    list.replaceChildren();
    if (!comments.length) {
      list.append(el('div', { class: 'empty-list', text: 'Пока нет комментариев. Напишите первый!' }));
      return;
    }
    for (const c of comments) {
      const row = el('div', { class: 'post-comment' + (c.mine ? ' is-mine' : '') });
      const av = el('div', { class: 'avatar avatar-sm' });
      paintAvatar(av, c.user.name, c.user.id, false, c.user.avatar || '', c.user.avatar_icon || '', '');
      enableAvatarProfile(av, c.user);
      row.append(av, el('div', { class: 'post-comment-body' },
        el('div', { class: 'post-comment-top' },
          el('b', { text: c.user.name }),
          el('small', { text: fmtTime(c.created_at) })),
        el('p', { text: c.text })));
      list.append(row);
    }
    list.scrollTop = list.scrollHeight;
  } catch (err) {
    list.replaceChildren(el('div', { class: 'empty-list', text: err.message }));
  }
}

async function sendPostComment(event) {
  event.preventDefault();
  const input = document.getElementById('post-comment-input');
  const text = input ? input.value.trim() : '';
  if (!text || !postDialogPost) return;
  const pid = postDialogPost.id;
  if (input) input.value = '';
  try {
    await api('/api/posts/' + pid + '/comments', { body: { text } });
    const post = (state.posts || []).find((p) => p.id === pid);
    if (post) post.comments = (post.comments || 0) + 1;
    await loadPostComments(pid);
    renderList(true);
  } catch (err) {
    toast(err.message);
    if (input) input.value = text;
  }
}

/* ---------- подключаем обработчики 2.0 ---------- */

(() => {
  const palBox = document.getElementById('t20-palettes');
  if (palBox && !palBox.dataset.wired) {
    palBox.dataset.wired = '1';
    for (const info of PALETTE_INFO) {
      const btn = el('button', { class: 't20-palette', type: 'button', 'data-palette': info.id },
        el('i', { class: 't20-dot', style: 'background:' + info.color }),
        el('span', { text: info.label }));
      btn.addEventListener('click', () => setPalette20(info.id));
      palBox.append(btn);
    }
  }
  const shapeBox = document.getElementById('t20-shapes');
  if (shapeBox && !shapeBox.dataset.wired) {
    shapeBox.dataset.wired = '1';
    for (const info of SHAPE_INFO) {
      const btn = el('button', { class: 't20-shape', type: 'button', 'data-shape': info.id },
        el('i', { class: 't20-shape-box', style: info.css }),
        el('span', { text: info.label }));
      btn.addEventListener('click', () => setIconShape20(info.id));
      shapeBox.append(btn);
    }
  }
  const wallBox = document.getElementById('t20-wallpapers');
  if (wallBox && !wallBox.dataset.wired) {
    wallBox.dataset.wired = '1';
    for (const info of WALLPAPER_INFO) {
      const btn = el('button', { class: 't20-wallpaper', type: 'button', 'data-wallpaper': info.id },
        el('i', { style: 'background:' + info.css }),
        el('span', { text: info.label }));
      btn.addEventListener('click', () => setWallpaper(info.id));
      wallBox.append(btn);
    }
  }
  const modes = document.getElementById('t20-modes');
  if (modes && !modes.dataset.wired) {
    modes.dataset.wired = '1';
    for (const mode of ['auto', 'light', 'dark']) {
      const btn = el('button', {
        class: 'mode-btn', type: 'button', 'data-mode': mode,
        text: THEME_LABELS[mode],
      });
      btn.addEventListener('click', () => setThemeMode20(mode));
      modes.append(btn);
    }
  }
  const range = document.getElementById('t20-radius');
  if (range) range.addEventListener('input', (event) => setIconRadius20(event.target.value));
  const reset = document.getElementById('t20-reset');
  if (reset) {
    reset.addEventListener('click', () => {
      prefs.palette = 'auto';
      prefs.iconShape = 'squircle';
      prefs.iconRadius = 28;
      prefs.wallpaper = 'forest';
      commitTheme20();
      toast('Стиль сброшен');
    });
  }
  const form = document.getElementById('post-comment-form');
  if (form) form.addEventListener('submit', sendPostComment);
  syncTheme20();
})();

/* ============================================================
   ARPI 30 — счётчик дней, Избранное, QR-вход, магазин тем,
   общая доска и реклама мессенджера
   ============================================================ */

/* ---------- дни подряд ---------- */
function applyStreak(dmId, streak, badge) {
  const days = Number(streak) || 0;
  const mark = Number(badge) || 0;
  const item = state.dms.find((d) => d.id === dmId);
  if (item) { item.streak = days; item.streak_badge = mark; }
  if (state.active && state.active.kind === 'dm' && state.active.id === dmId) {
    state.active.data.streak = days;
    state.active.data.streak_badge = mark;
    renderChatSub(state.active.data);
  }
  renderList();
}

/* ---------- Избранное: личный чат с самим собой ---------- */
async function ensureFavorites() {
  if (!state.user) return null;
  const existing = state.dms.find((d) => d.self || (d.peer && d.peer.id === state.user.id));
  if (existing) return existing;
  try {
    const { dm } = await api('/api/dm', { body: { user_id: state.user.id } });
    if (dm && !state.dms.some((d) => d.id === dm.id)) state.dms.unshift(dm);
    renderList();
    return dm || null;
  } catch (e) {
    return null;
  }
}

async function openFavoritesChat() {
  closeProfileScreen();
  let dm = state.dms.find((d) => d.self || (d.peer && state.user && d.peer.id === state.user.id));
  if (!dm) dm = await ensureFavorites();
  if (!dm) return toast('Не удалось открыть «Избранное»');
  setView('chats');
  openDm(dm);
}

/* ---------- копирование ---------- */
async function copyText(text, okMessage) {
  try {
    if (navigator.clipboard && window.isSecureContext) {
      await navigator.clipboard.writeText(text);
    } else {
      const ta = el('textarea', { style: 'position:fixed;left:-9999px;top:0;opacity:0' });
      ta.value = text;
      document.body.append(ta);
      ta.select();
      document.execCommand('copy');
      ta.remove();
    }
    if (okMessage) toast(okMessage);
    return true;
  } catch (e) {
    toast('Не удалось скопировать');
    return false;
  }
}

/* ---------- вход по QR-коду / коду с другого устройства ---------- */
let qrTokenValue = '';

function paintQrBox(text) {
  const box = document.getElementById('qr-box');
  if (!box) return;
  box.replaceChildren();
  if (window.QRCode) {
    try {
      new QRCode(box, {
        text: String(text), width: 200, height: 200,
        colorDark: '#101014', colorLight: '#ffffff',
        correctLevel: QRCode.CorrectLevel.M,
      });
      return;
    } catch (e) { /* запасной вариант ниже */ }
  }
  box.append(el('div', {
    class: 'qr-fallback',
    text: 'QR недоступен — скопируйте код ниже и введите его на другом устройстве.',
  }));
}

async function issueLoginToken() {
  const box = document.getElementById('qr-box');
  const tokenNode = document.getElementById('qr-token');
  if (box) {
    box.replaceChildren();
    box.append(el('span', { class: 'qr-fallback', text: 'Генерируем код…' }));
  }
  try {
    const res = await api('/api/auth/token', { body: {} });
    qrTokenValue = res.token || '';
    if (tokenNode) tokenNode.textContent = qrTokenValue;
    paintQrBox(location.origin + '/?login_token=' + qrTokenValue);
    return qrTokenValue;
  } catch (e) {
    if (tokenNode) tokenNode.textContent = '—';
    if (box) box.replaceChildren(el('div', { class: 'qr-fallback', text: e.message }));
    toast(e.message);
    return '';
  }
}

async function openQrLogin() {
  closeProfileScreen();
  openDialog('dlg-qr');
  await issueLoginToken();
}

const qrCopyBtn = document.getElementById('qr-copy');
if (qrCopyBtn) qrCopyBtn.addEventListener('click', () => copyText(qrTokenValue, 'Код скопирован'));
const qrNewBtn = document.getElementById('qr-new');
if (qrNewBtn) qrNewBtn.addEventListener('click', issueLoginToken);

const authCodeBtn = document.getElementById('auth-code');
if (authCodeBtn) {
  authCodeBtn.addEventListener('click', () => {
    const input = document.getElementById('code-input');
    if (input) input.value = '';
    openDialog('dlg-code');
  });
}

const authInviteBtn = document.getElementById('auth-invite');
if (authInviteBtn) authInviteBtn.addEventListener('click', openInvite);

const codeSubmitBtn = document.getElementById('code-submit');
if (codeSubmitBtn) {
  codeSubmitBtn.addEventListener('click', async () => {
    const input = document.getElementById('code-input');
    const token = ((input && input.value) || '').trim();
    if (!token) return toast('Введите код с другого устройства');
    codeSubmitBtn.disabled = true;
    try {
      const payload = await api('/api/auth/token/login', { body: { token } });
      state.user = payload.user;
      closeDialogs();
      await enterApp();
      toast('Вы вошли по коду, ' + payload.user.name + '!');
    } catch (e) {
      toast(e.message);
    } finally {
      codeSubmitBtn.disabled = false;
    }
  });
}

/* ---------- магазин тем сообщества ---------- */
const THEME_PALETTES_OK = ['auto', 'red', 'blue', 'yellow', 'lime', 'green', 'forest', 'rose', 'pink', 'magenta', 'purple', 'indigo', 'cyan', 'teal', 'orange', 'brown', 'graphite'];

function themeSwatchColors(palette) {
  const hit = PALETTE_INFO.find((p) => p.id === palette);
  if (hit && hit.id !== 'auto') return [hit.color, '#1c1b1f', '#e7e0ec'];
  return ['#b3261e', '#e0b000', '#7cb342', '#146c2e', '#0b57d0', '#9c27b0'];
}

function themeShareLink(code) {
  return location.origin + '/?theme=' + encodeURIComponent(code);
}

function applyCommunityTheme(t) {
  if (!t) return;
  if (t.mode === 'light' || t.mode === 'dark') prefs.theme = t.mode;
  if (PALETTE_INFO.some((p) => p.id === t.palette)) prefs.palette = t.palette;
  if (SHAPE_INFO.some((s) => s.id === t.icon_shape)) prefs.iconShape = t.icon_shape;
  const radius = Number(t.icon_radius);
  if (radius) prefs.iconRadius = Math.min(50, Math.max(4, radius));
  if (FONT_STACKS[t.font]) prefs.font = t.font;
  savePrefs();
  applyPrefs();
  updateProfileTheme();
  applyDynamicColor(state.user);
  if (document.getElementById('t20-preview')) syncTheme20();
  toast('Тема «' + t.name + '» применена');
}

function renderThemeStore(themes) {
  const list = document.getElementById('theme-list');
  if (!list) return;
  list.replaceChildren();
  if (!themes.length) {
    list.append(el('div', {
      class: 'theme-empty',
      text: 'Пока нет тем. Опубликуйте свою — она сразу появится у всех в ARPI.',
    }));
    return;
  }
  for (const t of themes) {
    const sw = el('div', { class: 'theme-swatches' });
    for (const color of themeSwatchColors(t.palette)) sw.append(el('i', { style: 'background:' + color }));
    list.append(el('div', { class: 'theme-card' },
      sw,
      el('div', { class: 'theme-body' },
        el('b', { text: t.name }),
        el('small', { text: (t.mode === 'light' ? 'Светлая' : 'Тёмная') + ' · ' +
          (paletteLabel(t.palette) || t.palette) + ' · ' + t.code }),
      ),
      el('button', {
        class: 'btn btn-tonal btn-sm', type: 'button', text: 'Применить',
        onclick: () => applyCommunityTheme(t),
      }),
      el('button', {
        class: 'icon-btn', type: 'button', title: 'Скопировать ссылку на тему',
        onclick: () => copyText(themeShareLink(t.code), 'Ссылка на тему скопирована'),
      }, svgIcon('i-copy')),
    ));
  }
}

async function openThemeStore() {
  openDialog('dlg-themes');
  const list = document.getElementById('theme-list');
  if (list) list.replaceChildren(el('div', { class: 'theme-empty', text: 'Загружаем темы…' }));
  try {
    const res = await api('/api/themes');
    renderThemeStore(res.themes || []);
  } catch (e) {
    if (list) list.replaceChildren(el('div', { class: 'theme-empty', text: e.message }));
  }
}

const themeStoreBtn = document.getElementById('t20-store');
if (themeStoreBtn) themeStoreBtn.addEventListener('click', openThemeStore);

const themePublishBtn = document.getElementById('theme-publish');
if (themePublishBtn) {
  themePublishBtn.addEventListener('click', async () => {
    const nameInput = document.getElementById('theme-name');
    const name = ((nameInput && nameInput.value) || '').trim();
    if (name.length < 2) return toast('Название темы — от 2 символов');
    themePublishBtn.disabled = true;
    try {
      const res = await api('/api/themes', {
        body: {
          name,
          palette: THEME_PALETTES_OK.includes(prefs.palette) ? prefs.palette : 'auto',
          mode: resolvedTheme(),
          icon_shape: SHAPE_INFO.some((s) => s.id === prefs.iconShape) ? prefs.iconShape : 'squircle',
          icon_radius: Number(prefs.iconRadius) || 28,
          font: FONT_STACKS[prefs.font] ? prefs.font : 'system',
        },
      });
      if (nameInput) nameInput.value = '';
      toast('Тема «' + res.theme.name + '» опубликована · код ' + res.theme.code);
      openThemeStore();
    } catch (e) {
      toast(e.message);
    } finally {
      themePublishBtn.disabled = false;
    }
  });
}

/* ---------- общая доска ---------- */
let boardScope = '';
let boardStrokes = [];
let boardDrawing = false;
let boardCurrent = null;
let boardTimer = null;
let boardSaveTimer = 0;
let boardLocalAt = 0;
const boardImages = new Map();

function boardCanvas() { return document.getElementById('board-canvas'); }

function boardScopeFor(active) {
  if (!active) return '';
  if (active.kind === 'dm') return 'dm:' + active.id;
  if (active.kind === 'group') return 'group:' + active.id;
  if (active.kind === 'channel') return 'channel:' + active.id;
  return '';
}

function boardLabel(active) {
  if (!active) return '';
  if (active.kind === 'dm') {
    return active.data.self ? 'Избранное' : ((active.data.peer && active.data.peer.name) || 'Личный чат');
  }
  return (active.data && active.data.name) || '';
}

function getBoardImage(src) {
  if (boardImages.has(src)) return boardImages.get(src);
  const img = new Image();
  img.src = src;
  boardImages.set(src, img);
  return img;
}

function drawStroke(ctx, stroke) {
  if (!stroke) return;
  const W = ctx.canvas.width;
  const H = ctx.canvas.height;
  if (stroke.img) {
    const img = getBoardImage(stroke.img);
    if (img.complete && img.naturalWidth) {
      const w = (Number(stroke.s) || 0.4) * W;
      const h = w * (img.naturalHeight / img.naturalWidth);
      ctx.drawImage(img, (Number(stroke.x) || 0.5) * W - w / 2,
        (Number(stroke.y) || 0.5) * H - h / 2, w, h);
    } else if (!img.complete) {
      img.addEventListener('load', paintBoard, { once: true });
    }
    return;
  }
  const pts = stroke.p || [];
  if (pts.length < 4) return;
  ctx.strokeStyle = stroke.c || '#000000';
  ctx.lineWidth = Number(stroke.w) || 4;
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';
  ctx.beginPath();
  ctx.moveTo(pts[0] * W, pts[1] * H);
  for (let i = 2; i + 1 < pts.length; i += 2) ctx.lineTo(pts[i] * W, pts[i + 1] * H);
  ctx.stroke();
}

function paintBoard() {
  const canvas = boardCanvas();
  if (!canvas) return;
  const ctx = canvas.getContext('2d');
  ctx.clearRect(0, 0, canvas.width, canvas.height);
  ctx.fillStyle = '#ffffff';
  ctx.fillRect(0, 0, canvas.width, canvas.height);
  for (const stroke of boardStrokes) drawStroke(ctx, stroke);
  if (boardDrawing && boardCurrent) drawStroke(ctx, boardCurrent);
}

async function loadBoard() {
  if (!boardScope) return;
  try {
    const res = await api('/api/boards/' + boardScope);
    boardStrokes = Array.isArray(res.strokes) ? res.strokes : [];
    boardLocalAt = Number(res.updated_at) || 0;
    paintBoard();
  } catch (e) {
    toast(e.message);
  }
}

async function saveBoard() {
  boardSaveTimer = 0;
  if (!boardScope) return;
  const status = document.getElementById('board-status');
  try {
    const res = await api('/api/boards/' + boardScope, { body: { strokes: boardStrokes } });
    boardLocalAt = Number(res.updated_at) || Date.now();
    if (status) status.textContent = 'Сохранено';
  } catch (e) {
    if (status) status.textContent = 'Не сохранено';
    toast(e.message);
  }
}

function scheduleBoardSave() {
  if (boardSaveTimer) clearTimeout(boardSaveTimer);
  boardSaveTimer = setTimeout(saveBoard, 700);
}

async function pollBoard() {
  const dlg = document.getElementById('dlg-board');
  if (!dlg || dlg.hidden) { stopBoardPoll(); return; }
  if (!boardScope || boardDrawing || boardSaveTimer) return;
  try {
    const res = await api('/api/boards/' + boardScope);
    const at = Number(res.updated_at) || 0;
    if (at > boardLocalAt) {
      boardStrokes = Array.isArray(res.strokes) ? res.strokes : [];
      boardLocalAt = at;
      paintBoard();
      const status = document.getElementById('board-status');
      if (status) status.textContent = 'Обновлено';
    }
  } catch (e) { /* следующая попытка */ }
}

function startBoardPoll() {
  if (boardTimer) return;
  boardTimer = setInterval(pollBoard, 1600);
}

function stopBoardPoll() {
  if (boardTimer) {
    clearInterval(boardTimer);
    boardTimer = null;
  }
}

async function openBoard() {
  const active = state.active;
  if (!active) return toast('Сначала откройте чат');
  boardScope = boardScopeFor(active);
  if (!boardScope) return toast('Доска доступна в чатах, группах и каналах');
  const sub = document.getElementById('board-sub');
  if (sub) {
    sub.textContent = 'Общая доска · ' + boardLabel(active) +
      '. Рисуйте вместе — участники чата видят изменения в реальном времени.';
  }
  const status = document.getElementById('board-status');
  if (status) status.textContent = '';
  boardStrokes = [];
  boardDrawing = false;
  boardCurrent = null;
  paintBoard();
  openDialog('dlg-board');
  await loadBoard();
  startBoardPoll();
}

(() => {
  const canvas = boardCanvas();
  if (!canvas) return;
  const point = (event) => {
    const rect = canvas.getBoundingClientRect();
    return [
      Math.min(1, Math.max(0, (event.clientX - rect.left) / (rect.width || 1))),
      Math.min(1, Math.max(0, (event.clientY - rect.top) / (rect.height || 1))),
    ];
  };
  canvas.addEventListener('pointerdown', (event) => {
    if (!boardScope) return;
    event.preventDefault();
    try { canvas.setPointerCapture(event.pointerId); } catch (e) { /* ignore */ }
    const colorInput = document.getElementById('board-color');
    const sizeInput = document.getElementById('board-size');
    boardDrawing = true;
    boardCurrent = {
      c: (colorInput && colorInput.value) || '#d0bcff',
      w: Number(sizeInput && sizeInput.value) || 5,
      p: point(event),
    };
    paintBoard();
    drawStroke(canvas.getContext('2d'), boardCurrent);
  });
  canvas.addEventListener('pointermove', (event) => {
    if (!boardDrawing || !boardCurrent) return;
    const [x, y] = point(event);
    const pts = boardCurrent.p;
    const lx = pts[pts.length - 2];
    const ly = pts[pts.length - 1];
    if (Math.abs(x - lx) < 0.002 && Math.abs(y - ly) < 0.002) return;
    pts.push(x, y);
    drawStroke(canvas.getContext('2d'), boardCurrent);
  });
  const finishStroke = () => {
    if (!boardDrawing || !boardCurrent) return;
    boardDrawing = false;
    if (boardCurrent.p.length >= 4) boardStrokes.push(boardCurrent);
    boardCurrent = null;
    paintBoard();
    scheduleBoardSave();
  };
  canvas.addEventListener('pointerup', finishStroke);
  canvas.addEventListener('pointercancel', finishStroke);
  canvas.addEventListener('pointerleave', finishStroke);

  const clearBtn = document.getElementById('board-clear');
  if (clearBtn) {
    clearBtn.addEventListener('click', () => {
      if (!boardStrokes.length) return toast('Доска уже пустая');
      boardStrokes = [];
      paintBoard();
      scheduleBoardSave();
      toast('Доска очищена');
    });
  }

  const memeBtn = document.getElementById('board-meme');
  const memeFile = document.getElementById('board-meme-file');
  if (memeBtn && memeFile) {
    memeBtn.addEventListener('click', () => memeFile.click());
    memeFile.addEventListener('change', async (event) => {
      const file = event.target.files && event.target.files[0];
      event.target.value = '';
      if (!file || !boardScope) return;
      try {
        const data = await shrinkImage(file, 480);
        boardStrokes.push({ img: data, x: 0.5, y: 0.5, s: 0.55 });
        paintBoard();
        scheduleBoardSave();
        toast('Мем добавлен на доску');
      } catch (e) {
        toast(e.message);
      }
    });
  }
})();

/* ---------- реклама и приглашения ---------- */
function inviteLink() {
  return location.origin + '/?ref=' + (state.user ? state.user.id : '0');
}

function inviteText() {
  return 'ARPI — мессенджер в стиле Material You: голосовые с живой волной, ' +
    'общая доска для рисунков и мемов, темы от сообщества, вход по QR-коду, ' +
    'счётчик дней общения и многое другое. Заходи: ' + inviteLink();
}

function paintInviteQr() {
  const box = document.getElementById('invite-qr');
  if (!box) return;
  box.replaceChildren();
  const link = inviteLink();
  if (window.QRCode) {
    try {
      new QRCode(box, {
        text: link, width: 168, height: 168,
        colorDark: '#101014', colorLight: '#ffffff',
        correctLevel: QRCode.CorrectLevel.M,
      });
      return;
    } catch (e) { /* ниже текстовая версия */ }
  }
  box.append(el('div', { class: 'qr-fallback', text: link }));
}

function openInvite() {
  closeProfileScreen();
  const link = inviteLink();
  const input = document.getElementById('invite-link');
  if (input) input.value = link;
  const ad = document.getElementById('invite-ad');
  if (ad) ad.textContent = inviteText();
  openDialog('dlg-invite');
  paintInviteQr();
}

const inviteCopyBtn = document.getElementById('invite-copy');
if (inviteCopyBtn) {
  inviteCopyBtn.addEventListener('click', () => copyText(inviteLink(), 'Ссылка скопирована'));
}
const inviteAdBtn = document.getElementById('invite-ad-copy');
if (inviteAdBtn) {
  inviteAdBtn.addEventListener('click', () => copyText(inviteText(), 'Рекламный текст скопирован'));
}
const inviteTgBtn = document.getElementById('invite-tg');
if (inviteTgBtn) {
  inviteTgBtn.addEventListener('click', () => {
    window.open('https://t.me/share/url?url=' + encodeURIComponent(inviteLink()) +
      '&text=' + encodeURIComponent(inviteText()), '_blank', 'noopener');
  });
}
const inviteWaBtn = document.getElementById('invite-wa');
if (inviteWaBtn) {
  inviteWaBtn.addEventListener('click', () => {
    window.open('https://wa.me/?text=' + encodeURIComponent(inviteText()), '_blank', 'noopener');
  });
}
const inviteVkBtn = document.getElementById('invite-vk');
if (inviteVkBtn) {
  inviteVkBtn.addEventListener('click', () => {
    window.open('https://vk.com/share.php?url=' + encodeURIComponent(inviteLink()) +
      '&title=' + encodeURIComponent('ARPI — мессенджер'), '_blank', 'noopener');
  });
}

/* ---------- запуск ARPI 30: ссылки ?login_token, ?theme, ?ref ---------- */
(async function arpiBoot30() {
  let params;
  try { params = new URLSearchParams(location.search); } catch (e) { return; }
  const loginToken = (params.get('login_token') || '').trim();
  const themeCode = (params.get('theme') || '').trim();
  const ref = (params.get('ref') || '').trim();
  if (ref) {
    try { localStorage.setItem('arpi.ref', ref.slice(0, 32)); } catch (e) { /* ignore */ }
  }
  if (loginToken || themeCode) {
    try { history.replaceState({}, document.title, location.pathname); } catch (e) { /* ignore */ }
  }

  // Ждём, пока init() решит, есть ли активная сессия.
  for (let i = 0; i < 150 && !state.user && !state.authShown; i++) {
    await new Promise((resolve) => setTimeout(resolve, 40));
  }

  if (themeCode) {
    try {
      const res = await api('/api/themes');
      const hit = (res.themes || []).find((t) => t.code === themeCode);
      if (hit) applyCommunityTheme(hit);
      else toast('Тема не найдена в магазине');
    } catch (e) { /* ignore */ }
  }

  if (loginToken && !state.user) {
    try {
      const payload = await api('/api/auth/token/login', { body: { token: loginToken } });
      state.user = payload.user;
      await enterApp();
      toast('Вы вошли по коду с другого устройства');
    } catch (e) {
      toast(e.message || 'Код входа недействителен или истёк');
    }
  }
})();

/* ============================================================
   ARPI 3.0 — общая мем-доска, рисовалка и секретный режим желаний
   ============================================================ */
function memeTimeLabel(ts) {
  if (!ts) return '';
  const diff = Math.max(0, Date.now() - ts);
  const m = Math.floor(diff / 60000);
  if (m < 1) return 'только что';
  if (m < 60) return m + ' мин назад';
  const h = Math.floor(m / 60);
  if (h < 24) return h + ' ч назад';
  const d = Math.floor(h / 24);
  if (d < 30) return d + ' дн назад';
  try { return new Date(ts).toLocaleDateString('ru-RU'); } catch (e) { return ''; }
}

function updateMemeEmpty() {
  const grid = document.getElementById('pf-meme-grid');
  const empty = document.getElementById('pf-meme-empty');
  if (!grid || !empty) return;
  empty.hidden = grid.children.length > 0;
  if (!grid.children.length) empty.textContent = 'Пока пусто. Загрузите первый мем!';
}

function memeCard(m) {
  const card = el('div', { class: 'meme-card', 'data-id': m.id });
  card.append(el('img', { src: m.image, alt: m.caption || 'Мем', loading: 'lazy' }));
  const author = m.author || {};
  const meta = el('div', { class: 'meme-meta' },
    el('b', { text: author.name || 'ARPI' }),
    el('span', { text: (m.caption ? m.caption + ' · ' : '') + memeTimeLabel(m.created_at) }),
  );
  card.append(meta);
  if (m.can_delete) {
    const del = el('button', { class: 'meme-del', type: 'button', title: 'Удалить мем', text: '×' });
    del.addEventListener('click', async (event) => {
      event.stopPropagation();
      del.disabled = true;
      try {
        await api('/api/memes/' + Number(m.id), { method: 'DELETE' });
        card.remove();
        updateMemeEmpty();
      } catch (e) { del.disabled = false; toast(e.message); }
    });
    card.append(del);
  }
  return card;
}

function renderMemes(list, append = false) {
  const grid = document.getElementById('pf-meme-grid');
  if (!grid) return;
  if (!append) grid.replaceChildren();
  for (const m of list) {
    if (!m || !m.image) continue;
    grid.append(memeCard(m));
  }
  updateMemeEmpty();
}

let memeOldest = null;
let memeBusy = false;

async function loadMemes(reset = true) {
  const grid = document.getElementById('pf-meme-grid');
  if (!grid) return;
  if (memeBusy) return;
  memeBusy = true;
  const more = document.getElementById('pf-meme-more');
  if (more) more.disabled = true;
  try {
    let url = '/api/memes?limit=21';
    if (!reset && memeOldest) url += '&before=' + memeOldest;
    const data = await api(url);
    const list = data.memes || [];
    renderMemes(list, !reset);
    if (reset) memeOldest = null;
    if (list.length) memeOldest = list[list.length - 1].id;
    if (more) {
      more.hidden = !data.has_more;
      more.disabled = false;
    }
  } catch (e) {
    const empty = document.getElementById('pf-meme-empty');
    if (empty) { empty.hidden = false; empty.textContent = 'Не удалось загрузить мемы: ' + e.message; }
    if (more) more.disabled = false;
  } finally {
    memeBusy = false;
  }
}

async function publishMeme(image, caption) {
  const data = await api('/api/memes', { body: { image, caption: caption || '' } });
  const grid = document.getElementById('pf-meme-grid');
  if (grid && data.meme) grid.prepend(memeCard(data.meme));
  updateMemeEmpty();
  return data.meme;
}

function shrinkMeme(file) {
  return new Promise((resolve, reject) => {
    if (!/^image\/(png|jpeg|webp|gif)$/.test(file.type)) {
      reject(new Error('Поддерживаются PNG, JPEG, WebP или GIF'));
      return;
    }
    if (file.size > 12 * 1024 * 1024) {
      reject(new Error('Файл слишком большой (максимум 12 МБ)'));
      return;
    }
    const reader = new FileReader();
    reader.onerror = () => reject(new Error('Не удалось прочитать файл'));
    reader.onload = () => {
      const image = new Image();
      image.onerror = () => reject(new Error('Не удалось открыть изображение'));
      image.onload = () => {
        const attempt = (max, quality) => {
          const scale = Math.min(1, max / Math.max(image.width, image.height));
          const canvas = document.createElement('canvas');
          canvas.width = Math.max(1, Math.round(image.width * scale));
          canvas.height = Math.max(1, Math.round(image.height * scale));
          const ctx = canvas.getContext('2d');
          ctx.fillStyle = '#ffffff';
          ctx.fillRect(0, 0, canvas.width, canvas.height);
          ctx.imageSmoothingQuality = 'high';
          ctx.drawImage(image, 0, 0, canvas.width, canvas.height);
          return canvas.toDataURL('image/jpeg', quality);
        };
        let data = attempt(720, 0.72);
        if (data.length > 220000) data = attempt(600, 0.66);
        if (data.length > 220000) data = attempt(480, 0.6);
        if (data.length > 239000) {
          reject(new Error('Картинка слишком большая, выберите другую'));
          return;
        }
        resolve(data);
      };
      image.src = reader.result;
    };
    reader.readAsDataURL(file);
  });
}

function initMemeBoard() {
  const upload = document.getElementById('pf-meme-upload');
  const fileInput = document.getElementById('pf-meme-file');
  const drawBtn = document.getElementById('pf-meme-draw');
  if (upload && fileInput && !upload.dataset.wired) {
    upload.dataset.wired = '1';
    upload.addEventListener('click', () => fileInput.click());
    fileInput.addEventListener('change', async (event) => {
      const file = event.target.files && event.target.files[0];
      event.target.value = '';
      if (!file) return;
      upload.disabled = true;
      try {
        const image = await shrinkMeme(file);
        await publishMeme(image, '');
        toast('Мем на доске!');
      } catch (e) { toast(e.message); }
      finally { upload.disabled = false; }
    });
  }
  if (drawBtn && !drawBtn.dataset.wired) {
    drawBtn.dataset.wired = '1';
    drawBtn.addEventListener('click', () => {
      initMemePen();
      openDialog('dlg-memepen');
    });
  }
  const more = document.getElementById('pf-meme-more');
  if (more && !more.dataset.wired) {
    more.dataset.wired = '1';
    more.addEventListener('click', () => loadMemes(false));
  }
}

let memePenReady = false;
function initMemePen() {
  const canvas = document.getElementById('memepen-canvas');
  if (!canvas || memePenReady) return;
  memePenReady = true;
  const ctx = canvas.getContext('2d');
  const clear = () => { ctx.fillStyle = '#ffffff'; ctx.fillRect(0, 0, canvas.width, canvas.height); };
  clear();
  let drawing = false;
  let last = null;
  const pos = (event) => {
    const rect = canvas.getBoundingClientRect();
    return {
      x: (event.clientX - rect.left) * (canvas.width / (rect.width || 1)),
      y: (event.clientY - rect.top) * (canvas.height / (rect.height || 1)),
    };
  };
  canvas.addEventListener('pointerdown', (event) => {
    event.preventDefault();
    drawing = true;
    last = pos(event);
    try { canvas.setPointerCapture(event.pointerId); } catch (e) { /* ignore */ }
  });
  canvas.addEventListener('pointermove', (event) => {
    if (!drawing || !last) return;
    const p = pos(event);
    const colorInput = document.getElementById('memepen-color');
    const sizeInput = document.getElementById('memepen-size');
    ctx.strokeStyle = (colorInput && colorInput.value) || '#111111';
    ctx.lineWidth = Number(sizeInput && sizeInput.value) || 8;
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';
    ctx.beginPath();
    ctx.moveTo(last.x, last.y);
    ctx.lineTo(p.x, p.y);
    ctx.stroke();
    last = p;
  });
  const end = () => { drawing = false; last = null; };
  canvas.addEventListener('pointerup', end);
  canvas.addEventListener('pointercancel', end);
  canvas.addEventListener('pointerleave', end);
  const clearBtn = document.getElementById('memepen-clear');
  if (clearBtn) clearBtn.addEventListener('click', clear);
  const save = document.getElementById('memepen-save');
  if (save) {
    save.addEventListener('click', async () => {
      save.disabled = true;
      try {
        const image = canvas.toDataURL('image/jpeg', 0.86);
        await publishMeme(image, 'Рисунок');
        closeDialogs();
        toast('Рисунок на доске!');
      } catch (e) { toast(e.message); }
      finally { save.disabled = false; }
    });
  }
}

if (document.readyState === 'loading') {
  document.addEventListener('DOMContentLoaded', initMemeBoard);
} else {
  initMemeBoard();
}


/* Прямые ссылки на Shorts: https://.../#short-123 */
(function initShortDeepLink() {
  function openFromHash() {
    const m = /^#short-(\d+)$/.exec(location.hash || '');
    if (!m) return true;
    if (!state.user) return false;
    openShortsById(m[1]);
    return true;
  }
  window.addEventListener('hashchange', openFromHash);
  let tries = 0;
  const timer = setInterval(() => {
    tries += 1;
    if (openFromHash() || tries > 40) clearInterval(timer);
  }, 500);
  updateShortsSoundUi();
})();
