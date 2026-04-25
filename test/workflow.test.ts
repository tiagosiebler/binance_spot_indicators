import assert from 'node:assert/strict';
import test from 'node:test';

import { InMemoryCandleStore } from '../src/candle-store';
import { AppLogger } from '../src/logger';
import type { NormalizedCandle } from '../src/types';
import { CandleCloseWorkflow } from '../src/workflow';

test('workflow only runs for final candles and only once per candle', () => {
  const store = new InMemoryCandleStore();
  const workflow = new CandleCloseWorkflow(store, new AppLogger('error'));

  for (let index = 0; index < 20; index += 1) {
    const candle = makeCandle(index, true);
    store.upsert(candle);
  }

  const openCandle = makeCandle(20, false);
  store.upsert(openCandle);
  assert.deepEqual(workflow.runOnClosedCandle(openCandle), { ran: false, reason: 'open-candle' });

  const finalCandle = makeCandle(20, true);
  store.upsert(finalCandle);
  const firstRun = workflow.runOnClosedCandle(finalCandle);
  assert.equal(firstRun.ran, true);
  assert.deepEqual(workflow.runOnClosedCandle(finalCandle), { ran: false, reason: 'already-processed' });
});

function makeCandle(index: number, final: boolean): NormalizedCandle {
  const openTime = index * 60_000;
  return {
    exchange: 'binance',
    product: 'spot',
    symbol: 'BTCUSDT',
    interval: '1m',
    openTime,
    closeTime: openTime + 59_999,
    eventTime: openTime + 59_999,
    open: 100 + index,
    high: 101 + index,
    low: 99 + index,
    close: 100 + index,
    volume: 10,
    quoteVolume: 1_000,
    trades: 20,
    takerBaseVolume: 5,
    takerQuoteVolume: 500,
    final,
    source: 'websocket',
  };
}
