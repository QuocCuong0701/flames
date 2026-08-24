const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const config = require('../config');
const { sleep, rand } = require('./utils');
const { preRequest } = require('./human');
const fetch = require('./fetch');

// Only consider transient network errors (worth retrying)
function isNetworkError(e) {
  if (!e) return false;
  if (e instanceof ReferenceError) return false;
  const msg = String(e.message || '');
  if (/fetch failed|network|socket|ECONN|ETIMEDOUT|ENOTFOUND|EAI_AGAIN|EPIPE|ECONNRESET/i.test(msg)) return true;
  if (e.cause && e.cause.code && /ECONN|ETIMEDOUT|ENOTFOUND|EAI_AGAIN|EPIPE|ECONNRESET/i.test(String(e.cause.code))) return true;
  return false;
}

// FlamesEarnBot API
const BASE_URL = 'https://flamesearn.site';
const UA =
  'Mozilla/5.0 (Linux; Android 10; K) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0.0.0 Mobile Safari/537.36';

let initData = '';
let initDataMtime = 0;
let user = null;

// WASM claim hash module
let wasmModule = null;
let wasmLoading = null;

async function loadWasm() {
  if (wasmModule) return wasmModule;
  if (wasmLoading) return wasmLoading;

  wasmLoading = (async () => {
    try {
      const wasmPath = path.join(__dirname, '..', 'session', 'lottie.wasm');
      let wasmBuffer;
      if (fs.existsSync(wasmPath)) {
        wasmBuffer = fs.readFileSync(wasmPath);
      } else {
        console.log('[~] Downloading claim hash WASM module...');
        const https = require('https');
        wasmBuffer = await new Promise((resolve, reject) => {
          https.get(`${BASE_URL}/lottie.wasm`, (res) => {
            const chunks = [];
            res.on('data', (c) => chunks.push(c));
            res.on('end', () => resolve(Buffer.concat(chunks)));
            res.on('error', reject);
          }).on('error', reject);
        });
        fs.mkdirSync(path.dirname(wasmPath), { recursive: true });
        fs.writeFileSync(wasmPath, wasmBuffer);
        console.log('[+] WASM module downloaded');
      }
      const { instance } = await WebAssembly.instantiate(wasmBuffer, {
        env: { abort: () => {}, seed: () => Date.now() },
      });
      wasmModule = instance.exports;
      return wasmModule;
    } catch (e) {
      console.error('[-] Failed to load WASM module:', e.message);
      wasmModule = null;
      return null;
    }
  })();
  return wasmLoading;
}

async function claimHeaders(action, refId) {
  try {
    const wasm = await loadWasm();
    if (!wasm) return {};
    const initDataObj = new URLSearchParams(ensureInitData());
    const hash = (initDataObj.get('hash') || '').slice(0, 16);
    const userId = String(parseUser()?.id || '');
    const timestamp = Math.floor(Date.now() / 100);
    const message = `${userId}|${action}|${refId}|${timestamp}|${hash}`;
    const encoder = new TextEncoder();
    const inputBytes = encoder.encode(message);
    const inputPtr = wasm.inputPtr();
    const mem = new Uint8Array(wasm.memory.buffer);
    mem.set(inputBytes, inputPtr);
    wasm.compute(inputBytes.length);
    const outputPtr = wasm.outputPtr();
    let hex = '';
    for (let i = 0; i < 32; i++) hex += mem[outputPtr + i].toString(16).padStart(2, '0');
    return { 'x-claim': hex, 'x-app-platform': `"${Date.now().toString(36)}"` };
  } catch (e) {
    console.error('[-] claimHeaders error:', e.message);
    return {};
  }
}

function ensureInitData() {
  if (!fs.existsSync(config.initDataFile)) throw new Error('initData missing. Run: npm run webview');
  const mtime = fs.statSync(config.initDataFile).mtimeMs;
  if (!initData || mtime !== initDataMtime) {
    initData = fs.readFileSync(config.initDataFile, 'utf-8').trim();
    initDataMtime = mtime;
  }
  if (!initData) throw new Error('initData is empty. Run: npm run webview');
  return initData;
}

function parseUser() {
  const params = new URLSearchParams(ensureInitData());
  const u = params.get('user');
  return u ? JSON.parse(decodeURIComponent(u)) : null;
}

function headers(extra = {}) {
  return {
    Accept: 'application/json',
    'Content-Type': 'application/json',
    'User-Agent': UA,
    'x-init-data': ensureInitData(),
    ...extra,
  };
}

