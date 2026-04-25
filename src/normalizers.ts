import type { Kline, KlineInterval, WsMessageKlineFormatted } from 'binance';

import type { NormalizedCandle } from './types';

export function expectedSpotKlineTopic(symbol: string, interval: KlineInterval): string {
  return `${symbol.toLowerCase()}@kline_${interval}`;
}

export function candleKey(candle: Pick<NormalizedCandle, 'symbol' | 'interval' | 'openTime'>): string {
  return `${candle.symbol}:${candle.interval}:${candle.openTime}`;
}

export function normalizeRestKline(
  kline: Kline,
  symbol: string,
  interval: KlineInterval,
  nowMs: number = Date.now(),
): NormalizedCandle {
  return {
    exchange: 'binance',
    product: 'spot',
    symbol: symbol.toUpperCase(),
    interval,
    openTime: kline[0],
    open: Number(kline[1]),
    high: Number(kline[2]),
    low: Number(kline[3]),
    close: Number(kline[4]),
    volume: Number(kline[5]),
    closeTime: kline[6],
    quoteVolume: Number(kline[7]),
    trades: kline[8],
    takerBaseVolume: Number(kline[9]),
    takerQuoteVolume: Number(kline[10]),
    final: kline[6] <= nowMs,
    eventTime: kline[6],
    source: 'rest',
  };
}

export function normalizeWsKline(data: WsMessageKlineFormatted): NormalizedCandle {
  return {
    exchange: 'binance',
    product: 'spot',
    symbol: data.kline.symbol.toUpperCase(),
    interval: data.kline.interval,
    openTime: data.kline.startTime,
    closeTime: data.kline.endTime,
    eventTime: data.eventTime,
    open: data.kline.open,
    high: data.kline.high,
    low: data.kline.low,
    close: data.kline.close,
    volume: data.kline.volume,
    quoteVolume: data.kline.quoteVolume,
    trades: data.kline.trades,
    takerBaseVolume: data.kline.volumeActive,
    takerQuoteVolume: data.kline.quoteVolumeActive,
    final: data.kline.final,
    source: 'websocket',
  };
}
