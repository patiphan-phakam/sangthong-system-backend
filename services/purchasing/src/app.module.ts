import { DynamicModule, Module } from '@nestjs/common';
import { APP_GUARD } from '@nestjs/core';
import { AuthGuard } from './common/auth';
import { PrismaService } from './common/prisma.service';
import { ServiceConfig } from './config';
import { DealsController } from './deals.controller';
import { FilesController } from './files.controller';
import { PromotionsController } from './promotions.controller';
import { AutoCancelJob, SettingsController } from './settings.controller';
import { HealthController } from './health.controller';
import { MastersController } from './masters.controller';
import { OutboxDispatcher } from './outbox';
import { PosController } from './pos.controller';
import { ReceivingController } from './receiving.controller';
import { RepController } from './rep.controller';
import { ReorderController, SalesSync } from './reorder.controller';

@Module({})
export class AppModule {
  static register(config: ServiceConfig): DynamicModule {
    return {
      module: AppModule,
      controllers: [HealthController, MastersController, PosController, ReceivingController, DealsController, RepController, ReorderController, FilesController, SettingsController, PromotionsController],
      providers: [
        { provide: ServiceConfig, useValue: config },
        PrismaService,
        OutboxDispatcher,
        SalesSync,
        AutoCancelJob,
        { provide: APP_GUARD, useClass: AuthGuard },
      ],
    };
  }
}
