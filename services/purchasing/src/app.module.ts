import { DynamicModule, Module } from '@nestjs/common';
import { APP_GUARD } from '@nestjs/core';
import { AuthGuard } from './common/auth';
import { PrismaService } from './common/prisma.service';
import { ServiceConfig } from './config';
import { HealthController } from './health.controller';
import { MastersController } from './masters.controller';
import { OutboxDispatcher } from './outbox';
import { PosController } from './pos.controller';
import { ReceivingController } from './receiving.controller';

@Module({})
export class AppModule {
  static register(config: ServiceConfig): DynamicModule {
    return {
      module: AppModule,
      controllers: [HealthController, MastersController, PosController, ReceivingController],
      providers: [
        { provide: ServiceConfig, useValue: config },
        PrismaService,
        OutboxDispatcher,
        { provide: APP_GUARD, useClass: AuthGuard },
      ],
    };
  }
}
