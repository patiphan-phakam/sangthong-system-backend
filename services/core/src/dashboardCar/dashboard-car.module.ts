import { Module } from '@nestjs/common';
import { DashboardCarService } from './dashboard-car.service';
import { DashboardCarController } from './dashboard-car.controller';
import { PrismaService } from 'src/prisma/prisma.service';
import { CarRepo } from 'src/car/car.repo';
import { CarImageRepo } from 'src/carImage/carImage.repo';
import { CarActivityLogRepo } from 'src/carActivityLog/carActivityLog.repo';
import { CarActivityRepo } from 'src/carActivity/carActivity.repo';

@Module({
  controllers: [DashboardCarController],
  providers: [
    DashboardCarService,
    PrismaService,
    CarRepo,
    CarImageRepo,
    CarActivityLogRepo,
    CarActivityRepo,
  ],
  exports: [DashboardCarService],
})
export class DashboardCarModule {}
