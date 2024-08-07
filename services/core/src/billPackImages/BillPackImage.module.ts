import { Module } from '@nestjs/common';
import { BillPackImagesService } from './BillPackImage.service';
import { BillPackImagesController } from './BillPackImage.controller';
import { PrismaService } from 'src/prisma/prisma.service';
import { BillPackImagesRepo } from './BillPackImage.repo';

@Module({
  controllers: [BillPackImagesController],
  providers: [BillPackImagesService, BillPackImagesRepo, PrismaService],
  exports: [BillPackImagesService],
})
export class BillPackImagesModule {}
