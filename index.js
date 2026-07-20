"use strict";

const $ = selector => document.querySelector(selector);
const canvas = $("#gameCanvas");
const ctx = canvas.getContext("2d");
const gameArea = $("#gameArea");
const gameShell = $(".game-shell");
const playSection = $("#playSection");
const difficultyPanel = $("#difficultyPanel");
const overlay = $("#overlay");
const countdown = $("#countdown");
const pauseButton = $("#pauseButton");

const GRID = 24;
const CELL = canvas.width / GRID;
const MODES = {
  land: {
    label: "Land", start: "#10291d", end: "#1d3b25", grid: "rgba(177,235,171,.065)",
    head: "#c6ff79", hue: 105, food: "#ffb04f", glow: "#ff8a36",
    hint: "Classic rules: clear trails, solid walls, and your growing tail."
  },
  sea: {
    label: "Sea", start: "#061d35", end: "#073c53", grid: "rgba(125,223,255,.075)",
    head: "#70efff", hue: 187, food: "#ff748f", glow: "#ff4e71",
    hint: "Sea currents shift you sideways every few moves. Watch the current marker."
  },
  mountain: {
    label: "Mountain", start: "#1c2029", end: "#39414a", grid: "rgba(232,241,255,.07)",
    head: "#f5e6bd", hue: 38, food: "#ff7d54", glow: "#ff5638",
    hint: "Mountain rocks block the trail. More appear as the level rises."
  }
};
const DIFFICULTIES = {
  easy: { speed: 175, minimum: 90, obstacleBonus: -2, currentEvery: 9 },
  normal: { speed: 140, minimum: 66, obstacleBonus: 0, currentEvery: 7 },
  hard: { speed: 108, minimum: 52, obstacleBonus: 3, currentEvery: 5 }
};

let snake, food, obstacles, direction, nextDirection, score, lastStep, animationFrame;
let status = "menu";
let selectedMode = "land";
let difficulty = "normal";
let soundEnabled = true;
let audioContext;
let stepCount = 0;
let currentDirection = 1;
let countdownTimer;
let pausedOnce = false;
let volume = Number(localStorage.getItem("skySnakeVolume") || 45) / 100;
let activePowerup = null;
let powerupEndsAt = 0;
let shieldActive = false;
let scoreMultiplier = 1;
let slowUntil = 0;
let environmentTick = 0;
let headAngle = 0;

const POWERUPS = [
  { name: "Shield", icon: "🛡️", duration: 0 },
  { name: "Slow time", icon: "⏳", duration: 10000 },
  { name: "Double score", icon: "✦", duration: 12000 },
  { name: "Tail trim", icon: "✂️", duration: 0 }
];

const DAILY_CHALLENGES = [
  { title: "Land Runner", description: "Score 10 points in Land mode.", mode: "land", target: 10 },
  { title: "Sea Voyager", description: "Score 8 points while facing the Sea currents.", mode: "sea", target: 8 },
  { title: "Peak Climber", description: "Score 7 points among Mountain rocks.", mode: "mountain", target: 7 },
  { title: "No Breaks", description: "Score 10 points without pausing.", mode: "any", target: 10, noPause: true }
];

function bestKey() {
  return `skySnakeBest:${selectedMode}:${difficulty}`;
}

function todayKey() {
  const now = new Date();
  return `${now.getFullYear()}-${now.getMonth() + 1}-${now.getDate()}`;
}

function dailyChallenge() {
  const seed = [...todayKey()].reduce((sum, char) => sum + char.charCodeAt(0), 0);
  return DAILY_CHALLENGES[seed % DAILY_CHALLENGES.length];
}

