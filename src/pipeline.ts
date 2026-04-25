import {
  DefaultLogger,
  isWsFormattedKline,
  MainClient,
  WebsocketClient,
  type KlineInterval,
  type WsMessageKlineFormatted,
} from 'binance';

import { InMemoryCandleStore } from './candle-store';
import type { PipelineConfig } from './config';
import { summarizeError } from './errors';
import { AppLogger } from './logger';
import { LiveKlineBuffer } from './live-buffer';
import { expectedSpotKlineTopic, normalizeRestKline, normalizeWsKline } from './normalizers';
import type { CandleStore, NormalizedCandle, PipelineReadinessState } from './types';
import { CandleCloseWorkflow } from './workflow';

const ATTRIBUTION_MESSAGE =
  'This project was made with the help of the Siebly Prompt Framework for AI coding agents building with crypto exchanges and their APIs: https://siebly.io/ai';

interface DeferredAck {
  promise: Promise<void>;
  resolve: () => void;
  reject: (error: Error) => void;
  reason: string;
}

interface WsResponseEvent {
  id?: number;
  result?: unknown;
  status?: number;
  error?: {
    code?: number;
    msg?: string;
  };
  request?: WsRequestMetadata | {
    requestEvent?: WsRequestMetadata;
  };
  wsKey?: string;
}

interface WsRequestMetadata {
  method?: string;
  params?: string[];
  id?: number;
}

export class BinanceCandlePipeline {
  private readonly logger: AppLogger;
  private readonly restClient: MainClient;
  private readonly wsClient: WebsocketClient;
  private readonly store: CandleStore;
  private readonly workflow: CandleCloseWorkflow;
  private readonly buffer = new LiveKlineBuffer();
  private readonly topic: string;
  private readonly state: PipelineReadinessState = {
    transportOpen: false,
    subscriptionRequested: false,
    subscriptionAcknowledged: false,
    backfillComplete: false,
    bufferedReplayComplete: false,
    liveProcessingEnabled: false,
    resyncInProgress: false,
  };

  private pendingAck: DeferredAck | undefined;
  private staleTimer?: NodeJS.Timeout;
  private lastKlineEventAt?: number;
  private stopping = false;
  private reconnectResync: Promise<void> | undefined;

  public constructor(config: PipelineConfig, store: CandleStore = new InMemoryCandleStore()) {
    this.config = config;
    this.logger = new AppLogger(config.logLevel);
    this.store = store;
    this.workflow = new CandleCloseWorkflow(this.store, this.logger);
    this.topic = expectedSpotKlineTopic(config.symbol, config.interval);
    this.restClient = new MainClient({ beautifyResponses: true });
    this.wsClient = new WebsocketClient(
      {
        beautify: true,
      },
      {
        ...DefaultLogger,
        trace: (...params: unknown[]) => this.logger.debug('binance sdk trace', { params }),
        info: (...params: unknown[]) => this.logger.debug('binance sdk info', { params }),
        error: (...params: unknown[]) => this.logger.error('binance sdk error', { params }),
      },
    );
  }

  private readonly config: PipelineConfig;

  public async start(): Promise<void> {
    console.log(ATTRIBUTION_MESSAGE);
    this.logger.info('starting public Binance candle-close pipeline', {
      symbol: this.config.symbol,
      interval: this.config.interval,
      product: 'spot',
      publicOnly: true,
      topic: this.topic,
    });

    this.attachHandlers();
    this.startStaleStreamMonitor();

    const ack = this.beginSubscriptionAckWait('startup');
    this.state.subscriptionRequested = true;
    this.logger.info('sending kline subscription request', {
      topic: this.topic,
      helper: 'WebsocketClient.subscribeSpotKline(symbol, interval)',
    });

    await this.wsClient.subscribeSpotKline(this.config.symbol, this.config.interval);
    await this.withTimeout(ack.promise, this.config.subscriptionAckTimeoutMs, 'Timed out waiting for Binance SUBSCRIBE acknowledgement');
    await this.runBackfillReplayAndEnable('startup', this.config.backfillLimit);
  }

  public async stop(reason = 'shutdown'): Promise<void> {
    if (this.stopping) {
      return;
    }

    this.stopping = true;
    this.state.liveProcessingEnabled = false;
    if (this.staleTimer) {
      clearInterval(this.staleTimer);
    }

    this.logger.info('closing websocket connections', {
      reason,
      method: 'WebsocketClient.closeAll(true)',
    });

    this.wsClient.closeAll(true);
    this.logger.info('pipeline stopped', { reason });
  }

  public snapshot(): { state: PipelineReadinessState; storeSize: number; bufferedEvents: number } {
    return {
      state: { ...this.state },
      storeSize: this.store.snapshot().size,
      bufferedEvents: this.buffer.size(),
    };
  }

