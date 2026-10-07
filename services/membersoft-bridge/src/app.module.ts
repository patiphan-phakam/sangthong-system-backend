import { DynamicModule, Module } from '@nestjs/common';
import { APP_FILTER } from '@nestjs/core';
import { BridgeConfig } from './config';
import { BRIDGE_CONFIG, BridgeKeyGuard } from './common/bridge-key.guard';
import { PipeExceptionFilter } from './common/pipe-exception.filter';
import { EchoController } from './echo/echo.controller';
import { HealthController } from './health.controller';
import { RECEIPT_STORE, ReceiptStore } from './receipts/receipt-store';
import { ReceiptsController } from './receipts/receipts.controller';

@Module({})
export class AppModule {
  // store ส่งเข้ามาจากภายนอก — ตอนรันจริงเป็น PrismaReceiptStore, ใน test ใช้ตัวในหน่วยความจำได้
  static register(
    config: BridgeConfig,
    deps: { receiptStore: ReceiptStore },
  ): DynamicModule {
    return {
      module: AppModule,
      controllers: [HealthController, EchoController, ReceiptsController],
      providers: [
        { provide: BRIDGE_CONFIG, useValue: config },
        { provide: RECEIPT_STORE, useValue: deps.receiptStore },
        BridgeKeyGuard,
        { provide: APP_FILTER, useClass: PipeExceptionFilter },
      ],
    };
  }
}
