import { DynamicModule, Module } from '@nestjs/common';
import { APP_GUARD } from '@nestjs/core';
import { AuthGuard, InternalKeyGuard } from './common/auth';
import { PrismaService } from './common/prisma.service';
import { PermissionCatalog, PermissionStore } from './common/permissions';
import { PermissionsController } from './common/permissions.controller';
import { PERMISSIONS } from './permissions.catalog';
import { ServiceConfig } from './config';
import { HealthController } from './health.controller';
import { Purchasing } from './purchasing';
import { RepGuard } from './rep-auth';
import { RepController } from './rep.controller';
import { StaffController } from './staff.controller';
import { ApptRepController, ApptService, ApptStaffController } from './appointments';
import { AlertsInternalController } from './alerts.internal';
import { FilesService, ProposalRepController, ProposalStaffController } from './proposals';

@Module({})
export class AppModule {
  static register(config: ServiceConfig): DynamicModule {
    return {
      module: AppModule,
      controllers: [HealthController, PermissionsController, RepController, StaffController, ApptStaffController, ApptRepController, AlertsInternalController, ProposalRepController, ProposalStaffController],
      providers: [
        { provide: ServiceConfig, useValue: config },
        PrismaService,
        { provide: PermissionCatalog, useValue: { defs: PERMISSIONS } },
        PermissionStore,
        InternalKeyGuard,
        RepGuard,
        Purchasing,
        ApptService,
        FilesService,
        { provide: APP_GUARD, useClass: AuthGuard },
      ],
    };
  }
}
