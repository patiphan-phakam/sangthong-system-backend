import { Module } from '@nestjs/common';
import { CarActivityLogService } from './carActivityLog.service';
import { CarActivityLogController } from './carActivityLog.controller';
import { PrismaService } from 'src/prisma/prisma.service';
import { CarActivityLogRepo } from './carActivityLog.repo';

@Module({
  controllers: [CarActivityLogController],
  providers: [CarActivityLogService, CarActivityLogRepo, PrismaService],
  exports: [CarActivityLogService],
})
export class CarActivityLogModule {}
