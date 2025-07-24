import { Module } from '@nestjs/common';
import { TransportDashboardService } from './transport-dashboard.service';
import { TransportDashboardController } from './transport-dashboard.controller';
import { PrismaService } from 'src/prisma/prisma.service';

@Module({
  controllers: [TransportDashboardController],
  providers: [TransportDashboardService, PrismaService],
})
export class TransportDashboardModule {}
