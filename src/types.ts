import type { KlineInterval } from 'binance';

export type ExchangeName = 'binance';
export type ProductScope = 'spot';
export type CandleSource = 'rest' | 'websocket';

export interface NormalizedCandle {
  exchange: ExchangeName;
  product: ProductScope;
  symbol: string;
  interval: KlineInterval;
  openTime: number;
  closeTime: number;
  eventTime: number;
  open: number;
  high: number;
  low: number;
  close: number;
  volume: number;
  quoteVolume: number;
  trades: number;
  takerBaseVolume: number;
  takerQuoteVolume: number;
  final: boolean;
  source: CandleSource;
}

export type CandleUpsertStatus = 'inserted' | 'updated' | 'duplicate' | 'stale';

export interface CandleUpsertResult {
  status: CandleUpsertStatus;
  candle: NormalizedCandle;
  previous?: NormalizedCandle;
}

export interface CandleStoreSnapshot {
  candles: NormalizedCandle[];
  size: number;
}

export interface CandleStore {
  upsert(candle: NormalizedCandle): CandleUpsertResult;
  get(symbol: string, interval: KlineInterval, openTime: number): NormalizedCandle | undefined;
  getLatest(symbol: string, interval: KlineInterval, limit: number): NormalizedCandle[];
  snapshot(): CandleStoreSnapshot;
}

export interface PipelineReadinessState {
  transportOpen: boolean;
  subscriptionRequested: boolean;
  subscriptionAcknowledged: boolean;
  backfillComplete: boolean;
  bufferedReplayComplete: boolean;
  liveProcessingEnabled: boolean;
  resyncInProgress: boolean;
}
