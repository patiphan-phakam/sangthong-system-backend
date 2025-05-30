import { Module } from '@nestjs/common';
import { BillPackImagesService } from './BillPackImage.service';
import { BillPackImagesController } from './BillPackImage.controller';
import { PrismaService } from 'src/prisma/prisma.service';
import { BillPackImagesRepo } from './BillPackImage.repo';
import { BillPackRepo } from 'src/billPack/BillPack.repo';
import { BillLogRepo } from 'src/billLog/BillLog.repo';
import { JwtService } from '@nestjs/jwt';
import { BillRepo } from 'src/bill/Bill.repo';
import { FrameDetailRepo } from 'src/frameDetail/frameDetail.repo';

@Module({
  controllers: [BillPackImagesController],
  providers: [
    BillPackImagesService,
    BillPackImagesRepo,
    BillPackRepo,
    FrameDetailRepo,
    PrismaService,
    JwtService,
    BillLogRepo,
    BillRepo,
  ],
  exports: [BillPackImagesService],
})
export class BillPackImagesModule {}
