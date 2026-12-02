import type { FastifyInstance } from 'fastify';
import { buildBff } from './app';
import { loadStandardBffConfig } from './config';
import { loadCognitoSmoke } from './cognito-smoke';
import { configureLocalPilot } from './cognito-pilot';

export async function listenLocally(app: FastifyInstance, port: number): Promise<void> {
  await app.listen({ host: '127.0.0.1', port });

  const stop = () => {
    void app.close().catch(() => {
      app.log.error('BFF shutdown failed.');
      process.exitCode = 1;
    });
  };

  process.once('SIGINT', stop);
  process.once('SIGTERM', stop);
}

async function start(): Promise<void> {
  const config = loadStandardBffConfig(process.env);
  const pilot = configureLocalPilot(process.env);
  const app = buildBff(config, undefined, pilot?.login ?? loadCognitoSmoke(process.env));
  pilot?.attach(app);
  await listenLocally(app, config.port);
}

if (require.main === module) {
  void start().catch((error: unknown) => {
    const reason = error instanceof Error && error.message.startsWith('BFF_')
      ? error.message
      : 'BFF could not start.';
    console.error(reason);
    process.exitCode = 1;
  });
}