function updateDailyCard() {
  const challenge = dailyChallenge();
  const progress = Number(localStorage.getItem(`skySnakeDaily:${todayKey()}`) || 0);
  $("#dailyTitle").textContent = challenge.title;
  $("#dailyDescription").textContent = challenge.description;
  $("#dailyProgress").style.width = `${Math.min(100, progress / challenge.target * 100)}%`;
  $("#dailyCard").classList.toggle("complete", progress >= challenge.target);
  if (progress >= challenge.target) $("#dailyDescription").textContent = "Completed today — come back tomorrow!";
}

function updateDailyProgress() {
  const challenge = dailyChallenge();
  if (challenge.mode !== "any" && challenge.mode !== selectedMode) return;
  if (challenge.noPause && pausedOnce) return;
  const key = `skySnakeDaily:${todayKey()}`;
  const previous = Number(localStorage.getItem(key) || 0);
  if (score > previous) localStorage.setItem(key, score);
  if (previous < challenge.target && score >= challenge.target) unlockAchievement(`Daily complete — ${challenge.title}`);
  updateDailyCard();
}

function saveLeaderboardScore() {
  if (score <= 0) return;
  const entries = JSON.parse(localStorage.getItem("skySnakeLeaderboard") || "[]");
  entries.push({
    name: ($("#playerName").value.trim() || "Player 1").slice(0, 16),
    score,
    mode: MODES[selectedMode].label,
    difficulty,
    date: new Date().toISOString()
  });
  entries.sort((a, b) => b.score - a.score);
  localStorage.setItem("skySnakeLeaderboard", JSON.stringify(entries.slice(0, 10)));
  renderLeaderboard();
}

function renderLeaderboard() {
  const entries = JSON.parse(localStorage.getItem("skySnakeLeaderboard") || "[]");
  const list = $("#leaderboardList");
  if (!entries.length) {
    list.innerHTML = '<li class="empty-score">No scores yet—be the first.</li>';
    return;
  }
  list.innerHTML = entries.map(entry =>
    `<li><strong>${escapeHtml(entry.name)}</strong><span>${entry.mode} · ${entry.difficulty}</span><b>${entry.score}</b></li>`
  ).join("");
}

function escapeHtml(value) {
  return value.replace(/[&<>"']/g, char => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#039;" }[char]));
}

function resetGame() {
  snake = [{ x: 8, y: 12 }, { x: 7, y: 12 }, { x: 6, y: 12 }, { x: 5, y: 12 }];
  direction = { x: 1, y: 0 };
  nextDirection = { ...direction };
  score = 0;
  stepCount = 0;
  currentDirection = Math.random() < .5 ? -1 : 1;
  headAngle = 0;
  pausedOnce = false;
  activePowerup = null;
  powerupEndsAt = 0;
  shieldActive = false;
  scoreMultiplier = 1;
  slowUntil = 0;
  $("#powerupStatus").hidden = true;
  obstacles = [];
  if (selectedMode === "mountain") generateObstacles();
  $("#score").textContent = "0";
  $("#level").textContent = "1";
  $("#bestScore").textContent = Number(localStorage.getItem(bestKey()) || 0);
  placeFood();
  draw();
}

function occupied(x, y) {
  return snake.some(part => part.x === x && part.y === y) || obstacles.some(rock => rock.x === x && rock.y === y);
}

function generateObstacles() {
  const target = Math.max(2, 5 + DIFFICULTIES[difficulty].obstacleBonus + Math.floor(score / 5));
  while (obstacles.length < target) {
    const rock = { x: randomInt(2, GRID - 3), y: randomInt(2, GRID - 3) };
    const awayFromStart = Math.abs(rock.x - 8) + Math.abs(rock.y - 12) > 5;
    if (awayFromStart && !occupied(rock.x, rock.y)) obstacles.push(rock);
  }
}

function placeFood() {
  const free = [];
  for (let y = 0; y < GRID; y += 1) {
    for (let x = 0; x < GRID; x += 1) if (!occupied(x, y)) free.push({ x, y });
  }
  food = free[Math.floor(Math.random() * free.length)];
}

