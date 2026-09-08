import { Module } from '@nestjs/common';
import { DriverDetailBillImageService } from './driverDetailBillImage.service';
import { DriverDetailBillImageController } from './driverDetailBillImage.controller';
import { PrismaService } from 'src/prisma/prisma.service';
import { DriverDetailBillImageRepo } from './driverDetailBillImage.repo';
import { JwtService } from '@nestjs/jwt';

@Module({
  controllers: [DriverDetailBillImageController],
  providers: [
    DriverDetailBillImageService,
    JwtService,
    DriverDetailBillImageRepo,
    PrismaService,
  ],
  exports: [DriverDetailBillImageService],
})
export class DriverDetailBillImageModule {}
