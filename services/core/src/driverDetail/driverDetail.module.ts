import { Module } from '@nestjs/common';
import { DriverDetailService } from './driverDetail.service';
import { DriverDetailController } from './driverDetail.controller';
import { PrismaService } from 'src/prisma/prisma.service';
import { DriverDetailRepo } from './driverDetail.repo';
import { JwtService } from '@nestjs/jwt';
import { FrameDetailRepo } from 'src/frameDetail/frameDetail.repo';
import { BillCheckImagesRepo } from 'src/billCheckImages/BillCheckImage.repo';
import { BillPackImagesRepo } from 'src/billPackImages/BillPackImage.repo';
import { DriverLogRepo } from 'src/driverLog/driverLog.repo';

@Module({
  controllers: [DriverDetailController],
  providers: [
    DriverDetailService,
    JwtService,
    DriverDetailRepo,
    PrismaService,
    FrameDetailRepo,
    BillCheckImagesRepo,
    BillPackImagesRepo,
    DriverLogRepo,
  ],
  exports: [DriverDetailService],
})
export class DriverDetailModule {}