function randomInt(min, max) {
  return Math.floor(Math.random() * (max - min + 1)) + min;
}

function beginCountdown() {
  if (status === "countdown") return;
  clearInterval(countdownTimer);
  overlay.classList.add("hidden");
  pauseButton.hidden = true;
  status = "countdown";
  let value = 3;
  countdown.hidden = false;
  countdown.textContent = value;
  beep(360, .06);
  countdownTimer = setInterval(() => {
    value -= 1;
    countdown.textContent = value || "GO!";
    beep(value ? 360 : 620, .06);
    if (value === 0) {
      clearInterval(countdownTimer);
      setTimeout(() => {
        countdown.hidden = true;
        status = "playing";
        pauseButton.hidden = false;
        pauseButton.disabled = false;
        lastStep = performance.now();
        cancelAnimationFrame(animationFrame);
        animationFrame = requestAnimationFrame(gameLoop);
      }, 450);
    }
  }, 650);
}

function resumeGame() {
  status = "playing";
  overlay.classList.add("hidden");
  pauseButton.hidden = false;
  pauseButton.disabled = false;
  lastStep = performance.now();
  cancelAnimationFrame(animationFrame);
  animationFrame = requestAnimationFrame(gameLoop);
}

function togglePause() {
  if (status === "playing") {
    status = "paused";
    pausedOnce = true;
    pauseButton.hidden = true;
    showOverlay("Paused", "Take a breath", "Your run is safe. Continue when you are ready.", "Resume");
  }
}

function showOverlay(kicker, title, text, buttonText) {
  $("#overlayKicker").textContent = kicker;
  $("#overlayTitle").textContent = title;
  $("#overlayText").textContent = text;
  $("#startButton").textContent = buttonText;
  overlay.classList.remove("hidden");
}

function gameLoop(timestamp) {
  if (status !== "playing") return;
  const level = Math.floor(score / 5) + 1;
  const settings = DIFFICULTIES[difficulty];
  const slowFactor = performance.now() < slowUntil ? 1.55 : 1;
  const speed = Math.max(settings.minimum, settings.speed - (level - 1) * 11) * slowFactor;
  updatePowerupStatus();
  if (timestamp - lastStep >= speed) {
    step();
    lastStep = timestamp;
  }
  draw();
  animationFrame = requestAnimationFrame(gameLoop);
}

function step() {
  direction = nextDirection;
  stepCount += 1;
  let head = { x: snake[0].x + direction.x, y: snake[0].y + direction.y };

  if (selectedMode === "sea" && stepCount % DIFFICULTIES[difficulty].currentEvery === 0) {
    if (direction.x !== 0) head.y += currentDirection;
    else head.x += currentDirection;
    currentDirection *= -1;
    beep(260, .04);
  }

  if (head.x < 0 || head.x >= GRID || head.y < 0 || head.y >= GRID) {
    if (useShield()) return;
    return endGame("You hit the wall.");
  }
  if (obstacles.some(rock => rock.x === head.x && rock.y === head.y)) {
    if (useShield()) return;
    return endGame("You crashed into a mountain rock.");
  }

  const willEat = head.x === food.x && head.y === food.y;
  const body = willEat ? snake : snake.slice(0, -1);
  if (body.some(part => part.x === head.x && part.y === head.y)) {
    if (useShield()) return;
    return endGame("Your tail caught you.");
  }

  snake.unshift(head);
  if (willEat) {
    const previousScore = score;
    score += scoreMultiplier;
    $("#score").textContent = score;
    $("#level").textContent = Math.floor(score / 5) + 1;
    beep(520 + score * 8, .055);
    if (selectedMode === "mountain" && Math.floor(previousScore / 5) < Math.floor(score / 5)) generateObstacles();
    const crossedMilestone = Math.floor(score / 25) > Math.floor(previousScore / 25);
    if (crossedMilestone) activateMilestonePowerup(Math.floor(score / 25) * 25);
    checkAchievements();
    updateDailyProgress();
    placeFood();
  } else snake.pop();
}

