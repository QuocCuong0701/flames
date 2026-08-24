const game = require('./lib/game');
const { humanDelay, sleep, rand } = require('./lib/utils');
const human = require('./lib/human');
const config = require('./config');
const fs = require('fs');
const { refreshInitData } = require('./lib/webview');

async function ensureFreshInitData() {
  if (!config.AUTO_REFRESH_INITDATA) return;
  const file = config.initDataFile;
  const age = fs.existsSync(file) ? (Date.now() / 1000 - fs.statSync(file).mtimeMs / 1000) : Infinity;
  if (age < config.INITDATA_MAX_AGE_SECONDS) return;
  console.log(`[~] initData is ${Math.round(age / 3600)}h old — refreshing...`);
  await refreshInitData();
  console.log('[+] initData refreshed');
}

// ============================================================
// Watch & Earn — Adsgram ad views (works headlessly!)
// ============================================================

async function autoWatchEarn() {
  let totalEarned = 0;
  try {
    const tasks = await game.getTasks();
    const adsgramTask = tasks.find(t => t.type === 'adsgram' && t.completionStatus !== 'approved');
    if (!adsgramTask) {
      console.log('[i] Watch & Earn: no adsgram task available');
      return totalEarned;
    }

    const remaining = adsgramTask.viewProgress?.viewsRemaining ?? 0;
    const isLocked = adsgramTask.viewProgress?.isLocked ?? false;
    if (isLocked || remaining <= 0) {
      console.log('[i] Watch & Earn: locked or no views remaining');
      return totalEarned;
    }

    console.log(`[~] Watch & Earn: ${remaining} adsgram views available (${adsgramTask.viewProgress.nextReward} flames each)`);

    for (let i = 0; i < remaining; i++) {
      try {
        // Step 1: Generate token
        const tokenRes = await game.adsgramGenerateToken(adsgramTask.id);
        if (!tokenRes.ok || !tokenRes.token) {
          console.log(`  [-] View ${i + 1}/${remaining}: token failed: ${tokenRes.error || 'unknown'}`);
          continue;
        }

        // Step 2: Simulate watching ad (5-12s)
        const watchTime = rand(5000, 12000);
        console.log(`  [~] View ${i + 1}/${remaining}: watching ad for ${Math.round(watchTime / 1000)}s...`);
        await sleep(watchTime);

        // Step 3: Mark clicked (claim with token as refId)
        const clickRes = await game.adsgramMarkClicked(adsgramTask.id, tokenRes.token);
        if (clickRes.ok) {
          const reward = clickRes.reward || tokenRes.reward || 0;
          totalEarned += reward;
          console.log(`  [+] View ${i + 1}/${remaining}: +${reward} flames (total: ${totalEarned})`);
        } else {
          console.log(`  [-] View ${i + 1}/${remaining}: ${clickRes.error || 'unknown'}`);
        }
      } catch (e) {
        console.log(`  [-] View ${i + 1}/${remaining} error: ${e.message}`);
      }

      // Human-like delay between views (10-25s)
      if (i < remaining - 1) await humanDelay(10000, 25000);
    }

    if (totalEarned > 0) {
      console.log(`[+] Watch & Earn: earned ${totalEarned} flames`);
    }
  } catch (e) {
    console.log('[-] autoWatchEarn error:', e.message);
  }
  return totalEarned;
}

// ============================================================
// Earn Tab Tasks — complete all available tasks
// ============================================================

