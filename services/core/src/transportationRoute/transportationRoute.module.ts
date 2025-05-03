import { Module } from '@nestjs/common';
import { TransportationRouteService } from './transportationRoute.service';
import { TransportationRouteController } from './transportationRoute.controller';
import { PrismaService } from 'src/prisma/prisma.service';
import { TransportationRouteRepo } from './transportationRoute.repo';
import { JwtService } from '@nestjs/jwt';

@Module({
  controllers: [TransportationRouteController],
  providers: [
    TransportationRouteService,
    TransportationRouteRepo,
    PrismaService,
    JwtService,
  ],
  exports: [TransportationRouteService],
})
export class TransportationRouteModule {}