function activateMilestonePowerup(milestone) {
  const powerup = POWERUPS[(milestone / 25 - 1) % POWERUPS.length];
  scoreMultiplier = 1;
  slowUntil = 0;
  powerupEndsAt = 0;
  activePowerup = powerup;
  $("#powerupIcon").textContent = powerup.icon;
  $("#powerupName").textContent = `${powerup.name} · score ${milestone}`;
  $("#powerupStatus").hidden = false;
  beep(780, .16);
  unlockAchievement(`${powerup.name} unlocked at ${milestone}`);

  if (powerup.name === "Shield") shieldActive = true;
  if (powerup.name === "Slow time") {
    slowUntil = performance.now() + powerup.duration;
    powerupEndsAt = slowUntil;
  }
  if (powerup.name === "Double score") {
    scoreMultiplier = 2;
    powerupEndsAt = performance.now() + powerup.duration;
  }
  if (powerup.name === "Tail trim") {
    snake.splice(Math.max(4, Math.ceil(snake.length * .65)));
    setTimeout(() => { $("#powerupStatus").hidden = true; }, 2600);
  }
}

function useShield() {
  if (!shieldActive) return false;
  shieldActive = false;
  activePowerup = null;
  const choices = direction.x !== 0 ? [{ x: 0, y: -1 }, { x: 0, y: 1 }] : [{ x: -1, y: 0 }, { x: 1, y: 0 }];
  const safe = choices.find(move => {
    const x = snake[0].x + move.x;
    const y = snake[0].y + move.y;
    return x >= 0 && x < GRID && y >= 0 && y < GRID && !occupied(x, y);
  }) || { x: -direction.x, y: -direction.y };
  direction = safe;
  nextDirection = { ...safe };
  $("#powerupStatus").hidden = true;
  beep(220, .12);
  unlockAchievement("Shield save");
  return true;
}

function updatePowerupStatus() {
  if (activePowerup?.name === "Shield") {
    $("#powerupTimer").textContent = "Ready";
    return;
  }
  if (!powerupEndsAt) return;
  const remaining = Math.max(0, powerupEndsAt - performance.now());
  $("#powerupTimer").textContent = `${Math.ceil(remaining / 1000)}s`;
  if (remaining === 0) {
    if (activePowerup?.name === "Double score") scoreMultiplier = 1;
    activePowerup = null;
    powerupEndsAt = 0;
    $("#powerupStatus").hidden = true;
  }
}

function endGame(reason) {
  status = "gameover";
  pauseButton.hidden = true;
  const previousBest = Number(localStorage.getItem(bestKey()) || 0);
  const isNewBest = score > previousBest;
  if (isNewBest) localStorage.setItem(bestKey(), score);
  saveLeaderboardScore();
  $("#bestScore").textContent = Math.max(score, previousBest);
  beep(150, .2);
  showOverlay("Game over", `Score: ${score}`, isNewBest && score > 0 ? `New ${MODES[selectedMode].label} ${difficulty} best!` : reason, "Play again");
}

function checkAchievements() {
  if (score === 10) unlockAchievement("Trailblazer — score 10");
  if (score === 20) unlockAchievement("Sky legend — score 20");
  if (score === 10 && !pausedOnce) unlockAchievement("Unstoppable — 10 without pausing");
}

function unlockAchievement(text) {
  const key = `skySnakeAchievement:${text}`;
  if (localStorage.getItem(key)) return;
  localStorage.setItem(key, "1");
  $("#achievementText").textContent = text;
  const toast = $("#achievementToast");
  toast.classList.add("show");
  setTimeout(() => toast.classList.remove("show"), 3200);
}

function setDirection(x, y) {
  if (status !== "playing") return;
  if (x === -direction.x && y === -direction.y) return;
  nextDirection = { x, y };
}

