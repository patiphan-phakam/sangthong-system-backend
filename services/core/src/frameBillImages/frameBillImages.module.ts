import { Module } from '@nestjs/common';
import { FrameBillImagesService } from './frameBillImages.service';
import { FrameBillImagesController } from './frameBillImages.controller';
import { PrismaService } from 'src/prisma/prisma.service';
import { FrameBillImagesRepo } from './frameBillImages.repo';

@Module({
  controllers: [FrameBillImagesController],
  providers: [FrameBillImagesService, FrameBillImagesRepo, PrismaService],
  exports: [FrameBillImagesService],
})
export class FrameBillImagesModule {}
