import { Module } from '@nestjs/common';
import { TransportActionDashboardService } from './transport-action-dashboard.service';
import { TransportActionDashboardController } from './transport-action-dashboard.controller';
import { PrismaService } from 'src/prisma/prisma.service';

@Module({
  controllers: [TransportActionDashboardController],
  providers: [TransportActionDashboardService, PrismaService],
})
export class TransportActionDashboardModule {}
