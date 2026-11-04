import { DynamicModule, Module } from '@nestjs/common';
import { APP_GUARD } from '@nestjs/core';
import { AuthGuard, InternalKeyGuard } from './common/auth';
import { PrismaService } from './common/prisma.service';
import { ServiceConfig } from './config';
import { FinanceController } from './finance.controller';
import { HealthController } from './health.controller';

@Module({})
export class AppModule {
  static register(config: ServiceConfig): DynamicModule {
    return {
      module: AppModule,
      controllers: [HealthController, FinanceController],
      providers: [
        { provide: ServiceConfig, useValue: config },
        PrismaService,
        InternalKeyGuard,
        { provide: APP_GUARD, useClass: AuthGuard },
      ],
    };
  }
}
