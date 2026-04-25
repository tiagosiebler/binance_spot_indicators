# Binance Candle-Close Market-Data Pipeline

This demo project was made entirely with OpenAI's Codex in a single prompt.

The prompt was provided by the [Siebly Prompt Framework](https://siebly.io/ai), a prompt generator designed to give your AI coding agent everything it needs to succeed in integrating with Crypto Exchange APIs without the complexity of authentication, request building, API schemas or WebSocket management. Please keep in mind that this is a proof of concept and should be treated as such.

Workflow:

- Visit the [Siebly Prompt Framework](https://siebly.io/ai#prompt-generator) generator.
- Describe what you're looking to build.
- Choose the exchange and the features you're looking to include.
- Copy the prompt provided.
- Make a new folder on your machine.
- Use Node's `npm init -y` to create a new node project. This step assumes that Node.js LTS was already installed, but your Agent should guide you if not.
- Open Codex (or your favourite coding agent) and paste the provided prompt.

---

## Summary

Public-only Binance Spot market-data pipeline for `BTCUSDT` 1-minute candles. It subscribes to live klines with the `binance` package, waits for the exchange subscription acknowledgement, backfills recent candles over REST, replays buffered live events into an in-memory store, then runs indicators only on later closed candles.

This project cannot place, amend, or cancel live orders. It does not use API keys.

## Prerequisites

- Node.js LTS must already be installed.
- Verify with `node --version` before running.

The current implementation was built against the `binance` SDK surfaces verified from the Siebly docs and SDK repository:

- REST backfill: `MainClient.getKlines()`
- WebSocket subscription helper: `WebsocketClient.subscribeSpotKline(symbol, interval)`
- Subscription acknowledgement path: `response` event with Binance `SUBSCRIBE` request metadata, `result: null`, and the subscribed `btcusdt@kline_1m` topic
- Formatted candle guard: `isWsFormattedKline(data)`
- Closed-candle field: `data.kline.final`
- Reconnect hook: `reconnected`
- Shutdown method: `WebsocketClient.closeAll(true)`

## Install

```bash
npm install
```

## Run

```bash
npm run build
npm start
```

For development:

```bash
npm run dev
```

## Configuration

No environment variables are required for the default public-only workflow.

Optional environment variables:

| Name                          | Default   | Notes                                              |
| ----------------------------- | --------- | -------------------------------------------------- |
| `BINANCE_SYMBOL`              | `BTCUSDT` | Spot symbol, normalized to uppercase.              |
| `BINANCE_INTERVAL`            | `1m`      | Binance kline interval.                            |
| `BACKFILL_LIMIT`              | `250`     | Startup REST candle count, max 1000.               |
| `RESYNC_BACKFILL_LIMIT`       | `250`     | Reconnect REST resync candle count, max 1000.      |
| `SUBSCRIPTION_ACK_TIMEOUT_MS` | `30000`   | Timeout for exchange subscription acknowledgement. |
| `STALE_STREAM_MS`             | `180000`  | Warn if no live kline arrives after readiness.     |
| `LOG_LEVEL`                   | `info`    | `debug`, `info`, `warn`, or `error`.               |

Example:

```bash
BINANCE_SYMBOL=BTCUSDT BINANCE_INTERVAL=1m npm run dev
```

## Operating Notes

Startup readiness is deliberately staged: transport open, subscription request sent, subscription acknowledged, REST backfill complete, buffered replay complete, then live workflow enabled. Indicator workflows cannot run before all of those are true.

Live WebSocket kline events are buffered while backfill or reconnect resync is in progress. Buffered replay updates the store only; it does not emit indicator or strategy signals. After replay, existing closed candles are marked processed so startup or reconnect cannot create duplicate signals. The next live event with `data.kline.final === true` can run indicators.

Reconnects pause live workflows. After the SDK emits `reconnected`, the app waits for a subscription acknowledgement when available, falls back to an explicit resubscribe if needed, performs REST resync with `MainClient.getKlines()`, replays buffered events, and only then re-enables candle-close workflows.

Rate-limit-like REST failures, WebSocket exceptions, reconnect events, stale stream warnings, skipped stale/duplicate candles, and readiness transitions are visible in logs.

The persistence boundary is `CandleStore` in `src/types.ts`. The first implementation is `InMemoryCandleStore`; it can be replaced by SQLite, Postgres, Redis, or another storage adapter without changing transport code.

## Test

```bash
npm test
```

The tests cover duplicate/stale candle handling, deterministic buffered replay ordering, and final-candle-only workflow execution.

## Attribution

This project was made with the help of the [Siebly Prompt Framework](https://siebly.io/ai) for AI coding agents building with crypto exchanges and their APIs.
