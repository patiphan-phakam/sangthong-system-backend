import { DynamicModule, Module } from '@nestjs/common';
import { APP_GUARD } from '@nestjs/core';
import { AuthGuard, InternalKeyGuard } from './common/auth';
import { PrismaService } from './common/prisma.service';
import { PermissionCatalog, PermissionStore } from './common/permissions';
import { PermissionsController } from './common/permissions.controller';
import { PERMISSIONS } from './permissions.catalog';
import { ServiceConfig } from './config';
import { FinanceController } from './finance.controller';
import { ApController } from './ap.controller';
import { HealthController } from './health.controller';
import { AlertsInternalController } from './alerts.internal';
import { ArController } from './ar.controller';
import { ArSettleController } from './ar-settle.controller';
import { ArCreditController } from './ar-credit.controller';
import { ArService } from './ar.service';

@Module({})
export class AppModule {
  static register(config: ServiceConfig): DynamicModule {
    return {
      module: AppModule,
      controllers: [HealthController, AlertsInternalController, PermissionsController, FinanceController, ApController, ArController, ArSettleController, ArCreditController],
      providers: [
        { provide: ServiceConfig, useValue: config },
        PrismaService,
        ArService,
        { provide: PermissionCatalog, useValue: { defs: PERMISSIONS } },
        PermissionStore,
        InternalKeyGuard,
        { provide: APP_GUARD, useClass: AuthGuard },
      ],
    };
  }
}