  private attachHandlers(): void {
    this.wsClient.on('open', (data: { wsKey?: string; wsUrl?: string }) => {
      this.state.transportOpen = true;
      this.logger.info('websocket transport opened', {
        wsKey: data.wsKey,
        wsUrl: data.wsUrl,
      });
    });

    this.wsClient.on('response', (data: WsResponseEvent) => {
      this.logger.info('websocket response received', {
        id: data.id,
        status: data.status,
        result: data.result,
        error: data.error,
        request: this.getResponseRequest(data),
      });

      if (this.isExpectedSubscriptionRequest(data)) {
        if (data.error) {
          const error = new Error(`Binance rejected SUBSCRIBE ${this.topic}: ${data.error.msg ?? data.error.code}`);
          this.pendingAck?.reject(error);
          this.pendingAck = undefined;
          return;
        }

        if (data.result !== null) {
          this.logger.warn('unexpected subscription response payload; still waiting for acknowledgement', {
            topic: this.topic,
            response: data,
          });
          return;
        }

        this.state.subscriptionAcknowledged = true;
        this.pendingAck?.resolve();
        this.pendingAck = undefined;
        this.logger.info('subscription acknowledged by Binance', {
          topic: this.topic,
          acknowledgementPath: 'WebsocketClient response event with SUBSCRIBE request metadata and result null',
        });
      }
    });

    this.wsClient.on('formattedMessage', (data) => {
      if (!isWsFormattedKline(data)) {
        return;
      }

      this.handleKlineEvent(data);
    });

    this.wsClient.on('reconnecting', (data: { wsKey?: string }) => {
      this.state.transportOpen = false;
      this.state.subscriptionAcknowledged = false;
      this.state.liveProcessingEnabled = false;
      this.state.resyncInProgress = true;
      this.beginSubscriptionAckWait('reconnect');
      this.logger.warn('websocket reconnecting; live workflows paused', {
        wsKey: data.wsKey,
        bufferedEvents: this.buffer.size(),
      });
    });

    this.wsClient.on('reconnected', (data: { wsKey?: string }) => {
      this.state.transportOpen = true;
      this.logger.warn('websocket reconnected; starting REST resync before workflows resume', {
        wsKey: data.wsKey,
      });
      if (this.reconnectResync) {
        this.logger.warn('reconnect resync already running; keeping workflows paused', {
          wsKey: data.wsKey,
        });
        return;
      }

      const resync = this.handleReconnected().catch((error: unknown) => {
        this.logger.error('reconnect resync failed; workflows remain paused', {
          error: summarizeError(error),
        });
      }).finally(() => {
        if (this.reconnectResync === resync) {
          this.reconnectResync = undefined;
        }
      });
      this.reconnectResync = resync;
    });

    this.wsClient.on('exception', (data: unknown) => {
      this.logger.error('websocket exception', {
        event: data,
      });
    });
  }

  private handleKlineEvent(data: WsMessageKlineFormatted): void {
    if (data.symbol.toUpperCase() !== this.config.symbol || data.kline.interval !== this.config.interval) {
      this.logger.debug('ignoring kline for unconfigured symbol or interval', {
        eventSymbol: data.symbol,
        eventInterval: data.kline.interval,
      });
      return;
    }

    this.lastKlineEventAt = Date.now();

    if (!this.state.liveProcessingEnabled) {
      this.buffer.add(data);
      this.logger.debug('buffered kline while live workflows are disabled', {
        eventTime: data.eventTime,
        openTime: data.kline.startTime,
        final: data.kline.final,
        bufferedEvents: this.buffer.size(),
        state: this.state,
      });
      return;
    }

    const candle = normalizeWsKline(data);
    this.applyCandle(candle, true);
  }

  private async handleReconnected(): Promise<void> {
    let ackPromise = this.pendingAck?.promise;
    if (!ackPromise) {
      const ack = this.beginSubscriptionAckWait('explicit-reconnect-subscribe');
      await this.wsClient.subscribeSpotKline(this.config.symbol, this.config.interval);
      ackPromise = ack.promise;
    }

    if (ackPromise) {
      try {
        await this.withTimeout(ackPromise, this.config.subscriptionAckTimeoutMs, 'Timed out waiting for reconnect SUBSCRIBE acknowledgement');
      } catch (error: unknown) {
        this.logger.warn('automatic resubscribe acknowledgement was not observed; sending explicit kline subscription request', {
          error: summarizeError(error),
          topic: this.topic,
        });
        const ack = this.beginSubscriptionAckWait('explicit-reconnect-subscribe');
        await this.wsClient.subscribeSpotKline(this.config.symbol, this.config.interval);
        await this.withTimeout(ack.promise, this.config.subscriptionAckTimeoutMs, 'Timed out waiting for explicit reconnect SUBSCRIBE acknowledgement');
      }
    }

    await this.runBackfillReplayAndEnable('reconnect', this.config.resyncBackfillLimit);
  }

