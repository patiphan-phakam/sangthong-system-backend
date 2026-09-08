import { Module } from '@nestjs/common';
import { TransportationRouteDetailService } from './transportationRouteDetail.service';
import { TransportationRouteDetailController } from './transportationRouteDetail.controller';
import { PrismaService } from 'src/prisma/prisma.service';
import { TransportationRouteDetailRepo } from './transportationRouteDetail.repo';
import { JwtService } from '@nestjs/jwt';

@Module({
  controllers: [TransportationRouteDetailController],
  providers: [
    TransportationRouteDetailService,
    TransportationRouteDetailRepo,
    PrismaService,
    JwtService,
  ],
  exports: [TransportationRouteDetailService],
})
export class TransportationRouteDetailModule {}
