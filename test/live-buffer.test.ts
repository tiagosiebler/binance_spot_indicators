import assert from 'node:assert/strict';
import test from 'node:test';

import type { WsMessageKlineFormatted } from 'binance';

import { LiveKlineBuffer } from '../src/live-buffer';

test('live kline buffer drains in deterministic event-time order', () => {
  const buffer = new LiveKlineBuffer();

  buffer.add(makeEvent(3_000, 2_000));
  buffer.add(makeEvent(1_000, 3_000));
  buffer.add(makeEvent(1_000, 1_000));

  const drained = buffer.drainSorted();

  assert.deepEqual(
    drained.map((event) => [event.eventTime, event.kline.startTime]),
    [
      [1_000, 1_000],
      [1_000, 3_000],
      [3_000, 2_000],
    ],
  );
  assert.equal(buffer.size(), 0);
});

function makeEvent(eventTime: number, startTime: number): WsMessageKlineFormatted {
  return {
    eventType: 'kline',
    wsMarket: 'spot',
    wsKey: 'main',
    streamName: 'btcusdt@kline_1m',
    eventTime,
    symbol: 'BTCUSDT',
    kline: {
      startTime,
      endTime: startTime + 59_999,
      symbol: 'BTCUSDT',
      interval: '1m',
      firstTradeId: 1,
      lastTradeId: 2,
      open: 1,
      close: 1,
      high: 1,
      low: 1,
      volume: 1,
      trades: 1,
      final: false,
      quoteVolume: 1,
      volumeActive: 1,
      quoteVolumeActive: 1,
      ignored: 0,
    },
  };
}
