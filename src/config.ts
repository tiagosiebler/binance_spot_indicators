import type { KlineInterval } from 'binance';

import { parseLogLevel, type LogLevel } from './logger';

const VALID_INTERVALS = new Set<KlineInterval>([
  '1s',
  '1m',
  '3m',
  '5m',
  '15m',
  '30m',
  '1h',
  '2h',
  '4h',
  '6h',
  '8h',
  '12h',
  '1d',
  '3d',
  '1w',
  '1M',
]);

export interface PipelineConfig {
  symbol: string;
  interval: KlineInterval;
  backfillLimit: number;
  resyncBackfillLimit: number;
  subscriptionAckTimeoutMs: number;
  staleStreamMs: number;
  logLevel: LogLevel;
}

export function loadConfig(env: NodeJS.ProcessEnv = process.env): PipelineConfig {
  const interval = parseInterval(env.BINANCE_INTERVAL ?? '1m');

  return {
    symbol: (env.BINANCE_SYMBOL ?? 'BTCUSDT').trim().toUpperCase(),
    interval,
    backfillLimit: parseInteger(env.BACKFILL_LIMIT, 250, 1, 1000),
    resyncBackfillLimit: parseInteger(env.RESYNC_BACKFILL_LIMIT, 250, 1, 1000),
    subscriptionAckTimeoutMs: parseInteger(env.SUBSCRIPTION_ACK_TIMEOUT_MS, 30_000, 1_000, 120_000),
    staleStreamMs: parseInteger(env.STALE_STREAM_MS, 180_000, 30_000, 3_600_000),
    logLevel: parseLogLevel(env.LOG_LEVEL),
  };
}

function parseInterval(value: string): KlineInterval {
  if (VALID_INTERVALS.has(value as KlineInterval)) {
    return value as KlineInterval;
  }

  throw new Error(`Unsupported BINANCE_INTERVAL "${value}". Use a Binance KlineInterval such as 1m, 5m, 1h, or 1d.`);
}

function parseInteger(
  rawValue: string | undefined,
  defaultValue: number,
  min: number,
  max: number,
): number {
  if (!rawValue) {
    return defaultValue;
  }

  const parsed = Number.parseInt(rawValue, 10);
  if (!Number.isInteger(parsed) || parsed < min || parsed > max) {
    throw new Error(`Invalid numeric config "${rawValue}". Expected an integer from ${min} to ${max}.`);
  }

  return parsed;
}
