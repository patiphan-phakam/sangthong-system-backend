import { Module } from '@nestjs/common';
import { DriverService } from './driver.service';
import { DriverController } from './driver.controller';
import { PrismaService } from 'src/prisma/prisma.service';
import { DriverRepo } from './driver.repo';
import { JwtService } from '@nestjs/jwt';

@Module({
  controllers: [DriverController],
  providers: [DriverService, JwtService, DriverRepo, PrismaService],
  exports: [DriverService],
})
export class DriverModule {}
