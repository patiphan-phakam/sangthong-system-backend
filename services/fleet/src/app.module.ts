import { DynamicModule, Module } from '@nestjs/common';
import { APP_GUARD } from '@nestjs/core';
import { AuthGuard, InternalKeyGuard } from './common/auth';
import { PrismaService } from './common/prisma.service';
import { PermissionCatalog, PermissionStore } from './common/permissions';
import { PermissionsController } from './common/permissions.controller';
import { PERMISSIONS } from './permissions.catalog';
import { ServiceConfig } from './config';
import { HealthController } from './health.controller';
import { AlertsInternalController } from './alerts.internal';
import { CoreClient } from './core';
import { FleetService } from './fleet.service';
import { VehiclesController } from './vehicles.controller';
import { RepairsController } from './repairs.controller';
import { OpsController } from './ops.controller';
import { FilesController } from './files.controller';

@Module({})
export class AppModule {
  static register(config: ServiceConfig): DynamicModule {
    return {
      module: AppModule,
      controllers: [HealthController, AlertsInternalController, PermissionsController, VehiclesController, RepairsController, OpsController, FilesController],
      providers: [
        { provide: ServiceConfig, useValue: config },
        PrismaService,
        { provide: PermissionCatalog, useValue: { defs: PERMISSIONS } },
        PermissionStore,
        InternalKeyGuard,
        CoreClient,
        FleetService,
        { provide: APP_GUARD, useClass: AuthGuard },
      ],
    };
  }
}
