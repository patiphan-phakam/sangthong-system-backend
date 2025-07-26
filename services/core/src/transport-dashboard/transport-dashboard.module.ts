import { Module } from '@nestjs/common';
import { TransportDashboardService } from './transport-dashboard.service';
import { TransportDashboardController } from './transport-dashboard.controller';
import { PrismaService } from 'src/prisma/prisma.service';
import { TransportDashboardRepo } from './transport-dashboard.repo';

@Module({
  controllers: [TransportDashboardController],
  providers: [TransportDashboardService, PrismaService, TransportDashboardRepo],
  exports: [TransportDashboardService],
})
export class TransportDashboardModule {}