async function autoEarnTasks() {
  try {
    const tasks = await game.getTasks();
    if (!tasks || tasks.length === 0) return;

    // --- Monetag Click & Earn tasks ---
    const monetagTasks = tasks.filter(t => t.completionStatus !== 'approved' && t.type === 'monetag');
    for (const task of monetagTasks) {
      if (task.isMultiView && task.viewProgress) {
        const remaining = task.viewProgress.viewsRemaining ?? 0;
        const isLocked = task.viewProgress.isLocked ?? false;
        if (isLocked || remaining <= 0) continue;

        console.log(`[~] Click & Earn: ${remaining} views remaining`);
        let earned = 0;
        for (let i = 0; i < remaining; i++) {
          try {
            const res = await game.claimMonetagAd(task.id);
            if (res.ok) {
              earned += res.reward || 0;
              console.log(`  [+] View ${i + 1}/${remaining}: +${res.reward || 0} flames`);
            } else {
              if (res.error === 'locked') break;
            }
          } catch (e) {
            if (e.message.includes('locked')) break;
          }
          await humanDelay(5000, 12000);
        }
        if (earned > 0) console.log(`[+] Click & Earn: earned ${earned} flames`);
      }
    }

    // --- Try to auto-complete any completable tasks ---
    const completable = tasks.filter(t =>
      t.completionStatus === 'not_started' && !t.isMultiView &&
      !['x', 'telegram', 'monetag', 'adsgram', 'tower', 'adexium', 'monetag_video'].includes(t.type)
    );
    for (const task of completable) {
      try {
        const res = await game.completeTask(task.id);
        if (res.ok) {
          console.log(`[+] Completed: ${task.title} → +${res.reward || task.rewardFlames} flames`);
        }
      } catch (e) { /* skip */ }
      await humanDelay(1000, 3000);
    }

    // --- Log one-time tasks ---
    const oneTime = tasks.filter(t =>
      t.completionStatus === 'not_started' && !t.isMultiView &&
      (t.type === 'x' || t.type === 'telegram')
    );
    if (oneTime.length > 0) {
      console.log(`[i] ${oneTime.length} one-time tasks need manual completion:`);
      oneTime.forEach(t => console.log(`  - ${t.title} → +${t.rewardFlames} flames`));
    }
  } catch (e) {
    console.log('[-] autoEarnTasks error:', e.message);
  }
}

// ============================================================
// Auto Spin
// ============================================================

async function autoSpin() {
  try {
    const info = await game.getSpinInfo();
    if (!info.ok || !info.canSpin) {
      if (info.nextAt) {
        const ms = info.nextAt - Date.now();
        if (ms > 0) console.log(`[i] Spin: next in ${Math.round(ms / 60000)}min`);
      }
      return;
    }
    console.log('[~] Spin: claiming...');
    const res = await game.claimSpin();
    if (res.ok) {
      console.log(`[+] Spin: +${res.reward} flames`);
    } else {
      console.log('[-] Spin failed:', res.error || 'unknown');
    }
  } catch (e) {
    console.log('[-] autoSpin error:', e.message);
  }
}

// ============================================================
// Auto Play Flame Shooter
// ============================================================

async function autoFlameShooter() {
  try {
    const active = await game.flameShooterActive();
    if (!active.ok) return;

    // Abandon active game
    if (active.activeGame?.id) {
      console.log('[~] Flame Shooter: abandoning active game...');
      await game.flameShooterFinish(active.activeGame.id, 0, 0, 0, true);
      await humanDelay(1000, 2000);
    }

    // Claim unclaimed
    if (active.unclaimed?.id) {
      const res = await game.flameShooterClaim(active.unclaimed.id);
      if (res.ok) console.log(`[+] Flame Shooter: claimed ${res.reward} flames`);
      await humanDelay(1000, 2000);
    }

    // Re-check
    const recheck = await game.flameShooterActive();
    const gamesLeft = recheck.rewardStatus?.gamesLeft ?? 0;
    if (gamesLeft <= 0) { console.log('[i] Flame Shooter: no games left today'); return; }

    // Start game
    console.log(`[~] Flame Shooter: playing (${gamesLeft} games left)...`);
    const start = await game.flameShooterStart();
    if (!start.ok || !start.game?.id) { console.log('[-] Flame Shooter: start failed'); return; }

    // Simulate gameplay
    await humanDelay(3000, 8000);
    const score = rand(config.GAME_SCORE_MIN, config.GAME_SCORE_MAX);
    const wave = rand(1, 3);
    const kills = rand(2, 8);

    const finish = await game.flameShooterFinish(start.game.id, score, wave, kills);
    if (finish.ok) {
      console.log(`[+] Flame Shooter: score=${score} wave=${wave} kills=${kills} → +${finish.reward} flames`);
    } else {
      console.log('[-] Flame Shooter: finish failed:', finish.error);
    }
  } catch (e) {
    console.log('[-] autoFlameShooter error:', e.message);
  }
}

