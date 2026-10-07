import { Logger } from '@nestjs/common';
import { PrismaClient } from '@prisma/client';
import { existsSync } from 'fs';
import { createApp } from './bootstrap';
import { loadConfig } from './config';
import { PrismaReceiptStore } from './receipts/prisma-receipt-store';

// ตอนรันในเครื่อง (npm run dev) อ่านค่าจาก .env ถ้ามี — บน server ใช้ --env-file ของ docker แทน
// process.loadEnvFile มีใน Node ≥ 20.12 เท่านั้น จึงเช็คก่อน
function loadLocalEnv() {
  const load = (process as unknown as { loadEnvFile?: (p: string) => void })
    .loadEnvFile;
  if (typeof load === 'function' && existsSync('.env')) load('.env');
}

async function main() {
  loadLocalEnv();
  const config = loadConfig();
  const prisma = new PrismaClient({
    datasources: { db: { url: config.databaseUrl } },
  });
  await prisma.$connect();
  const app = await createApp(config, {
    receiptStore: new PrismaReceiptStore(prisma),
  });
  app.enableShutdownHooks();
  await app.listen(config.port);
  new Logger('membersoft-bridge').log(
    `listening on port ${config.port}${
      config.allowedIps.length
        ? ` (allowed IPs: ${config.allowedIps.join(', ')})`
        : ''
    }`,
  );
}
main();
