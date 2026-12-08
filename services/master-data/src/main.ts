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
  // HOST=127.0.0.1 บน server (docker --network host) = เปิดเฉพาะในเครื่อง ให้ nginx เป็นทางเข้าเดียว
  const host = process.env.HOST || '0.0.0.0';
  await app.listen(config.port, host);
  new Logger('master-data').log(`listening on ${host}:${config.port}`);
}
main();
