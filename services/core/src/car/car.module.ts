import { Module } from '@nestjs/common';
import { CarService } from './car.service';
import { CarController } from './car.controller';
import { CarRepo } from './car.repo';
import { CarImageRepo } from 'src/carImage/carImage.repo';
import { PrismaService } from '../prisma/prisma.service';
import { CarActivityLogRepo } from 'src/carActivityLog/carActivityLog.repo';
import { CarActivityRepo } from 'src/carActivity/carActivity.repo';

@Module({
  controllers: [CarController],
  providers: [
    CarController,
    CarService,
    CarRepo,
    CarImageRepo,
    CarActivityLogRepo,
    CarActivityRepo,
    PrismaService,
  ],
  exports: [CarService],
})
export class CarModule {}
