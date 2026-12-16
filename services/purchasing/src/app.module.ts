import { DynamicModule, Module } from '@nestjs/common';
import { APP_GUARD } from '@nestjs/core';
import { AuthGuard } from './common/auth';
import { PrismaService } from './common/prisma.service';
import { PermissionCatalog, PermissionStore } from './common/permissions';
import { PermissionsController } from './common/permissions.controller';
import { PERMISSIONS } from './permissions.catalog';
import { ServiceConfig } from './config';
import { AgreementsController } from './agreements.controller';
import { DealsController } from './deals.controller';
import { PoContextController } from './po-context.controller';
import { ProposalsController } from './proposals.controller';
import { RepStockController } from './rep-stock.controller';
import { RepReturnsController } from './rep-returns.controller';
import { FilesController } from './files.controller';
import { ClaimsController } from './claims.controller';
import { PromotionsController } from './promotions.controller';
import { PoForecastInternalController } from './po-forecast-internal.controller';
import { AutoCancelJob, SettingsController } from './settings.controller';
import { HealthController } from './health.controller';
import { AlertsInternalController } from './alerts.internal';
import { MastersController } from './masters.controller';
import { OutboxDispatcher } from './outbox';
import { PosController } from './pos.controller';
import { ReceivingController } from './receiving.controller';
import { RepController } from './rep.controller';
import { Catalog } from './catalog';
import { ReorderController, SalesSync } from './reorder.controller';

@Module({})
export class AppModule {
  static register(config: ServiceConfig): DynamicModule {
    return {
      module: AppModule,
      controllers: [HealthController, AlertsInternalController, PermissionsController, MastersController, PosController, ReceivingController, DealsController, RepController, ReorderController, FilesController, SettingsController, PromotionsController, AgreementsController, PoContextController, ProposalsController, RepStockController, RepReturnsController, ClaimsController, PoForecastInternalController],
      providers: [
        { provide: ServiceConfig, useValue: config },
        PrismaService,
        { provide: PermissionCatalog, useValue: { defs: PERMISSIONS } },
        PermissionStore,
        OutboxDispatcher,
        SalesSync,
        Catalog,
        AutoCancelJob,
        { provide: APP_GUARD, useClass: AuthGuard },
      ],
    };
  }
}