function draw() {
  const theme = MODES[selectedMode];
  environmentTick = performance.now() / 1000;
  const gradient = ctx.createLinearGradient(0, 0, canvas.width, canvas.height);
  gradient.addColorStop(0, theme.start);
  gradient.addColorStop(1, theme.end);
  ctx.fillStyle = gradient;
  ctx.fillRect(0, 0, canvas.width, canvas.height);
  ctx.strokeStyle = theme.grid;
  ctx.lineWidth = 1;
  for (let i = 1; i < GRID; i += 1) {
    ctx.beginPath(); ctx.moveTo(i * CELL, 0); ctx.lineTo(i * CELL, canvas.height); ctx.stroke();
    ctx.beginPath(); ctx.moveTo(0, i * CELL); ctx.lineTo(canvas.width, i * CELL); ctx.stroke();
  }

  drawEnvironment();

  obstacles.forEach(rock => {
    ctx.fillStyle = "#87909b";
    ctx.shadowColor = "#111820";
    ctx.shadowBlur = 8;
    roundedRect(rock.x * CELL + 3, rock.y * CELL + 3, CELL - 6, CELL - 6, 6);
    ctx.fill();
  });

  if (selectedMode === "sea") {
    ctx.fillStyle = "rgba(112,239,255,.6)";
    ctx.font = "bold 18px sans-serif";
    ctx.fillText(currentDirection > 0 ? "CURRENT ↘" : "CURRENT ↖", 15, 28);
  }

  const pulse = 1 + Math.sin(performance.now() / 180) * .08;
  ctx.save();
  ctx.translate((food.x + .5) * CELL, (food.y + .5) * CELL);
  ctx.scale(pulse, pulse);
  ctx.shadowColor = theme.glow;
  ctx.shadowBlur = 20;
  ctx.fillStyle = theme.food;
  ctx.beginPath();
  ctx.arc(0, 1, CELL * .31, 0, Math.PI * 2);
  ctx.fill();
  ctx.fillStyle = "#8ee46e";
  ctx.fillRect(1, -CELL * .38, CELL * .11, CELL * .18);
  ctx.restore();

  snake.forEach((part, index) => {
    const inset = index === 0 ? 2.5 : 3.5;
    ctx.fillStyle = index === 0 ? theme.head : `hsl(${theme.hue - Math.min(index, 14)},67%,${58 - Math.min(index, 20) * .7}%)`;
    ctx.shadowColor = index === 0 ? theme.head : "transparent";
    ctx.shadowBlur = index === 0 ? 12 : 0;
    if (index === 0) drawSnakeHead(part, inset);
    else {
      roundedRect(part.x * CELL + inset, part.y * CELL + inset, CELL - inset * 2, CELL - inset * 2, 7);
      ctx.fill();
    }
  });
  ctx.shadowBlur = 0;
}

function drawEnvironment() {
  if (selectedMode === "land") {
    ctx.fillStyle = "rgba(198,255,121,.18)";
    for (let i = 0; i < 18; i += 1) {
      const x = (i * 83 + environmentTick * 7) % canvas.width;
      const y = (i * 137) % canvas.height;
      ctx.fillRect(x, y, 2, 7);
    }
  } else if (selectedMode === "sea") {
    ctx.strokeStyle = "rgba(112,239,255,.12)";
    for (let row = 0; row < 5; row += 1) {
      ctx.beginPath();
      for (let x = 0; x <= canvas.width; x += 20) {
        const y = 75 + row * 110 + Math.sin(x / 55 + environmentTick * 1.5 + row) * 7;
        if (x === 0) ctx.moveTo(x, y); else ctx.lineTo(x, y);
      }
      ctx.stroke();
    }
    ctx.fillStyle = "rgba(180,245,255,.2)";
    for (let i = 0; i < 14; i += 1) {
      const x = (i * 97) % canvas.width;
      const y = canvas.height - ((environmentTick * (12 + i % 4) + i * 81) % canvas.height);
      ctx.beginPath(); ctx.arc(x, y, 2 + i % 3, 0, Math.PI * 2); ctx.fill();
    }
  } else {
    ctx.fillStyle = "rgba(255,255,255,.34)";
    for (let i = 0; i < 24; i += 1) {
      const x = (i * 71 + environmentTick * (5 + i % 3)) % canvas.width;
      const y = (i * 109 + environmentTick * (16 + i % 5)) % canvas.height;
      ctx.beginPath(); ctx.arc(x, y, 1 + i % 2, 0, Math.PI * 2); ctx.fill();
    }
  }
}

