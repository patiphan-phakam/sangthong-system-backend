import { Module } from '@nestjs/common';
import { CarService } from './car.service';
import { CarController } from './car.controller';
import { CarRepo } from './car.repo';
import { PrismaService } from '../prisma/prisma.service';

@Module({
  providers: [CarController, CarService, CarRepo, PrismaService],
  exports: [CarService],
})
export class CarModule {}