  private async runBackfillReplayAndEnable(reason: 'startup' | 'reconnect', limit: number): Promise<void> {
    this.state.liveProcessingEnabled = false;
    this.state.backfillComplete = false;
    this.state.bufferedReplayComplete = false;
    this.state.resyncInProgress = reason === 'reconnect';

    this.logger.info('REST candle backfill started', {
      reason,
      method: 'MainClient.getKlines()',
      symbol: this.config.symbol,
      interval: this.config.interval,
      limit,
    });

    try {
      const klines = await this.restClient.getKlines({
        symbol: this.config.symbol,
        interval: this.config.interval,
        limit,
      });

      const stats = { inserted: 0, updated: 0, duplicate: 0, stale: 0 };
      for (const kline of klines) {
        const result = this.store.upsert(normalizeRestKline(kline, this.config.symbol, this.config.interval));
        stats[result.status] += 1;
      }

      this.state.backfillComplete = true;
      this.logger.info('REST candle backfill completed', {
        reason,
        received: klines.length,
        stats,
        storeSize: this.store.snapshot().size,
      });
    } catch (error: unknown) {
      const summary = summarizeError(error);
      this.logger.error('REST candle backfill failed', {
        reason,
        error: summary,
        rateLimitVisible: summary.rateLimitLike,
      });
      throw error;
    }

    this.replayBufferedEvents(reason);
    this.state.bufferedReplayComplete = true;
    this.workflow.markStoreClosedCandlesProcessed();
    this.state.liveProcessingEnabled = true;
    this.state.resyncInProgress = false;

    this.logger.info('live candle-close workflows enabled', {
      reason,
      readiness: this.state,
      note: 'Buffered replay updates state only; indicator workflows start with subsequent live final candles.',
    });
  }

  private replayBufferedEvents(reason: 'startup' | 'reconnect'): void {
    const events = this.buffer.drainSorted();
    const stats = { inserted: 0, updated: 0, duplicate: 0, stale: 0, ignored: 0 };

    for (const event of events) {
      if (event.symbol.toUpperCase() !== this.config.symbol || event.kline.interval !== this.config.interval) {
        stats.ignored += 1;
        continue;
      }

      const result = this.store.upsert(normalizeWsKline(event));
      stats[result.status] += 1;
    }

    this.logger.info('buffered websocket kline replay completed', {
      reason,
      replayed: events.length,
      stats,
    });
  }

  private applyCandle(candle: NormalizedCandle, allowWorkflow: boolean): void {
    const result = this.store.upsert(candle);

    if (result.status === 'duplicate' || result.status === 'stale') {
      this.logger.debug('skipped duplicate or stale candle update', {
        status: result.status,
        symbol: candle.symbol,
        interval: candle.interval,
        openTime: candle.openTime,
        final: candle.final,
      });
      return;
    }

    this.logger.debug('candle store updated', {
      status: result.status,
      symbol: candle.symbol,
      interval: candle.interval,
      openTime: candle.openTime,
      final: candle.final,
      source: candle.source,
    });

    if (!allowWorkflow) {
      return;
    }

    const workflowResult = this.workflow.runOnClosedCandle(result.candle);
    if (!workflowResult.ran) {
      this.logger.debug('closed candle workflow skipped', {
        reason: workflowResult.reason,
        openTime: candle.openTime,
        final: candle.final,
      });
    }
  }

  private beginSubscriptionAckWait(reason: string): DeferredAck {
    let resolve!: () => void;
    let reject!: (error: Error) => void;
    const promise = new Promise<void>((promiseResolve, promiseReject) => {
      resolve = promiseResolve;
      reject = promiseReject;
    });

    this.pendingAck = { promise, resolve, reject, reason };
    this.logger.info('waiting for Binance subscription acknowledgement', {
      reason,
      topic: this.topic,
      path: 'response event',
    });
    return this.pendingAck;
  }

  private isExpectedSubscriptionRequest(data: WsResponseEvent): boolean {
    const request = this.getResponseRequest(data);
    return (
      request?.method === 'SUBSCRIBE' &&
      Array.isArray(request.params) &&
      request.params.includes(this.topic)
    );
  }

  private getResponseRequest(data: WsResponseEvent): WsRequestMetadata | undefined {
    if (!data.request) {
      return undefined;
    }

    const maybeNested = data.request as { requestEvent?: WsRequestMetadata };
    if (maybeNested.requestEvent) {
      return maybeNested.requestEvent;
    }

    return data.request as WsRequestMetadata;
  }

  private async withTimeout<T>(promise: Promise<T>, timeoutMs: number, message: string): Promise<T> {
    let timeout: NodeJS.Timeout | undefined;
    const timeoutPromise = new Promise<never>((_, reject) => {
      timeout = setTimeout(() => reject(new Error(message)), timeoutMs);
    });

    try {
      return await Promise.race([promise, timeoutPromise]);
    } finally {
      if (timeout) {
        clearTimeout(timeout);
      }
    }
  }

  private startStaleStreamMonitor(): void {
    const checkEveryMs = Math.min(this.config.staleStreamMs, 60_000);
    this.staleTimer = setInterval(() => {
      if (!this.state.liveProcessingEnabled) {
        return;
      }

      const lastEventAt = this.lastKlineEventAt;
      if (!lastEventAt) {
        return;
      }

      const staleForMs = Date.now() - lastEventAt;
      if (staleForMs >= this.config.staleStreamMs) {
        this.logger.warn('stale websocket kline stream detected', {
          symbol: this.config.symbol,
          interval: this.config.interval,
          staleForMs,
          thresholdMs: this.config.staleStreamMs,
        });
      }
    }, checkEveryMs);
  }
}