async function callApi(endpoint, options = {}) {
  await preRequest();
  const url = `${BASE_URL}${endpoint}`;
  let claimH = {};
  if (options.claimAction) claimH = await claimHeaders(options.claimAction, options.claimRefId || '');

  let res;
  try {
    res = await fetch(url, {
      method: options.method || 'GET',
      headers: headers(claimH),
      body: options.body ? JSON.stringify(options.body) : undefined,
      cache: 'no-store',
    });
  } catch (e) {
    if (isNetworkError(e) && config.NETWORK_RETRIES > 0) {
      await sleep(rand(1500, 3500));
      return callApi(endpoint, options);
    }
    throw e;
  }

  let data = null;
  try { data = await res.json(); } catch { data = null; }
  if (!res.ok) {
    const err = new Error(`[${endpoint}] HTTP ${res.status}: ${(data && (data.error || data.message)) || res.statusText}`);
    err.data = data;
    throw err;
  }
  return data;
}

// ============================================================
// Core API
// ============================================================

async function sync() {
  const data = await callApi('/api/sync');
  if (data.ok && data.user) {
    user = {
      tgUserId: data.user.tgUserId,
      flames: data.user.flames,
      completedTasks: data.user.completedTasks,
      referrals: data.user.referrals,
      usdValue: data.user.usdValue,
      flamesPerUSDT: data.user.flamesPerUSDT,
      minWithdraw: data.user.minWithdraw,
      role: data.user.role,
    };
  }
  return data;
}

function getUser() {
  if (!user) throw new Error('Not logged in yet.');
  return user;
}

// ============================================================
// Tasks API
// ============================================================

async function getTasks() {
  const data = await callApi('/api/tasks/list');
  return data.ok ? data.tasks : [];
}

async function completeTask(taskId) {
  const data = await callApi('/api/tasks/complete', {
    method: 'POST',
    body: { taskId },
    claimAction: 'task_complete',
    claimRefId: String(taskId),
  });
  return data;
}

// ============================================================
// Ads API — Adsgram (works headlessly!)
// ============================================================

async function adsgramGenerateToken(taskId) {
  return callApi('/api/ads/generate-token', {
    method: 'POST',
    body: { taskId },
    claimAction: 'ads_generate',
    claimRefId: String(taskId),
  });
}

async function adsgramMarkClicked(taskId, token) {
  return callApi('/api/ads/mark-clicked', {
    method: 'POST',
    body: { taskId, token },
    claimAction: 'ads_click',
    claimRefId: token, // IMPORTANT: token as refId, not taskId
  });
}

// Monetag (Click & Earn) — works headlessly
async function claimMonetagAd(taskId) {
  return callApi('/api/ads/monetag/claim', {
    method: 'POST',
    body: { taskId },
    claimAction: 'monetag_claim',
    claimRefId: String(taskId),
  });
}

// ============================================================
// Spin API
// ============================================================

async function getSpinInfo() { return callApi('/api/spin'); }

async function claimSpin() {
  return callApi('/api/spin/claim', {
    method: 'POST',
    body: {},
    claimAction: 'wheel_spin',
    claimRefId: 'lucky',
  });
}

// ============================================================
// Flame Shooter Game API
// ============================================================

async function flameShooterActive() { return callApi('/api/flame-shooter/active'); }

async function flameShooterStart() {
  return callApi('/api/flame-shooter/start', {
    method: 'POST',
    body: {},
    claimAction: 'flame_shooter_start',
    claimRefId: 'new',
  });
}

async function flameShooterFinish(gameId, score, wave, kills, abandoned = false) {
  return callApi('/api/flame-shooter/finish', {
    method: 'POST',
    body: { gameId, score, wave, kills, ...(abandoned ? { abandoned: true } : {}) },
    claimAction: 'flame_shooter_finish',
    claimRefId: String(gameId),
  });
}

async function flameShooterClaim(gameId) {
  return callApi('/api/flame-shooter/claim', {
    method: 'POST',
    body: { gameId },
    claimAction: 'flame_shooter_claim',
    claimRefId: String(gameId),
  });
}

// ============================================================
// Pac-Man Game API
// ============================================================

async function pacmanActive() { return callApi('/api/pacman/active'); }

