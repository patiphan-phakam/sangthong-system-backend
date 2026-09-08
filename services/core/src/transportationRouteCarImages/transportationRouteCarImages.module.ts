import { Module } from '@nestjs/common';
import { TransportationRouteCarImagesService } from './transportationRouteCarImages.service';
import { TransportationRouteCarImagesController } from './transportationRouteCarImages.controller';
import { PrismaService } from 'src/prisma/prisma.service';
import { TransportationRouteCarImagesRepo } from './transportationRouteCarImages.repo';
import { JwtService } from '@nestjs/jwt';

@Module({
  controllers: [TransportationRouteCarImagesController],
  providers: [
    TransportationRouteCarImagesService,
    TransportationRouteCarImagesRepo,
    PrismaService,
    JwtService,
  ],
  exports: [TransportationRouteCarImagesService],
})
export class TransportationRouteCarImagesModule {}
