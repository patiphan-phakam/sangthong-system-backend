import { Module } from '@nestjs/common';
import { BillCheckImagesService } from './BillCheckImage.service';
import { BillCheckImagesController } from './BillCheckImage.controller';
import { PrismaService } from 'src/prisma/prisma.service';
import { BillCheckImagesRepo } from './BillCheckImage.repo';

@Module({
  controllers: [BillCheckImagesController],
  providers: [BillCheckImagesService, BillCheckImagesRepo, PrismaService],
  exports: [BillCheckImagesService],
})
export class BillCheckImagesModule {}
