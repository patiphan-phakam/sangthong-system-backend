import { Module } from '@nestjs/common';
import { TransportActionDashboardService } from './transport-action-dashboard.service';
import { TransportActionDashboardController } from './transport-action-dashboard.controller';
import { PrismaService } from 'src/prisma/prisma.service';
import { TransportActionDashboardRepo } from './transport-action-dashboard.repo';

@Module({
  controllers: [TransportActionDashboardController],
  providers: [
    TransportActionDashboardService,
    PrismaService,
    TransportActionDashboardRepo,
  ],
  exports: [TransportActionDashboardService],
})
export class TransportActionDashboardModule {}
