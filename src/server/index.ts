import { existsSync } from 'node:fs';
import { resolve } from 'node:path';
import { buildApp } from './app.ts';
import { loadConfig } from './config.ts';
import { isPriced } from './cost.ts';
import { createBrain, modelOf } from './providers.ts';

if (existsSync('.env')) process.loadEnvFile('.env');

const config = loadConfig();
const brain = createBrain(config);
const app = await buildApp({ config, brain, webRoot: resolve('dist/web'), logger: true });

if (brain.mode === 'mock') app.log.warn('MOCK MODE: Margaret is a keyword script, not an AI.');
if (brain.mode === 'live' && !isPriced(modelOf(config))) {
  app.log.warn('No price is known for MODEL, so cost figures use the highest known rate.');
}
if (config.NODE_ENV === 'production' && !config.ACCESS_CODE) {
  app.log.warn('ACCESS_CODE is empty: anyone who can reach this server can spend your budget.');
}

for (const signal of ['SIGINT', 'SIGTERM'] as const) {
  process.once(signal, () => void app.close().then(() => process.exit(0)));
}

await app.listen({ host: config.HOST, port: config.PORT });
