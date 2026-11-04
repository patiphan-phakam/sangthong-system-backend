import { Logger } from '@nestjs/common';
import { existsSync } from 'fs';
import { createApp } from './bootstrap';
import { loadConfig } from './config';

function loadLocalEnv() {
  const load = (process as unknown as { loadEnvFile?: (p: string) => void }).loadEnvFile;
  if (typeof load === 'function' && existsSync('.env')) load('.env');
}

async function main() {
  loadLocalEnv();
  const config = loadConfig();
  const app = await createApp(config);
  app.enableShutdownHooks();
  await app.listen(config.port);
  new Logger('purchasing').log(`listening on port ${config.port}`);
}
main();
