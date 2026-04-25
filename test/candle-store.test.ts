import assert from 'node:assert/strict';
import test from 'node:test';

import { InMemoryCandleStore } from '../src/candle-store';
import type { NormalizedCandle } from '../src/types';

test('in-memory store deduplicates and refuses to downgrade a final candle', () => {
  const store = new InMemoryCandleStore();
  const closed = makeCandle({ final: true, eventTime: 2_000 });

  assert.equal(store.upsert(closed).status, 'inserted');
  assert.equal(store.upsert(closed).status, 'duplicate');
  assert.equal(store.upsert(makeCandle({ final: false, eventTime: 3_000 })).status, 'stale');
  assert.equal(store.get('BTCUSDT', '1m', 1_000)?.final, true);
});

test('in-memory store accepts a final update over an open candle', () => {
  const store = new InMemoryCandleStore();

  assert.equal(store.upsert(makeCandle({ final: false, close: 101, eventTime: 1_500 })).status, 'inserted');
  assert.equal(store.upsert(makeCandle({ final: true, close: 102, eventTime: 2_000 })).status, 'updated');
  assert.equal(store.getLatest('BTCUSDT', '1m', 1)[0]?.close, 102);
});

function makeCandle(overrides: Partial<NormalizedCandle>): NormalizedCandle {
  return {
    exchange: 'binance',
    product: 'spot',
    symbol: 'BTCUSDT',
    interval: '1m',
    openTime: 1_000,
    closeTime: 60_999,
    eventTime: 1_000,
    open: 100,
    high: 103,
    low: 99,
    close: 101,
    volume: 10,
    quoteVolume: 1_000,
    trades: 20,
    takerBaseVolume: 5,
    takerQuoteVolume: 500,
    final: false,
    source: 'websocket',
    ...overrides,
  };
}
