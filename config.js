require('dotenv').config();

const config = {
  apiId: Number(process.env.API_ID || 0),
  apiHash: process.env.API_HASH || '',
  phone: process.env.PHONE || '',
  botUsername: process.env.BOT_USERNAME || 'FlamesEarnBot',
  startParam: process.env.START_PARAM || '6537113113',
  sessionFile: process.env.SESSION_FILE || 'session/session.txt',
  initDataFile: 'session/initData.txt',

  // --- Auto-play settings (milliseconds / seconds) ---
  LOOP_MIN_MS: 25 * 60 * 1000,  // minimum wait between cycles (25 min)
  LOOP_MAX_MS: 55 * 60 * 1000,  // maximum wait between cycles (55 min) — avg ~40min
  AUTO_TASKS: true,              // auto complete all Earn tab tasks
  AUTO_GAMES: true,              // auto play Flame Shooter, Pac-Man, Tic Tac Toe
  AUTO_SPIN: true,               // auto spin
  AUTO_REFRESH_INITDATA: true,   // auto refresh webview when initData expires
  INITDATA_MAX_AGE_SECONDS: 60 * 60, // refresh initData every 1 hour

  // --- Game settings ---
  FLAME_SHOOTER_MAX_GAMES: 8,   // max games per day (reward-eligible)
  PACMAN_MAX_GAMES: 8,          // max reward games per day
  TICTACTOE_MAX_GAMES: 6,       // max games per day
  GAME_SCORE_MIN: 50,           // minimum score to submit (looks human)
  GAME_SCORE_MAX: 200,          // maximum score (not too high, not suspicious)

  // --- Human-like behavior ---
  HUMAN_LIKE: true,
  IDLE_CYCLE_CHANCE: 0.12,      // 12% chance to "miss" a check cycle

  // --- Network settings ---
  NETWORK_RETRIES: 3,
};

module.exports = config;