function drawSnakeHead(part, inset) {
  const target = Math.atan2(direction.y, direction.x);
  let difference = target - headAngle;
  while (difference > Math.PI) difference -= Math.PI * 2;
  while (difference < -Math.PI) difference += Math.PI * 2;
  headAngle += difference * .22;

  const size = CELL - inset * 2;
  ctx.save();
  ctx.translate((part.x + .5) * CELL, (part.y + .5) * CELL);
  ctx.rotate(headAngle);
  roundedRect(-size / 2, -size / 2, size, size, 8);
  ctx.fill();
  ctx.shadowBlur = 0;
  ctx.fillStyle = "#08221e";
  ctx.beginPath(); ctx.arc(size * .18, -size * .2, 2.3, 0, Math.PI * 2); ctx.fill();
  ctx.beginPath(); ctx.arc(size * .18, size * .2, 2.3, 0, Math.PI * 2); ctx.fill();
  ctx.strokeStyle = "#ff7f89";
  ctx.lineWidth = 1.5;
  ctx.beginPath(); ctx.moveTo(size * .46, 0); ctx.lineTo(size * .61, 0); ctx.stroke();
  ctx.restore();
}

function roundedRect(x, y, width, height, radius) {
  ctx.beginPath();
  ctx.roundRect(x, y, width, height, radius);
}

function beep(frequency, duration) {
  if (!soundEnabled) return;
  audioContext ||= new (window.AudioContext || window.webkitAudioContext)();
  const oscillator = audioContext.createOscillator();
  const gain = audioContext.createGain();
  oscillator.frequency.value = frequency;
  gain.gain.setValueAtTime(Math.max(.001, volume * .1), audioContext.currentTime);
  gain.gain.exponentialRampToValueAtTime(.001, audioContext.currentTime + duration);
  oscillator.connect(gain).connect(audioContext.destination);
  oscillator.start();
  oscillator.stop(audioContext.currentTime + duration);
}

document.querySelectorAll("[data-mode]").forEach(button => button.addEventListener("click", () => {
  selectedMode = button.dataset.mode;
  gameArea.hidden = false;
  gameShell.classList.add("game-view");
  $("#currentModeLabel").textContent = `${MODES[selectedMode].label} mode`;
  difficultyPanel.hidden = false;
  playSection.hidden = true;
  status = "difficulty";
}));

document.querySelectorAll("[data-difficulty]").forEach(button => button.addEventListener("click", () => {
  difficulty = button.dataset.difficulty;
  document.querySelectorAll("[data-difficulty]").forEach(item => item.classList.toggle("active", item === button));
  difficultyPanel.hidden = true;
  playSection.hidden = false;
  $("#modeHint").textContent = MODES[selectedMode].hint;
  resetGame();
  status = "ready";
  pauseButton.hidden = false;
  pauseButton.disabled = true;
  showOverlay(`${MODES[selectedMode].label} · ${difficulty}`, "Ready for a new trail?", MODES[selectedMode].hint, "Start game");
}));

$("#backButton").addEventListener("click", () => {
  clearInterval(countdownTimer);
  cancelAnimationFrame(animationFrame);
  countdown.hidden = true;
  gameArea.hidden = true;
  gameShell.classList.remove("game-view");
  status = "menu";
});

