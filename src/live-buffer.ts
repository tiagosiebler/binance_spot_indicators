import type { WsMessageKlineFormatted } from 'binance';

export class LiveKlineBuffer {
  private readonly events: WsMessageKlineFormatted[] = [];

  public add(event: WsMessageKlineFormatted): void {
    this.events.push(event);
  }

  public size(): number {
    return this.events.length;
  }

  public drainSorted(): WsMessageKlineFormatted[] {
    const drained = this.events.splice(0, this.events.length);
    return drained.sort((a, b) => {
      if (a.eventTime !== b.eventTime) {
        return a.eventTime - b.eventTime;
      }

      return a.kline.startTime - b.kline.startTime;
    });
  }
}
