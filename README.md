# FlamesEarn Auto Bot (Node.js)

Tool tự đăng nhập Telegram và auto-play bot `@FlamesEarnBot` (mini-app) bằng cách gọi thẳng game API.

## Kiến trúc

- **`scripts/login.js`** — GramJS đăng nhập bằng số điện thoại, lưu session.
- **`scripts/get-webview.js`** — mở webview của bot, lấy **initData** (auth token, hết hạn ~24h) lưu vào `session/initData.txt`.
- **`scripts/probe-tasks.js`** — probe và liệt kê các task có sẵn (sau khi reverse-engineer).
- **`lib/game.js`** — game API client: login, start_mine, claim, start_task, claim_task (cần reverse-engineer endpoints).
- **`lib/math.js`** — giải câu hỏi toán học (anti-bot của game) khi bắt đầu mine.
- **`bot.js`** — vòng lặp auto-play: login → (start mine nếu chưa có) → claim định kỳ → chờ ngẫu nhiên.

## Cài đặt

Yêu cầu **Node.js ≥ 16**. Trên Node 16 (chưa có global `fetch`) bot tự dùng fallback HTTP có sẵn (`lib/fetch.js`); trên Node 18+ dùng thẳng global `fetch`. Không cần cài thêm package nào cho HTTP.

```bash
cd "D:/Tool tele/flames-earn"
npm install
```

## Bước 1 — API_ID / API_HASH

https://my.telegram.org → **API development tools** → copy `api_id`/`api_hash` vào `.env` (copy từ `.env.example`).

## Bước 2 — Đăng nhập Telegram

```bash
npm run login
```

## Bước 3 — Lấy initData

```bash
npm run webview
```

Lưu initData vào `session/initData.txt`. initData hết hạn ~24h, nhưng `bot.js` sẽ **tự refresh lại** (mỗi 1h hoặc khi gặp lỗi auth).

## Bước 4 — Reverse-engineer & Probe

Sau khi login, bạn cần reverse-engineer API của FlamesEarnBot:

### Cách 1: Dùng browser DevTools
1. Mở FlamesEarn bot trong Telegram
2. Mở mini-app
3. F12 → Network tab
4. Click qua các chức năng (mining, tasks, games)
5. Ghi lại các API calls (URL, payload, response)

### Cách 2: Dùng mitmproxy
1. Cài mitmproxy: `pip install mitmproxy`
2. Chạy: `mitmproxy`
3. Proxy traffic từ điện thoại qua mitmproxy
4. Xem các API calls

### Cập nhật code
Sau khi reverse-engineer xong:
1. Cập nhật `BASE_URL` và `ORIGIN` trong `lib/game.js`
2. Cập nhật các function trong `lib/game.js` với endpoints thực tế
3. Cập nhật `TASK_LIST` trong `bot.js` với các task đã discover
4. Cập nhật `REPEATABLE_TASKS` trong `scripts/probe-tasks.js`

## Bước 5 — Test Tasks

```bash
npm run probe-tasks
```

## Bước 6 — Auto-play

```bash
npm run start
```

## Tùy chỉnh trong `config.js`:

- `MIN_CLAIM_SECONDS` — claim sau bao lâu kể từ lúc bắt đầu chu kỳ (mặc định 6h, tự random ±35%).
- `LOOP_MIN_MS` / `LOOP_MAX_MS` — khoảng chờ ngẫu nhiên giữa các lần kiểm tra.
- `AUTO_REFRESH_INITDATA` — tự refresh initData mỗi `INITDATA_MAX_AGE_SECONDS`.
- `AUTO_TASKS` — tự làm repeatable tasks.
- `HUMAN_LIKE` — tắt/bật lớp hành vi giống người (delay, nhịp ngẫu nhiên).
- `IDLE_CYCLE_CHANCE` — xác suất bỏ lỡ 1 cycle (giống người thật).

## Anti-Detection Features

1. **Human-like delays**: Random delays between actions (250-1100ms pre-request, longer on some requests)
2. **Irregular timing**: Loop intervals randomized between 2-8 minutes
3. **Idle cycles**: 15% chance to skip a cycle entirely (simulating user not opening app)
4. **Claim threshold randomization**: ±35% randomization on claim timing
5. **Task spacing**: 2-5 minute gaps between tasks
6. **Network retry with backoff**: Transient errors retried with increasing delays
7. **InitData refresh**: Proactive refresh before expiry to avoid auth failures

## Revenue Estimation

Based on typical Telegram mining bot mechanics:
- **Mining rewards**: Usually 0.1-1.0 tokens/hour depending on level
- **Task rewards**: Usually 1-10 tokens per task (repeatable every 2-4 hours)
- **Boost/click rewards**: Usually 0.01-0.1 tokens per click
- **Daily earnings**: Approximately 5-50 tokens/day depending on activity level

**Note**: Actual earnings depend on:
- Bot's tokenomics and reward structure
- Token value (if listed on exchanges)
- Your mining level and upgrades
- Available tasks and their cooldowns

## Lưu ý

- Mỗi lần bắt đầu mine game yêu cầu giải 1 câu toán (đã tự động giải).
- Mining là thụ động theo thời gian; claim định kỳ để gom reward.
- Dùng tool có rủi ro bị flag là bot (airdrop cấm automation). Tự chịu trách nhiệm.
- **Cần reverse-engineer API trước khi bot hoạt động đầy đủ.**