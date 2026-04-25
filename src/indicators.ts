import type { NormalizedCandle } from './types';

export interface IndicatorSnapshot {
  close: number;
  sma5?: number;
  sma20?: number;
  rsi14?: number;
}

export function calculateIndicators(candles: NormalizedCandle[]): IndicatorSnapshot | undefined {
  const closed = candles
    .filter((candle) => candle.final)
    .sort((a, b) => a.openTime - b.openTime);

  const latest = closed.at(-1);
  if (!latest) {
    return undefined;
  }

  const closes = closed.map((candle) => candle.close);

  const snapshot: IndicatorSnapshot = {
    close: latest.close,
  };

  const sma5 = simpleMovingAverage(closes, 5);
  const sma20 = simpleMovingAverage(closes, 20);
  const rsi14 = relativeStrengthIndex(closes, 14);

  if (sma5 !== undefined) {
    snapshot.sma5 = sma5;
  }

  if (sma20 !== undefined) {
    snapshot.sma20 = sma20;
  }

  if (rsi14 !== undefined) {
    snapshot.rsi14 = rsi14;
  }

  return snapshot;
}

function simpleMovingAverage(values: number[], length: number): number | undefined {
  if (values.length < length) {
    return undefined;
  }

  const window = values.slice(-length);
  return round(window.reduce((sum, value) => sum + value, 0) / length);
}

function relativeStrengthIndex(values: number[], period: number): number | undefined {
  if (values.length < period + 1) {
    return undefined;
  }

  const window = values.slice(-(period + 1));
  let gains = 0;
  let losses = 0;

  for (let index = 1; index < window.length; index += 1) {
    const current = window[index];
    const previous = window[index - 1];
    if (current === undefined || previous === undefined) {
      return undefined;
    }

    const delta = current - previous;
    if (delta >= 0) {
      gains += delta;
    } else {
      losses += Math.abs(delta);
    }
  }

  if (losses === 0) {
    return 100;
  }

  const relativeStrength = gains / period / (losses / period);
  return round(100 - 100 / (1 + relativeStrength));
}

function round(value: number): number {
  return Number(value.toFixed(8));
}
