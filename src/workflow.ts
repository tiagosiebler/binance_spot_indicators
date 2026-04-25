import { calculateIndicators, type IndicatorSnapshot } from './indicators';
import { candleKey } from './normalizers';
import type { AppLogger } from './logger';
import type { CandleStore, NormalizedCandle } from './types';

export type WorkflowResult =
  | { ran: true; indicators: IndicatorSnapshot }
  | { ran: false; reason: 'open-candle' | 'already-processed' | 'not-enough-data' };

export class CandleCloseWorkflow {
  private readonly processedClosedCandles = new Set<string>();

  public constructor(
    private readonly store: CandleStore,
    private readonly logger: AppLogger,
  ) {}

  public markProcessed(candle: NormalizedCandle): void {
    if (candle.final) {
      this.processedClosedCandles.add(candleKey(candle));
    }
  }

  public markStoreClosedCandlesProcessed(): void {
    for (const candle of this.store.snapshot().candles) {
      this.markProcessed(candle);
    }
  }

  public runOnClosedCandle(candle: NormalizedCandle): WorkflowResult {
    if (!candle.final) {
      return { ran: false, reason: 'open-candle' };
    }

    const key = candleKey(candle);
    if (this.processedClosedCandles.has(key)) {
      return { ran: false, reason: 'already-processed' };
    }

    const candles = this.store.getLatest(candle.symbol, candle.interval, 100);
    const indicators = calculateIndicators(candles);
    if (!indicators) {
      return { ran: false, reason: 'not-enough-data' };
    }

    this.processedClosedCandles.add(key);
    this.logger.info('closed candle workflow ran', {
      symbol: candle.symbol,
      interval: candle.interval,
      openTime: candle.openTime,
      closeTime: candle.closeTime,
      close: candle.close,
      indicators,
    });

    return { ran: true, indicators };
  }
}
