import { Module } from '@nestjs/common';
import { BillCheckImagesService } from './BillCheckImage.service';
import { BillCheckImagesController } from './BillCheckImage.controller';
import { PrismaService } from 'src/prisma/prisma.service';
import { BillCheckImagesRepo } from './BillCheckImage.repo';
import { BillCheckRepo } from 'src/billCheck/BillCheck.repo';
import { BillLogRepo } from 'src/billLog/BillLog.repo';
import { BillRepo } from 'src/bill/Bill.repo';
import { JwtService } from '@nestjs/jwt';
import { FrameDetailRepo } from 'src/frameDetail/frameDetail.repo';

@Module({
  controllers: [BillCheckImagesController],
  providers: [
    BillCheckImagesService,
    BillCheckImagesRepo,
    BillCheckRepo,
    BillLogRepo,
    BillRepo,
    FrameDetailRepo,
    PrismaService,
    JwtService,
  ],
  exports: [BillCheckImagesService],
})
export class BillCheckImagesModule {}
