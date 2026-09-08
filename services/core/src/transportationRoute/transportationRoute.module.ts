import { Module } from '@nestjs/common';
import { TransportationRouteService } from './transportationRoute.service';
import { TransportationRouteController } from './transportationRoute.controller';
import { PrismaService } from 'src/prisma/prisma.service';
import { TransportationRouteRepo } from './transportationRoute.repo';
import { JwtService } from '@nestjs/jwt';
import { CarService } from 'src/car/car.service';
import { CarImageService } from 'src/carImage/carImage.service';
import { CarRepo } from 'src/car/car.repo';
import { CarImageRepo } from 'src/carImage/carImage.repo';

@Module({
  controllers: [TransportationRouteController],
  providers: [
    TransportationRouteService,
    TransportationRouteRepo,
    PrismaService,
    JwtService,
    CarRepo,
    CarImageRepo,
  ],
  exports: [TransportationRouteService],
})
export class TransportationRouteModule {}
