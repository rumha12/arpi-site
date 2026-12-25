/* ARPI — игра-поздравление ко Дню матери для Татьяны */
(function () {
  'use strict';

  const $ = (id) => document.getElementById(id);
  const SCREENS = ['screen-start', 'screen-collect', 'screen-world', 'screen-final'];
  const GIFTS = [
    ['🌹', 'Роза любви'], ['🐻', 'Медведь добра'], ['💛', 'Золотое сердце'],
    ['✨', 'Звёздное небо'], ['👑', 'Королева сердец'], ['🎁', 'Подарок'],
    ['🌷', 'Тюльпаны'], ['💐', 'Букет маме']
  ];
  const FALL_EMOJI = ['🌹', '🐻', '💛', '✨', '👑', '🎁', '🌷', '💐', '🧸', '💖'];
  const KIND_WORDS = [
    'За маму!', 'Для Татьяны 💚', 'С днём матери!', 'Миша тебя любит!',
    'Самой лучшей маме!', 'Спасибо, мамочка!', 'Обнимаем крепко!', 'Ты — солнышко!'
  ];

  /* ---------- мир: хранилище подарков ---------- */
  const W = 12;
  const H = 9;
  const WALLS = new Set([
    3 + 2 * W, 3 + 3 * W, 3 + 4 * W,
    6 + 3 * W, 7 + 3 * W, 8 + 3 * W, 6 + 4 * W, 8 + 4 * W,
    2 + 6 * W, 3 + 6 * W, 4 + 6 * W,
    9 + 2 * W, 9 + 3 * W, 9 + 4 * W
  ]);
  const START = { x: 1, y: 7 };
  const KEY_AT = { x: 10, y: 1 };
  const VAULT_AT = { x: 10, y: 7 };
  const ENEMY_EMOJI = ['👾', '🦊', '🐲'];
  const DIRS = {
    ArrowUp: [0, -1], ArrowDown: [0, 1], ArrowLeft: [-1, 0], ArrowRight: [1, 0],
    w: [0, -1], s: [0, 1], a: [-1, 0], d: [1, 0],
    W: [0, -1], S: [0, 1], A: [-1, 0], D: [1, 0]
  };

  let soundOn = true;
  let audioCtx = null;
  let spawnTimer = null;
  let collectTimer = null;
  let worldTimer = null;
  let worldToastTimer = null;
  let collected = 0;
  let timeLeft = 40;
  let collectPassed = false;
  let toastTimer = null;

  let worldActive = false;
  let player = { ...START };
  let keyCell = { ...KEY_AT };
  let hasKey = false;
  let enemies = [];
  let invuln = 0;
  let playerNode = null;
  let keyNode = null;
  let vaultNode = null;
  let enemyNodes = [];

  function tone(freq, dur, type) {
    if (!soundOn) return;
    try {
      const Ctx = window.AudioContext || window.webkitAudioContext;
      if (!Ctx) return;
      if (!audioCtx) audioCtx = new Ctx();
      if (audioCtx.state === 'suspended') audioCtx.resume();
      const osc = audioCtx.createOscillator();
      const gain = audioCtx.createGain();
      osc.type = type || 'sine';
      osc.frequency.value = freq;
      gain.gain.setValueAtTime(0.045, audioCtx.currentTime);
      gain.gain.exponentialRampToValueAtTime(0.001, audioCtx.currentTime + dur);
      osc.connect(gain).connect(audioCtx.destination);
      osc.start();
      osc.stop(audioCtx.currentTime + dur);
    } catch (_) { /* звук необязателен */ }
  }

  function show(id) {
    SCREENS.forEach((sid) => {
      const node = $(sid);
      if (!node) return;
      const active = sid === id;
      node.hidden = !active;
      node.classList.toggle('is-active', active);
    });
    window.scrollTo({ top: 0, behavior: 'smooth' });
  }

  function clearAll() {
    if (spawnTimer) { clearInterval(spawnTimer); spawnTimer = null; }
    if (collectTimer) { clearInterval(collectTimer); collectTimer = null; }
    if (worldTimer) { clearInterval(worldTimer); worldTimer = null; }
    if (toastTimer) { clearTimeout(toastTimer); toastTimer = null; }
    if (worldToastTimer) { clearTimeout(worldToastTimer); worldToastTimer = null; }
    worldActive = false;
    const pf = $('playfield');
    if (pf) pf.querySelectorAll('.fall-item, .burst').forEach((n) => n.remove());
  }

  function toast(text) {
    const node = $('collect-toast');
    if (!node) return;
    node.textContent = text;
    node.classList.add('show');
    if (toastTimer) clearTimeout(toastTimer);
    toastTimer = setTimeout(() => node.classList.remove('show'), 850);
  }

  function worldToast(text) {
    const node = $('world-toast');
    if (!node) return;
    node.textContent = text;
    node.classList.add('show');
    if (worldToastTimer) clearTimeout(worldToastTimer);
    worldToastTimer = setTimeout(() => node.classList.remove('show'), 1300);
  }

  /* ---------- Уровень 1: собираем подарки ---------- */

  function startCollect() {
    clearAll();
    collected = 0;
    timeLeft = 40;
    collectPassed = false;
    $('collect-count').textContent = '0';
    $('collect-progress').style.width = '0%';
    $('collect-time').textContent = String(timeLeft);
    $('collect-overlay').hidden = true;
    $('collect-toast').classList.remove('show');
    const pf = $('playfield');
    pf.style.setProperty('--drop', (pf.clientHeight + 80) + 'px');
    show('screen-collect');
    spawnItem();
    spawnItem();
    spawnTimer = setInterval(spawnItem, 520);
    collectTimer = setInterval(tick, 1000);
  }

  function spawnItem() {
    const pf = $('playfield');
    if (!pf || !pf.isConnected || pf.querySelectorAll('.fall-item').length >= 8) return;
    const node = document.createElement('span');
    node.className = 'fall-item';
    node.textContent = FALL_EMOJI[Math.floor(Math.random() * FALL_EMOJI.length)];
    node.style.left = (6 + Math.random() * 82) + '%';
    node.style.fontSize = (27 + Math.floor(Math.random() * 13)) + 'px';
    node.style.animationDuration = (3.5 + Math.random() * 1.7) + 's';
    node.addEventListener('pointerdown', (event) => {
      event.preventDefault();
      collect(node);
    });
    node.addEventListener('animationend', () => node.remove());
    pf.appendChild(node);
  }

  function burst(x, y) {
    const pf = $('playfield');
    for (let i = 0; i < 6; i++) {
      const p = document.createElement('span');
      p.className = 'burst';
      p.textContent = ['💚', '✨', '❤️'][i % 3];
      p.style.left = x + 'px';
      p.style.top = y + 'px';
      p.style.setProperty('--dx', ((Math.random() - 0.5) * 90) + 'px');
      p.style.setProperty('--dy', ((Math.random() - 0.5) * 90) + 'px');
      pf.appendChild(p);
      setTimeout(() => p.remove(), 700);
    }
  }

  function collect(node) {
    if (!node || !node.isConnected) return;
    const pf = $('playfield');
    const r = node.getBoundingClientRect();
    const pr = pf.getBoundingClientRect();
    burst(r.left - pr.left + 14, r.top - pr.top + 14);
    node.remove();
    collected++;
    $('collect-count').textContent = String(collected);
    $('collect-progress').style.width = (Math.min(collected / 12, 1) * 100) + '%';
    toast(KIND_WORDS[Math.floor(Math.random() * KIND_WORDS.length)]);
    tone(620 + Math.random() * 180, 0.08);
    if (collected >= 12) endCollect(true);
  }

  function tick() {
    timeLeft--;
    $('collect-time').textContent = String(Math.max(timeLeft, 0));
    if (timeLeft <= 0) endCollect(false);
  }

  function endCollect(success) {
    clearAll();
    collectPassed = success;
    $('overlay-title').textContent = success ? 'Все подарки собраны!' : 'Время вышло!';
    $('overlay-text').textContent = success
      ? 'Отлично! Теперь найди ключ и отнеси его в хранилище подарков 🔑'
      : 'Ничего страшного — попробуй ещё раз, мама всё равно лучшая!';
    $('retry-btn').textContent = success ? 'Дальше →' : 'Ещё раз';
    $('collect-overlay').hidden = false;
    tone(success ? 880 : 330, success ? 0.18 : 0.12);
  }

  /* ---------- Уровень 2: 2D-мир, ключ и противники ---------- */

  function cellId(x, y) { return y * W + x; }

  function isWall(x, y) {
    return x < 0 || y < 0 || x >= W || y >= H || WALLS.has(cellId(x, y));
  }

  function same(a, b) { return a.x === b.x && a.y === b.y; }

  function placeNode(node, cell) {
    if (!node) return;
    node.style.gridColumn = String(cell.x + 1);
    node.style.gridRow = String(cell.y + 1);
  }

  function buildWorld() {
    const grid = $('world-grid');
    grid.replaceChildren();
    for (let y = 0; y < H; y++) {
      for (let x = 0; x < W; x++) {
        const cell = document.createElement('div');
        cell.className = 'world-cell';
        if (WALLS.has(cellId(x, y))) {
          cell.classList.add('wall');
          cell.textContent = (x + y) % 3 === 0 ? '🌲' : '🎄';
        } else if ((x * 7 + y * 3) % 11 === 0) {
          cell.classList.add('flower');
          cell.textContent = '🌸';
        }
        grid.appendChild(cell);
      }
    }

    const layer = $('world-entities');
    layer.replaceChildren();

    vaultNode = document.createElement('div');
    vaultNode.className = 'entity vault';
    vaultNode.textContent = '🎁';
    vaultNode.title = 'Хранилище подарков';
    layer.appendChild(vaultNode);

    keyNode = document.createElement('div');
    keyNode.className = 'entity key';
    keyNode.textContent = '🔑';
    keyNode.title = 'Ключ от хранилища';
    layer.appendChild(keyNode);

    enemyNodes = ENEMY_EMOJI.map((emoji) => {
      const n = document.createElement('div');
      n.className = 'entity enemy';
      n.textContent = emoji;
      layer.appendChild(n);
      return n;
    });

    playerNode = document.createElement('div');
    playerNode.className = 'entity player';
    playerNode.textContent = '🙂';
    playerNode.title = 'Татьяна';
    layer.appendChild(playerNode);
  }

  function renderWorld() {
    placeNode(vaultNode, VAULT_AT);
    placeNode(keyNode, keyCell);
    if (keyNode) keyNode.hidden = hasKey;
    placeNode(playerNode, player);
    playerNode.classList.toggle('hurt', invuln > 0);
    enemies.forEach((e, i) => placeNode(enemyNodes[i], e));
  }

  function randomFreeCell() {
    for (let i = 0; i < 60; i++) {
      const c = { x: Math.floor(Math.random() * W), y: Math.floor(Math.random() * H) };
      if (!isWall(c.x, c.y) && !same(c, START) && !same(c, VAULT_AT) && !same(c, KEY_AT)) return c;
    }
    return { x: 6, y: 1 };
  }

  function startWorld() {
    clearAll();
    worldActive = true;
    player = { ...START };
    keyCell = { ...KEY_AT };
    hasKey = false;
    invuln = 0;
    $('world-keys').textContent = '0';
    $('world-progress').style.width = '0%';
    $('world-steps').textContent = '0';
    const slot = $('vault-slot');
    slot.classList.remove('active');
    slot.innerHTML = '<span>🔒</span> Ключ ещё не найден';
    $('world-toast').classList.remove('show');

    buildWorld();
    enemies = [{ x: 4, y: 5 }, { x: 7, y: 6 }, { x: 5, y: 2 }]
      .map((e) => (isWall(e.x, e.y) ? randomFreeCell() : e));
    renderWorld();
    worldTimer = setInterval(enemyTick, 620);
    show('screen-world');
    worldToast('Найди ключ 🔑 и отнеси его к подарку 🎁');
    tone(520, 0.1);
  }

  function movePlayer(dx, dy) {
    if (!worldActive) return;
    const nx = player.x + dx;
    const ny = player.y + dy;
    if (isWall(nx, ny)) {
      tone(180, 0.05);
      return;
    }
    player = { x: nx, y: ny };
    if (invuln > 0) invuln--;
    $('world-steps').textContent = String(Number($('world-steps').textContent) + 1);
    tone(440 + Math.random() * 60, 0.04);
    renderWorld();
    checkKey();
    checkEnemy();
    checkVault();
  }

  function enemyTick() {
    if (!worldActive) return;
    const variants = [[0, 1], [0, -1], [1, 0], [-1, 0]];
    enemies.forEach((e) => {
      const shuffled = variants.slice().sort(() => Math.random() - 0.5);
      for (const [dx, dy] of shuffled) {
        const nx = e.x + dx;
        const ny = e.y + dy;
        if (!isWall(nx, ny)) { e.x = nx; e.y = ny; break; }
      }
    });
    renderWorld();
    checkEnemy();
  }

  function checkEnemy() {
    if (!worldActive || invuln > 0) return;
    if (enemies.some((e) => same(e, player))) {
      player = { ...START };
      invuln = 3;
      tone(200, 0.14);
      worldToast('Ой! Противник — возвращайся аккуратнее 💚');
      renderWorld();
    }
  }

  function checkKey() {
    if (!hasKey && same(player, keyCell)) {
      hasKey = true;
      $('world-keys').textContent = '1';
      $('world-progress').style.width = '50%';
      const slot = $('vault-slot');
      slot.classList.add('active');
      slot.innerHTML = '<span>🔑</span> Ключ в хранилище подарков';
      tone(920, 0.14);
      worldToast('Ключ получен! Неси его к подарку 🎁');
      renderWorld();
    }
  }

  function checkVault() {
    if (worldActive && hasKey && same(player, VAULT_AT)) {
      worldActive = false;
      if (worldTimer) { clearInterval(worldTimer); worldTimer = null; }
      vaultNode.classList.add('open');
      vaultNode.textContent = '🏰';
      $('world-progress').style.width = '100%';
      const slot = $('vault-slot');
      slot.innerHTML = '<span>✅</span> Ключ активировал хранилище!';
      tone(1040, 0.2);
      setTimeout(() => tone(1320, 0.22), 160);
      worldToast('Хранилище открыто! Все подарки твои 💐');
      setTimeout(showFinal, 1200);
    }
  }

  /* ---------- Финал: открытка ---------- */

  function showFinal() {
    clearAll();
    const grid = $('final-gifts');
    grid.replaceChildren();
    GIFTS.slice(0, 5).forEach(([emoji, name]) => {
      const cell = document.createElement('div');
      cell.className = 'gift-mini';
      const b = document.createElement('b');
      b.textContent = emoji;
      const s = document.createElement('span');
      s.textContent = name;
      cell.append(b, s);
      grid.appendChild(cell);
    });
    show('screen-final');
    runConfetti();
    tone(660, 0.12);
    setTimeout(() => tone(990, 0.16), 160);
  }

  function runConfetti() {
    const box = $('confetti');
    box.replaceChildren();
    const colors = ['#4caf50', '#81c784', '#ffd166', '#ff8fab', '#ffffff'];
    for (let i = 0; i < 64; i++) {
      const p = document.createElement('i');
      p.style.left = (Math.random() * 100) + '%';
      p.style.background = colors[i % colors.length];
      p.style.animationDuration = (3 + Math.random() * 3) + 's';
      p.style.animationDelay = (Math.random() * 1.6) + 's';
      box.appendChild(p);
    }
    setTimeout(() => box.replaceChildren(), 6800);
  }

  /* ---------- Кнопки ---------- */

  $('start-btn').addEventListener('click', startCollect);

  $('retry-btn').addEventListener('click', () => {
    if (collectPassed) startWorld();
    else startCollect();
  });

  $('collect-home').addEventListener('click', () => { clearAll(); show('screen-start'); });
  $('collect-skip').addEventListener('click', startWorld);
  $('world-reset').addEventListener('click', startWorld);
  $('world-home').addEventListener('click', () => { clearAll(); show('screen-start'); });
  $('replay-btn').addEventListener('click', () => { clearAll(); show('screen-start'); });

  document.querySelectorAll('#world-dpad [data-dir]').forEach((btn) => {
    btn.addEventListener('click', (event) => {
      event.preventDefault();
      const [dx, dy] = (btn.dataset.dir || '').split(',').map(Number);
      movePlayer(dx, dy);
    });
  });

  window.addEventListener('keydown', (event) => {
    if (!worldActive) return;
    const dir = DIRS[event.key];
    if (!dir) return;
    event.preventDefault();
    movePlayer(dir[0], dir[1]);
  });

  $('sound-btn').addEventListener('click', () => {
    soundOn = !soundOn;
    $('sound-btn').textContent = soundOn ? '🔊' : '🔇';
    if (soundOn) tone(600, 0.07);
  });

  window.addEventListener('resize', () => {
    const pf = $('playfield');
    if (pf) pf.style.setProperty('--drop', (pf.clientHeight + 80) + 'px');
  });
})();
