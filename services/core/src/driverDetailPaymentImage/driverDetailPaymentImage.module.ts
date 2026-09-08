import { Module } from '@nestjs/common';
import { DriverDetailPaymentImageService } from './driverDetailPaymentImage.service';
import { DriverDetailPaymentImageController } from './driverDetailPaymentImage.controller';
import { PrismaService } from 'src/prisma/prisma.service';
import { DriverDetailPaymentImageRepo } from './driverDetailPaymentImage.repo';
import { JwtService } from '@nestjs/jwt';

@Module({
  controllers: [DriverDetailPaymentImageController],
  providers: [
    DriverDetailPaymentImageService,
    JwtService,
    DriverDetailPaymentImageRepo,
    PrismaService,
  ],
  exports: [DriverDetailPaymentImageService],
})
export class DriverDetailPaymentImageModule {}
