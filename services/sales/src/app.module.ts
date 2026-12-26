import { BillEditController } from './bill-edit.controller';
import { PaymentFixController } from './payment-fix.controller';
import { DynamicModule, Module } from '@nestjs/common';
import { LastPriceController } from './last-price';
import { CustomerHistoryController } from './customer-history';
import { CommissionController } from './commission.controller';
import { SaleAttachmentsController } from './sale-attachments.controller';
import { APP_FILTER, APP_GUARD } from '@nestjs/core';
import { AuthGuard, InternalKeyGuard } from './common/auth';
import { PrismaService } from './common/prisma.service';
import { PrismaErrorFilter } from './common/prisma-errors.filter';
import { PermissionCatalog, PermissionStore } from './common/permissions';
import { PermissionsController } from './common/permissions.controller';
import { PERMISSIONS } from './permissions.catalog';
import { ServiceConfig } from './config';
import { BelowCost } from './below-cost';
import { HealthController } from './health.controller';
import { SalesController } from './sales.controller';
import { ShiftsController } from './shifts.controller';
import { SetupController } from './setup.controller';
import { MembersController } from './members.controller';
import { PharmacyController } from './pharmacy.controller';
import { ReportsController } from './reports.controller';
import { TaxInvoiceController } from './tax-invoice.controller';
import { KeymapController } from './keymap.controller';
import { ReturnsController } from './returns.controller';
import { PromoInternalController } from './promo-internal.controller';
import { SaleLinesInternalController } from './sale-lines-internal.controller';
import { SaleCalc } from './sales.service';
import { MasterClient, PromoClient } from './support';
import { Events, OutboxDispatcher } from './outbox';
import { ArLink } from './ar-link';

@Module({})
export class AppModule {
  static register(config: ServiceConfig): DynamicModule {
    return {
      module: AppModule,
      controllers: [HealthController, PermissionsController, SetupController, KeymapController, MembersController, PharmacyController, ReportsController, ShiftsController, SalesController, BillEditController, PaymentFixController, ReturnsController, TaxInvoiceController, PromoInternalController, SaleLinesInternalController, SaleAttachmentsController, LastPriceController, CustomerHistoryController, CommissionController],
      providers: [
        { provide: ServiceConfig, useValue: config },
        PrismaService,
        { provide: PermissionCatalog, useValue: { defs: PERMISSIONS } },
        PermissionStore,
        InternalKeyGuard,
        Events,
        ArLink,
        OutboxDispatcher,
        MasterClient,
        PromoClient,
        SaleCalc,
        BelowCost,
        { provide: APP_GUARD, useClass: AuthGuard },
        { provide: APP_FILTER, useClass: PrismaErrorFilter },
      ],
    };
  }
}
