import { Module } from '@nestjs/common';
import { DriverDetailReturnImageService } from './driverDetailReturnImage.service';
import { DriverDetailReturnImageController } from './driverDetailReturnImage.controller';
import { PrismaService } from 'src/prisma/prisma.service';
import { DriverDetailReturnImageRepo } from './driverDetailReturnImage.repo';
import { JwtService } from '@nestjs/jwt';

@Module({
  controllers: [DriverDetailReturnImageController],
  providers: [
    DriverDetailReturnImageService,
    JwtService,
    DriverDetailReturnImageRepo,
    PrismaService,
  ],
  exports: [DriverDetailReturnImageService],
})
export class DriverDetailReturnImageModule {}
