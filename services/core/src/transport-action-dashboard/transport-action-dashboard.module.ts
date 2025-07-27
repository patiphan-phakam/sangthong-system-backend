import { Module } from '@nestjs/common';
import { TransportActionDashboardService } from './transport-action-dashboard.service';
import { TransportActionDashboardController } from './transport-action-dashboard.controller';
import { PrismaService } from 'src/prisma/prisma.service';
import { TransportActionDashboardRepo } from './transport-action-dashboard.repo';
import { UserRepo } from 'src/user/user.repo';

@Module({
  controllers: [TransportActionDashboardController],
  providers: [
    TransportActionDashboardService,
    PrismaService,
    TransportActionDashboardRepo,UserRepo
  ],
  exports: [TransportActionDashboardService],
})
export class TransportActionDashboardModule {}