// ============================================================
// Auto Play Pac-Man
// ============================================================

async function autoPacman() {
  try {
    const active = await game.pacmanActive();
    if (!active.ok) return;

    // Abandon active game
    if (active.active?.id) {
      console.log('[~] Pac-Man: abandoning active game...');
      await game.pacmanFinish(active.active.id, 0, 1, 0, true);
      await humanDelay(1000, 2000);
    }

    // Claim unclaimed
    if (active.unclaimed?.id) {
      const res = await game.pacmanClaim(active.unclaimed.id);
      if (res.ok) console.log(`[+] Pac-Man: claimed ${res.reward} flames`);
      await humanDelay(1000, 2000);
    }

    // Re-check
    const recheck = await game.pacmanActive();
    if (!recheck.cooldown?.canStart || (recheck.cooldown?.rewardGamesLeft ?? 0) <= 0) {
      console.log('[i] Pac-Man: no games left or on cooldown');
      return;
    }

    // Start game
    const gamesLeft = recheck.cooldown.rewardGamesLeft;
    console.log(`[~] Pac-Man: playing (${gamesLeft} games left)...`);
    const start = await game.pacmanStart();
    if (!start.ok || !start.game?.id) { console.log('[-] Pac-Man: start failed'); return; }

    // Simulate gameplay (longer for pac-man)
    await humanDelay(5000, 15000);
    const score = rand(100, 800);
    const stage = rand(1, 3);
    const duration = rand(30, 120);

    const finish = await game.pacmanFinish(start.game.id, score, stage, duration);
    if (finish.ok && finish.game) {
      if (finish.game.reward > 0) {
        const claim = await game.pacmanClaim(start.game.id);
        if (claim.ok) console.log(`[+] Pac-Man: score=${score} → +${claim.reward} flames`);
      } else {
        console.log(`[i] Pac-Man: score=${score} → no reward`);
      }
    }
  } catch (e) {
    console.log('[-] autoPacman error:', e.message);
  }
}

// ============================================================
// Auto Play Tic Tac Toe (with minimax AI!)
// ============================================================

async function autoTictactoe() {
  try {
    const active = await game.tictactoeActive();
    if (!active.ok) return;

    // Handle active game
    if (active.active?.id && active.active.status === 'active') {
      console.log('[~] Tic Tac Toe: finishing active game...');
      const gd = active.active;
      const board = [...gd.boardState];
      // Play remaining moves with minimax
      while (board.some(c => c === null)) {
        const move = game.findBestMove(board);
        if (move === -1) break;
        board[move] = 'O';
        try {
          const res = await game.tictactoeMove(gd.id, move);
          if (res.ok && res.game) {
            Object.assign(board, res.game.boardState);
            if (res.game.status === 'completed') break;
          } else break;
        } catch { break; }
        await humanDelay(800, 1500);
      }
      await humanDelay(1000, 2000);
    }

    // Claim unclaimed
    const recheck1 = await game.tictactoeActive();
    if (recheck1.unclaimed?.id) {
      const res = await game.tictactoeClaim(recheck1.unclaimed.id);
      if (res.ok) console.log(`[+] Tic Tac Toe: claimed ${res.reward} flames (result: ${res.result})`);
      await humanDelay(1000, 2000);
    }

    // Check if we can play
    const recheck = await game.tictactoeActive();
    if (!recheck.cooldown?.canStart || (recheck.cooldown?.gamesRemaining ?? 0) <= 0) {
      console.log('[i] Tic Tac Toe: no games left today');
      return;
    }

    // Start game
    const gamesLeft = recheck.cooldown.gamesRemaining;
    console.log(`[~] Tic Tac Toe: playing (${gamesLeft} games left, entry fee: 500 flames)...`);
    const start = await game.tictactoeStart();
    if (!start.ok || !start.game?.id) { console.log('[-] Tic Tac Toe: start failed'); return; }

    // Play with minimax
    const board = [...start.game.boardState];
    let moveCount = 0;
    while (start.game.status !== 'completed' && moveCount < 9) {
      const move = game.findBestMove(board);
      if (move === -1) break;

      board[move] = 'O';
      await humanDelay(800, 2000); // think time

      const res = await game.tictactoeMove(start.game.id, move);
      if (res.ok && res.game) {
        for (let i = 0; i < 9; i++) board[i] = res.game.boardState[i];
        moveCount++;
        if (res.game.status === 'completed') {
          console.log(`[+] Tic Tac Toe: ${res.game.result} in ${moveCount} moves`);
          break;
        }
      } else {
        console.log('[-] Tic Tac Toe: move failed');
        break;
      }
    }

    // Claim
    await humanDelay(1000, 2000);
    const final = await game.tictactoeActive();
    if (final.unclaimed?.id) {
      const res = await game.tictactoeClaim(final.unclaimed.id);
      if (res.ok) {
        const net = (res.reward || 0) - 500; // subtract entry fee
        console.log(`[+] Tic Tac Toe: reward=${res.reward} net=${net} flames`);
      }
    }
  } catch (e) {
    console.log('[-] autoTictactoe error:', e.message);
  }
}

