import { Module } from '@nestjs/common';
import { DriverLogService } from './driverLog.service';
import { DriverLogController } from './driverLog.controller';
import { PrismaService } from 'src/prisma/prisma.service';
import { DriverLogRepo } from './driverLog.repo';
import { JwtService } from '@nestjs/jwt';

@Module({
  controllers: [DriverLogController],
  providers: [DriverLogService, JwtService, DriverLogRepo, PrismaService],
  exports: [DriverLogService],
})
export class DriverLogModule {}
