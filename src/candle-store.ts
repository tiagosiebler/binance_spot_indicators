import type { KlineInterval } from 'binance';

import { candleKey } from './normalizers';
import type { CandleStore, CandleStoreSnapshot, CandleUpsertResult, NormalizedCandle } from './types';

export class InMemoryCandleStore implements CandleStore {
  private readonly candlesByKey = new Map<string, NormalizedCandle>();

  public upsert(candle: NormalizedCandle): CandleUpsertResult {
    const key = candleKey(candle);
    const previous = this.candlesByKey.get(key);

    if (!previous) {
      this.candlesByKey.set(key, candle);
      return { status: 'inserted', candle };
    }

    if (isDuplicate(previous, candle)) {
      return { status: 'duplicate', candle: previous, previous };
    }

    if (isStale(previous, candle)) {
      return { status: 'stale', candle: previous, previous };
    }

    const merged: NormalizedCandle = {
      ...candle,
      final: previous.final || candle.final,
      eventTime: Math.max(previous.eventTime, candle.eventTime),
    };

    this.candlesByKey.set(key, merged);
    return { status: 'updated', candle: merged, previous };
  }

  public get(symbol: string, interval: KlineInterval, openTime: number): NormalizedCandle | undefined {
    return this.candlesByKey.get(`${symbol.toUpperCase()}:${interval}:${openTime}`);
  }

  public getLatest(symbol: string, interval: KlineInterval, limit: number): NormalizedCandle[] {
    return this.snapshot().candles
      .filter((candle) => candle.symbol === symbol.toUpperCase() && candle.interval === interval)
      .slice(-limit);
  }

  public snapshot(): CandleStoreSnapshot {
    const candles = [...this.candlesByKey.values()].sort((a, b) => a.openTime - b.openTime);
    return {
      candles,
      size: candles.length,
    };
  }
}

function isDuplicate(previous: NormalizedCandle, next: NormalizedCandle): boolean {
  return (
    previous.eventTime === next.eventTime &&
    previous.open === next.open &&
    previous.high === next.high &&
    previous.low === next.low &&
    previous.close === next.close &&
    previous.volume === next.volume &&
    previous.quoteVolume === next.quoteVolume &&
    previous.trades === next.trades &&
    previous.final === next.final
  );
}

function isStale(previous: NormalizedCandle, next: NormalizedCandle): boolean {
  if (previous.final && !next.final) {
    return true;
  }

  if (previous.eventTime > next.eventTime && previous.final === next.final) {
    return true;
  }

  return false;
}
