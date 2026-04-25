import { loadConfig } from './config';
import { summarizeError } from './errors';
import { BinanceCandlePipeline } from './pipeline';

async function main(): Promise<void> {
  const pipeline = new BinanceCandlePipeline(loadConfig());

  const shutdown = async (signal: NodeJS.Signals): Promise<void> => {
    await pipeline.stop(signal);
    process.exit(0);
  };

  process.once('SIGINT', (signal) => {
    void shutdown(signal);
  });
  process.once('SIGTERM', (signal) => {
    void shutdown(signal);
  });

  try {
    await pipeline.start();
  } catch (error: unknown) {
    console.error(
      JSON.stringify({
        ts: new Date().toISOString(),
        level: 'error',
        message: 'pipeline failed to start',
        meta: { error: summarizeError(error) },
      }),
    );
    await pipeline.stop('startup-error');
    process.exitCode = 1;
  }
}

void main();
