const game = require('../lib/game');
const { sleep, rand, humanDelay } = require('../lib/utils');

// ============================================================
// PLACEHOLDER: Task list needs to be discovered via reverse-engineering
// After login, use browser DevTools to capture actual API calls
// and identify available tasks and their parameters.
// ============================================================
const REPEATABLE_TASKS = [
  // TODO: Add discovered tasks here
  // { id: 'youtube_like_comment', minSeconds: 30, note: 'Youtube Like & Comment' },
  // { id: 'twitter_retweet', minSeconds: 30, note: 'X Retweet' },
  // { id: 'website_visit', minSeconds: 0, note: 'Visit Website' },
  // { id: 'telegram_react_latest', minSeconds: 20, note: 'React to latest post' },
];

const nowSec = () => Math.floor(Date.now() / 1000);

function fmtCooldown(secs) {
  if (secs <= 0) return 'ready';
  const h = Math.floor(secs / 3600);
  const m = Math.floor((secs % 3600) / 60);
  return `${h}h${String(m).padStart(2, '0')}m`;
}

async function probe() {
  console.log('=== Probe FlamesEarn Tasks ===');
  console.log('[i] NOTE: This is a placeholder script. After login, run browser DevTools');
  console.log('[i] to capture actual API calls and identify available tasks.');
  console.log('[i] Then update REPEATABLE_TASKS in this file with discovered tasks.\n');

  try {
    await game.login();
    const user = game.getUser();
    const state = game.getTaskState();
    console.log(`[i] tg_id: ${user.tg_id} | level: ${user.level || 1} | balance: ${user.balance || 0}`);
    console.log('[i] completed_tasks:', (user.completed_tasks || []).join(', ') || '(none)');

    if (REPEATABLE_TASKS.length === 0) {
      console.log('\n[!] No tasks configured yet. Please:');
      console.log('    1. Open FlamesEarn bot in Telegram');
      console.log('    2. Use browser DevTools (F12) to monitor Network tab');
      console.log('    3. Click through available tasks and note the API calls');
      console.log('    4. Update REPEATABLE_TASKS in this file with discovered tasks');
      console.log('    5. Run this script again to test');
    } else {
      for (const t of REPEATABLE_TASKS) {
        console.log(`\n--- ${t.note} (${t.id}) ---`);
        const cd = state.taskCooldowns && state.taskCooldowns[t.id];
        const nextAvail = cd ? parseInt(cd, 10) || 0 : 0;
        if (nextAvail > nowSec()) {
          console.log(`[i] On cooldown, ${fmtCooldown(nextAvail - nowSec())} remaining — skipping.`);
          continue;
        }
        try {
          const startedAt = nowSec();
          const start = await game.startTask(t.id, startedAt);
          console.log('[+] start_task ->', JSON.stringify(start));
          const waitMs = t.minSeconds * 1000 + rand(5000, 15000);
          console.log(`[~] Waiting ${Math.round(waitMs / 1000)}s (min ${t.minSeconds}s + jitter)...`);
          await sleep(waitMs);
          const res = await game.claimTask(t.id);
          console.log('[+] claim_task ->', JSON.stringify(res));
          console.log(
            `[i] reward: ${res.reward} | new_balance: ${res.new_balance} | repeatable: ${res.repeatable || false} | next_available: ${res.next_available || '-'}`
          );
        } catch (e) {
          console.log('[-] FAIL:', e.message);
          if (e.data) console.log('[-] data:', JSON.stringify(e.data));
        }
        if (t.id !== REPEATABLE_TASKS[REPEATABLE_TASKS.length - 1].id) {
          const gapMs = rand(60000, 180000);
          console.log(`[~] Resting ${Math.round(gapMs / 60000)} minutes before next task...`);
          await sleep(gapMs);
        }
      }
    }
  } catch (e) {
    console.error('[-] Fatal:', e.message);
  }

  console.log('\n=== Done. Check balance/pending on next npm start run. ===');
  process.exit(0);
}

probe().catch((e) => {
  console.error('[-] Fatal:', e.message);
  process.exit(1);
});