import { Module } from '@nestjs/common';
import { DriverDetailService } from './driverDetail.service';
import { DriverDetailController } from './driverDetail.controller';
import { PrismaService } from 'src/prisma/prisma.service';
import { DriverDetailRepo } from './driverDetail.repo';
import { JwtService } from '@nestjs/jwt';

@Module({
  controllers: [DriverDetailController],
  providers: [DriverDetailService, JwtService, DriverDetailRepo, PrismaService],
  exports: [DriverDetailService],
})
export class DriverDetailModule {}
