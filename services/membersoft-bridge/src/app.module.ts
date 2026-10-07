import { DynamicModule, Module } from '@nestjs/common';
import { APP_FILTER } from '@nestjs/core';
import { BridgeConfig } from './config';
import { BRIDGE_CONFIG, BridgeKeyGuard } from './common/bridge-key.guard';
import { PipeExceptionFilter } from './common/pipe-exception.filter';
import { EchoController } from './echo/echo.controller';
import { HealthController } from './health.controller';

@Module({})
export class AppModule {
  static register(config: BridgeConfig): DynamicModule {
    return {
      module: AppModule,
      controllers: [HealthController, EchoController],
      providers: [
        { provide: BRIDGE_CONFIG, useValue: config },
        BridgeKeyGuard,
        { provide: APP_FILTER, useClass: PipeExceptionFilter },
      ],
    };
  }
}