async function pacmanStart() {
  return callApi('/api/pacman/start', {
    method: 'POST',
    body: {},
    claimAction: 'pacman_start',
    claimRefId: 'new',
  });
}

async function pacmanFinish(gameId, score, stage, duration, abandoned = false) {
  return callApi('/api/pacman/finish', {
    method: 'POST',
    body: { gameId, score, stage, duration, ...(abandoned ? { abandoned: true } : {}) },
    claimAction: 'pacman_finish',
    claimRefId: String(gameId),
  });
}

async function pacmanClaim(gameId) {
  return callApi('/api/pacman/claim', {
    method: 'POST',
    body: { gameId },
    claimAction: 'pacman_claim',
    claimRefId: String(gameId),
  });
}

// ============================================================
// Tic Tac Toe Game API
// ============================================================

async function tictactoeActive() { return callApi('/api/tictactoe/active'); }

async function tictactoeStart() {
  return callApi('/api/tictactoe/start', {
    method: 'POST',
    body: {},
    claimAction: 'tictactoe_start',
    claimRefId: 'new',
  });
}

async function tictactoeMove(gameId, humanMove) {
  return callApi('/api/tictactoe/move', {
    method: 'POST',
    body: { gameId, humanMove },
    claimAction: 'tictactoe_move',
    claimRefId: String(gameId),
  });
}

async function tictactoeClaim(gameId) {
  return callApi('/api/tictactoe/claim', {
    method: 'POST',
    body: { gameId },
    claimAction: 'tictactoe_claim',
    claimRefId: String(gameId),
  });
}

// ============================================================
// Minimax AI for Tic Tac Toe (we play O, AI plays X)
// ============================================================

const WIN_LINES = [
  [0,1,2],[3,4,5],[6,7,8], // rows
  [0,3,6],[1,4,7],[2,5,8], // cols
  [0,4,8],[2,4,6],          // diags
];

function checkWinner(board) {
  for (const [a, b, c] of WIN_LINES) {
    if (board[a] && board[a] === board[b] && board[a] === board[c]) return board[a];
  }
  return null;
}

function minimax(board, isMaximizing, depth) {
  const winner = checkWinner(board);
  if (winner === 'O') return 10 - depth;  // we want to win fast
  if (winner === 'X') return depth - 10;  // we want to lose slow
  if (board.every(c => c !== null)) return 0; // draw

  if (isMaximizing) {
    let best = -Infinity;
    for (let i = 0; i < 9; i++) {
      if (board[i] === null) {
        board[i] = 'O';
        best = Math.max(best, minimax(board, false, depth + 1));
        board[i] = null;
      }
    }
    return best;
  } else {
    let best = Infinity;
    for (let i = 0; i < 9; i++) {
      if (board[i] === null) {
        board[i] = 'X';
        best = Math.min(best, minimax(board, true, depth + 1));
        board[i] = null;
      }
    }
    return best;
  }
}

function findBestMove(board) {
  let bestScore = -Infinity;
  let bestMove = -1;
  for (let i = 0; i < 9; i++) {
    if (board[i] === null) {
      board[i] = 'O';
      const score = minimax(board, false, 0);
      board[i] = null;
      if (score > bestScore) {
        bestScore = score;
        bestMove = i;
      }
    }
  }
  return bestMove;
}

// ============================================================
// Other APIs
// ============================================================

async function getReferrals() { return callApi('/api/referrals'); }
async function getLeaderboard() { return callApi('/api/leaderboard'); }

// ============================================================
// Login
// ============================================================

async function login({ silent = false } = {}) {
  const u = parseUser();
  if (!u || !u.id) throw new Error('Cannot parse user from initData. Run: npm run webview');
  await loadWasm();
  const data = await sync();
  if (!silent) console.log(`[+] Sync OK | tg_id: ${user.tgUserId} | flames: ${user.flames} | USD: $${user.usdValue}`);
  return data;
}

module.exports = {
  callApi, login, sync, getUser, parseUser, ensureInitData,
  getTasks, completeTask,
  adsgramGenerateToken, adsgramMarkClicked, claimMonetagAd,
  getSpinInfo, claimSpin,
  flameShooterActive, flameShooterStart, flameShooterFinish, flameShooterClaim,
  pacmanActive, pacmanStart, pacmanFinish, pacmanClaim,
  tictactoeActive, tictactoeStart, tictactoeMove, tictactoeClaim,
  findBestMove,
  getReferrals, getLeaderboard, claimHeaders,
};
