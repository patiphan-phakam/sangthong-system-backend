import { Module } from '@nestjs/common';
import { TransportationLineService } from './TransportationLine.service';
import { TransportationLineController } from './TransportationLine.controller';
import { PrismaService } from 'src/prisma/prisma.service';
import { TransportationLineRepo } from './TransportationLine.repo';

@Module({
  controllers: [TransportationLineController],
  providers: [TransportationLineService, TransportationLineRepo, PrismaService],
  exports: [TransportationLineService],
})
export class TransportationLineModule {}
