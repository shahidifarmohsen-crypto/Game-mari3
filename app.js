(() => {
  "use strict";

  const canvas = document.getElementById("board");
  const ctx = canvas.getContext("2d");
  const overlay = document.getElementById("overlay");
  const overlayTitle = document.getElementById("overlayTitle");
  const overlayText = document.getElementById("overlayText");
  const btnStart = document.getElementById("btnStart");
  const btnPause = document.getElementById("btnPause");
  const btnRestart = document.getElementById("btnRestart");
  const dpad = document.getElementById("dpad");
  const scoreEl = document.getElementById("score");
  const levelEl = document.getElementById("level");
  const bestEl = document.getElementById("best");

  const COLS = 18;
  const ROWS = 18;
  const BEST_KEY = "snake504_best_score";

  // color palette per level (cycles)
  const PALETTE = [
    { body: "#1F7A4A", head: "#175C38" }, // green
    { body: "#2464C9", head: "#1B4A96" }, // blue
    { body: "#7B4FE0", head: "#5C33B8" }, // purple
    { body: "#E8862B", head: "#B8651A" }, // orange
    { body: "#E5478A", head: "#B22F68" }, // pink
    { body: "#0E7C86", head: "#0A5C63" }  // teal
  ];
  const FOOD_COLOR = "#FF6B4A";
  const GRID_LINE = "#DCD3B4";
  const BOARD_BG = "#E9E2C9";

  const LEVEL_UP_EVERY = 5;   // points needed per level
  const BASE_SPEED_MS = 160;  // starting tick interval
  const MIN_SPEED_MS = 70;    // fastest allowed
  const SPEED_STEP = 12;      // ms removed per level

  let cellPx = 0;
  let snake, dir, nextDir, food, score, level, best;
  let tickTimer = null;
  let running = false;
  let paused = false;

  // --- sound effects (synthesized, no audio files needed) ---
  let actx = null;
  function ensureAudio() {
    if (!actx) {
      const AC = window.AudioContext || window.webkitAudioContext;
      if (AC) actx = new AC();
    }
    if (actx && actx.state === "suspended") actx.resume();
  }

  function tone(freq, startTime, duration, type, peakGain) {
    const osc = actx.createOscillator();
    const gain = actx.createGain();
    osc.type = type || "sine";
    osc.frequency.setValueAtTime(freq, startTime);
    gain.gain.setValueAtTime(0.0001, startTime);
    gain.gain.exponentialRampToValueAtTime(peakGain || 0.18, startTime + 0.01);
    gain.gain.exponentialRampToValueAtTime(0.0001, startTime + duration);
    osc.connect(gain);
    gain.connect(actx.destination);
    osc.start(startTime);
    osc.stop(startTime + duration + 0.02);
  }

  function playEat() {
    if (!actx) return;
    const t = actx.currentTime;
    tone(320, t, 0.09, "sine", 0.16);
    tone(200, t + 0.05, 0.09, "sine", 0.12);
  }

  function playLevelUp() {
    if (!actx) return;
    const t = actx.currentTime;
    [523.25, 659.25, 783.99].forEach((f, i) => {
      tone(f, t + i * 0.09, 0.14, "triangle", 0.16);
    });
  }

  function playGameOver() {
    if (!actx) return;
    const t = actx.currentTime;
    [392, 330, 262, 196].forEach((f, i) => {
      tone(f, t + i * 0.13, 0.22, "sawtooth", 0.13);
    });
  }

  function loadBest() {
    try { return parseInt(localStorage.getItem(BEST_KEY) || "0", 10) || 0; }
    catch (e) { return 0; }
  }
  function saveBest(v) {
    try { localStorage.setItem(BEST_KEY, String(v)); } catch (e) {}
  }

  function resizeCanvas() {
    const rect = canvas.getBoundingClientRect();
    const dpr = window.devicePixelRatio || 1;
    canvas.width = Math.round(rect.width * dpr);
    canvas.height = Math.round(rect.height * dpr);
    cellPx = canvas.width / COLS;
    draw();
  }

  function randomFood() {
    let pos;
    do {
      pos = {
        x: Math.floor(Math.random() * COLS),
        y: Math.floor(Math.random() * ROWS)
      };
    } while (snake.some(s => s.x === pos.x && s.y === pos.y));
    return pos;
  }

  function resetState() {
    const midX = Math.floor(COLS / 2);
    const midY = Math.floor(ROWS / 2);
    snake = [
      { x: midX - 1, y: midY },
      { x: midX - 2, y: midY },
      { x: midX - 3, y: midY }
    ];
    dir = { x: 1, y: 0 };
    nextDir = { x: 1, y: 0 };
    score = 0;
    level = 1;
    food = randomFood();
    updateHud();
  }

  function updateHud() {
    scoreEl.textContent = score;
    levelEl.textContent = level;
    bestEl.textContent = best;
  }

  function currentPalette() {
    return PALETTE[(level - 1) % PALETTE.length];
  }

  function speedForLevel(lvl) {
    return Math.max(MIN_SPEED_MS, BASE_SPEED_MS - (lvl - 1) * SPEED_STEP);
  }

  function draw() {
    const w = canvas.width, h = canvas.height;
    ctx.fillStyle = BOARD_BG;
    ctx.fillRect(0, 0, w, h);

    // grid
    ctx.strokeStyle = GRID_LINE;
    ctx.lineWidth = 1;
    for (let i = 1; i < COLS; i++) {
      const x = Math.round(i * cellPx) + 0.5;
      ctx.beginPath(); ctx.moveTo(x, 0); ctx.lineTo(x, h); ctx.stroke();
    }
    for (let j = 1; j < ROWS; j++) {
      const y = Math.round(j * cellPx) + 0.5;
      ctx.beginPath(); ctx.moveTo(0, y); ctx.lineTo(w, y); ctx.stroke();
    }

    // food
    const pad = cellPx * 0.18;
    ctx.fillStyle = FOOD_COLOR;
    roundRect(food.x * cellPx + pad, food.y * cellPx + pad, cellPx - pad * 2, cellPx - pad * 2, cellPx * 0.4);
    ctx.fill();

    // snake
    const pal = currentPalette();
    snake.forEach((seg, i) => {
      ctx.fillStyle = i === 0 ? pal.head : pal.body;
      const p2 = cellPx * 0.08;
      roundRect(seg.x * cellPx + p2, seg.y * cellPx + p2, cellPx - p2 * 2, cellPx - p2 * 2, cellPx * 0.28);
      ctx.fill();
    });
  }

  function roundRect(x, y, w, h, r) {
    ctx.beginPath();
    ctx.moveTo(x + r, y);
    ctx.arcTo(x + w, y, x + w, y + h, r);
    ctx.arcTo(x + w, y + h, x, y + h, r);
    ctx.arcTo(x, y + h, x, y, r);
    ctx.arcTo(x, y, x + w, y, r);
    ctx.closePath();
  }

  function setDirection(x, y) {
    // prevent reversing directly into itself
    if (snake.length > 1 && dir.x === -x && dir.y === -y) return;
    nextDir = { x, y };
  }

  function tick() {
    dir = nextDir;
    const head = { x: snake[0].x + dir.x, y: snake[0].y + dir.y };

    const hitWall = head.x < 0 || head.x >= COLS || head.y < 0 || head.y >= ROWS;
    const hitSelf = snake.some(s => s.x === head.x && s.y === head.y);
    if (hitWall || hitSelf) {
      gameOver();
      return;
    }

    snake.unshift(head);

    if (head.x === food.x && head.y === food.y) {
      score++;
      if (score % LEVEL_UP_EVERY === 0) {
        level++;
        restartTimer();
        playLevelUp();
      } else {
        playEat();
      }
      food = randomFood();
      updateHud();
    } else {
      snake.pop();
    }

    draw();
  }

  function restartTimer() {
    if (tickTimer) clearInterval(tickTimer);
    tickTimer = setInterval(tick, speedForLevel(level));
  }

  function startGame() {
    resetState();
    best = loadBest();
    updateHud();
    running = true;
    paused = false;
    overlay.classList.add("hidden");
    btnPause.textContent = "⏸ توقف";
    resizeCanvas();
    restartTimer();
  }

  function gameOver() {
    running = false;
    if (tickTimer) clearInterval(tickTimer);
    playGameOver();
    if (score > best) {
      best = score;
      saveBest(best);
    }
    updateHud();
    overlayTitle.textContent = "باختی! 🙈";
    overlayText.textContent = `امتیاز نهایی: ${score} — مرحله ${level}`;
    btnStart.textContent = "بازی دوباره";
    overlay.classList.remove("hidden");
  }

  function togglePause() {
    if (!running) return;
    paused = !paused;
    if (paused) {
      clearInterval(tickTimer);
      btnPause.textContent = "▶ ادامه";
      overlayTitle.textContent = "مکث ⏸";
      overlayText.textContent = `امتیاز: ${score} — مرحله ${level}`;
      btnStart.textContent = "ادامه بازی";
      overlay.classList.remove("hidden");
    } else {
      overlay.classList.add("hidden");
      btnPause.textContent = "⏸ توقف";
      restartTimer();
    }
  }

  // --- events ---
  btnStart.addEventListener("click", () => {
    ensureAudio();
    if (paused) { togglePause(); return; }
    startGame();
  });
  btnRestart.addEventListener("click", () => { ensureAudio(); startGame(); });
  btnPause.addEventListener("click", togglePause);

  dpad.addEventListener("click", (e) => {
    const btn = e.target.closest(".dbtn");
    if (!btn) return;
    const map = {
      up: [0, -1], down: [0, 1], left: [-1, 0], right: [1, 0]
    };
    const [x, y] = map[btn.dataset.dir];
    setDirection(x, y);
  });

  window.addEventListener("keydown", (e) => {
    const map = {
      ArrowUp: [0, -1], ArrowDown: [0, 1], ArrowLeft: [-1, 0], ArrowRight: [1, 0]
    };
    if (map[e.key]) {
      e.preventDefault();
      setDirection(map[e.key][0], map[e.key][1]);
    } else if (e.key === " ") {
      togglePause();
    }
  });

  // swipe controls on canvas
  let touchStart = null;
  canvas.addEventListener("touchstart", (e) => {
    const t = e.changedTouches[0];
    touchStart = { x: t.clientX, y: t.clientY };
  }, { passive: true });
  canvas.addEventListener("touchend", (e) => {
    if (!touchStart) return;
    const t = e.changedTouches[0];
    const dx = t.clientX - touchStart.x;
    const dy = t.clientY - touchStart.y;
    if (Math.abs(dx) < 20 && Math.abs(dy) < 20) return;
    if (Math.abs(dx) > Math.abs(dy)) {
      setDirection(dx > 0 ? 1 : -1, 0);
    } else {
      setDirection(0, dy > 0 ? 1 : -1);
    }
    touchStart = null;
  }, { passive: true });

  window.addEventListener("resize", resizeCanvas);

  // initial state before first start
  best = loadBest();
  resetState();
  resizeCanvas();
  updateHud();
})();