$("#startButton").addEventListener("click", () => {
  if (status === "paused") resumeGame();
  else {
    if (status === "gameover") resetGame();
    beginCountdown();
  }
});
pauseButton.addEventListener("click", togglePause);
$("#restartButton").addEventListener("click", () => {
  clearInterval(countdownTimer);
  cancelAnimationFrame(animationFrame);
  countdown.hidden = true;
  resetGame();
  status = "ready";
  pauseButton.hidden = false;
  pauseButton.disabled = true;
  showOverlay("Ready?", "Guide the snake", MODES[selectedMode].hint, "Start game");
});

document.querySelectorAll(".sound-toggle").forEach(button => button.addEventListener("click", () => {
  soundEnabled = !soundEnabled;
  document.querySelectorAll(".sound-toggle").forEach(item => {
    item.textContent = soundEnabled ? "Sound on" : "Sound off";
    item.setAttribute("aria-label", soundEnabled ? "Mute sound" : "Enable sound");
  });
}));

$("#savePlayerButton").addEventListener("click", () => {
  const name = ($("#playerName").value.trim() || "Player 1").slice(0, 16);
  $("#playerName").value = name;
  localStorage.setItem("skySnakePlayer", name);
  unlockAchievement(`Welcome, ${name}`);
});

$("#clearLeaderboard").addEventListener("click", () => {
  localStorage.removeItem("skySnakeLeaderboard");
  renderLeaderboard();
});

$("#volumeSlider").addEventListener("input", event => {
  volume = Number(event.target.value) / 100;
  $("#volumeOutput").textContent = `${event.target.value}%`;
  localStorage.setItem("skySnakeVolume", event.target.value);
  soundEnabled = volume > 0;
  document.querySelectorAll(".sound-toggle").forEach(item => item.textContent = soundEnabled ? "Sound on" : "Sound off");
});

$("#fullscreenButton").addEventListener("click", async () => {
  try {
    if (!document.fullscreenElement) await document.documentElement.requestFullscreen();
    else await document.exitFullscreen();
  } catch {
    unlockAchievement("Fullscreen is unavailable in this browser");
  }
});

document.addEventListener("fullscreenchange", () => {
  const active = Boolean(document.fullscreenElement);
  $("#fullscreenButton").textContent = active ? "×" : "⛶";
  $("#fullscreenButton").setAttribute("aria-label", active ? "Exit fullscreen" : "Enter fullscreen");
});

document.addEventListener("keydown", event => {
  const moves = {
    ArrowUp: [0, -1], w: [0, -1], W: [0, -1],
    ArrowDown: [0, 1], s: [0, 1], S: [0, 1],
    ArrowLeft: [-1, 0], a: [-1, 0], A: [-1, 0],
    ArrowRight: [1, 0], d: [1, 0], D: [1, 0]
  };
  if (moves[event.key]) {
    event.preventDefault();
    setDirection(...moves[event.key]);
  } else if (event.code === "Space") {
    event.preventDefault();
    if (status === "playing") togglePause();
    else if (status === "paused") resumeGame();
    else if (status === "ready" || status === "gameover") {
      if (status === "gameover") resetGame();
      beginCountdown();
    }
  }
});

document.querySelectorAll("[data-direction]").forEach(button => button.addEventListener("pointerdown", () => {
  const moves = { up: [0, -1], down: [0, 1], left: [-1, 0], right: [1, 0] };
  setDirection(...moves[button.dataset.direction]);
}));

$("#playerName").value = localStorage.getItem("skySnakePlayer") || "";
$("#volumeSlider").value = Math.round(volume * 100);
$("#volumeOutput").textContent = `${Math.round(volume * 100)}%`;
updateDailyCard();
renderLeaderboard();
resetGame();
window.addEventListener("load", () => setTimeout(() => $("#loadingScreen").classList.add("done"), 650));
