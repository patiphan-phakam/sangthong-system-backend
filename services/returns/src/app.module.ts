import { DynamicModule, Module } from '@nestjs/common';
import { APP_GUARD } from '@nestjs/core';
import { AuthGuard } from './common/auth';
import { PrismaService } from './common/prisma.service';
import { PermissionCatalog, PermissionStore } from './common/permissions';
import { PermissionsController } from './common/permissions.controller';
import { PERMISSIONS } from './permissions.catalog';
import { ServiceConfig } from './config';
import { CreditsController } from './credits.controller';
import { FilesController } from './files.controller';
import { InternalController } from './internal.controller';
import { HealthController } from './health.controller';
import { AlertsInternalController } from './alerts.internal';
import { MiscController } from './misc.controller';
import { OutboxDispatcher } from './outbox';
import { RtController } from './rt.controller';
import { SrController } from './sr.controller';

@Module({})
export class AppModule {
  static register(config: ServiceConfig): DynamicModule {
    return {
      module: AppModule,
      controllers: [HealthController, AlertsInternalController, PermissionsController, FilesController, RtController, SrController, CreditsController, MiscController, InternalController],
      providers: [
        { provide: ServiceConfig, useValue: config },
        PrismaService,
        { provide: PermissionCatalog, useValue: { defs: PERMISSIONS } },
        PermissionStore,
        OutboxDispatcher,
        { provide: APP_GUARD, useClass: AuthGuard },
      ],
    };
  }
}
