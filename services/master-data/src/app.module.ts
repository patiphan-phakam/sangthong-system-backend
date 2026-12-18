import { CardsController } from './cards.controller';
import { DynamicModule, Module } from '@nestjs/common';
import { APP_FILTER, APP_GUARD } from '@nestjs/core';
import { AuthGuard, InternalKeyGuard } from './common/auth';
import { PrismaService } from './common/prisma.service';
import { PrismaErrorFilter } from './common/prisma-errors.filter';
import { PermissionCatalog, PermissionStore } from './common/permissions';
import { PermissionsController } from './common/permissions.controller';
import { PERMISSIONS } from './permissions.catalog';
import { ServiceConfig } from './config';
import { HealthController } from './health.controller';
import { AlertsInternalController } from './alerts.internal';
import { ReferenceController } from './reference.controller';
import { ProductsController } from './products.controller';
import { BarcodesController } from './barcodes.controller';
import { PricesController } from './prices.controller';
import { PartiesController } from './parties.controller';
import { AuditController } from './audit.controller';
import { InternalController } from './internal.controller';
import { MembersInternalController } from './members.internal';
import { Catalog } from './catalog';
import { CostClient, Pricing } from './pricing';
import { Events, OutboxDispatcher } from './outbox';
import { CoreSyncController, CoreSyncDispatcher } from './core-sync';
import { FeedController, FeedKeyGuard } from './feed.controller';
import { CustomerCoreSyncController, CustomerCoreSyncDispatcher, CustomerRequestsController, ExtCustomersController, FeedCustomersController } from './customers-ext';
import { FeedSettingsController, MsFeedController, MsFeedKeyGuard } from './feed-membersoft';

@Module({})
export class AppModule {
  static register(config: ServiceConfig): DynamicModule {
    return {
      module: AppModule,
      controllers: [HealthController, AlertsInternalController, PermissionsController, ReferenceController, ProductsController, BarcodesController, PricesController, PartiesController, AuditController, InternalController, MembersInternalController, CardsController, CoreSyncController, MsFeedController, FeedController, FeedSettingsController, ExtCustomersController, FeedCustomersController, CustomerRequestsController, CustomerCoreSyncController],
      providers: [
        { provide: ServiceConfig, useValue: config },
        PrismaService,
        { provide: PermissionCatalog, useValue: { defs: PERMISSIONS } },
        PermissionStore,
        InternalKeyGuard,
        Events,
        OutboxDispatcher,
        CoreSyncDispatcher,
        CustomerCoreSyncDispatcher,
        FeedKeyGuard,
        MsFeedKeyGuard,
        Catalog,
        CostClient,
        Pricing,
        { provide: APP_GUARD, useClass: AuthGuard },
        { provide: APP_FILTER, useClass: PrismaErrorFilter },
      ],
    };
  }
}
