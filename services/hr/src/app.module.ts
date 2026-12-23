import { DynamicModule, Module } from '@nestjs/common';
import { APP_GUARD } from '@nestjs/core';
import { AuthGuard, InternalKeyGuard } from './common/auth';
import { PrismaService } from './common/prisma.service';
import { PermissionCatalog, PermissionStore } from './common/permissions';
import { PermissionsController } from './common/permissions.controller';
import { PERMISSIONS } from './permissions.catalog';
import { ServiceConfig } from './config';
import { HealthController } from './health.controller';
import { SetupController } from './setup.controller';
import { AttendanceController, PhotoStore } from './attendance.controller';
import { AlertsInternalController } from './alerts.internal';
import { HolidayController } from './holiday.controller';
import { LeaveController } from './leave.controller';
import { BonusController } from './bonus.controller';
import { PayrollController } from './payroll.controller';
import { TransportController } from './transport.controller';

@Module({})
export class AppModule {
  static register(config: ServiceConfig): DynamicModule {
    return {
      module: AppModule,
      controllers: [HealthController, PermissionsController, SetupController, AttendanceController, LeaveController, HolidayController, BonusController, PayrollController, TransportController, AlertsInternalController],
      providers: [
        { provide: ServiceConfig, useValue: config },
        PrismaService,
        { provide: PermissionCatalog, useValue: { defs: PERMISSIONS } },
        PermissionStore,
        InternalKeyGuard,
        PhotoStore,
        { provide: APP_GUARD, useClass: AuthGuard },
      ],
    };
  }
}