// ============================================================
// Main Cycle
// ============================================================

async function runCycle() {
  await human.cycleJitter();
  try {
    await ensureFreshInitData();
    await game.login();
  } catch (e) {
    if (config.AUTO_REFRESH_INITDATA && /auth|expired|initdata/i.test(e.message)) {
      console.log('[~] Auth issue — refreshing initData...');
      await refreshInitData();
      await game.login();
    } else throw e;
  }
  await human.think(600, 1800);
  let user = game.getUser();
  console.log(`[i] Balance: ${user.flames} flames | USD: $${user.usdValue}`);

  let cycleEarned = 0;

  // 1. Watch & Earn (adsgram)
  if (config.AUTO_TASKS) {
    console.log('\n[~] === Watch & Earn ===');
    cycleEarned += await autoWatchEarn();
  }

  // 2. Earn Tasks (monetag click & earn + others)
  if (config.AUTO_TASKS) {
    console.log('\n[~] === Earn Tasks ===');
    await autoEarnTasks();
  }

  // 3. Spin
  if (config.AUTO_SPIN) {
    console.log('\n[~] === Spin ===');
    await autoSpin();
  }

  // 4. Games
  if (config.AUTO_GAMES) {
    console.log('\n[~] === Flame Shooter ===');
    await autoFlameShooter();
    await humanDelay(2000, 5000);

    console.log('\n[~] === Pac-Man ===');
    await autoPacman();
    await humanDelay(2000, 5000);

    console.log('\n[~] === Tic Tac Toe ===');
    await autoTictactoe();
  }

  // Final sync
  await game.sync();
  user = game.getUser();
  console.log(`\n[+] Cycle complete | Balance: ${user.flames} flames | USD: $${user.usdValue}`);
}

(async () => {
  console.log('=== FlamesEarn Auto Bot ===');
  console.log('[i] Features: Watch & Earn | Tasks | Spin | 3 Games');
  console.log('[i] Cycle: 25-55 min (avg ~40 min)');
  console.log('[i] Press Ctrl+C to stop.\n');

  let cycle = 0;
  while (true) {
    cycle++;
    try {
      console.log(`\n--- Cycle ${cycle} @ ${new Date().toISOString()} ---`);
      await runCycle();
    } catch (e) {
      console.error('[-] Error:', e.message);
    }
    if (human.shouldIdle()) {
      console.log('[~] Idle cycle: skipping');
      await sleep(rand(config.LOOP_MIN_MS, config.LOOP_MAX_MS));
      continue;
    }
    const waitMs = rand(config.LOOP_MIN_MS, config.LOOP_MAX_MS);
    console.log(`[=] Next check in ${Math.round(waitMs / 60000)}min`);
    await sleep(waitMs);
  }
})().catch((e) => {
  console.error('[-] Fatal:', e.message);
  process.exit(1);
});
