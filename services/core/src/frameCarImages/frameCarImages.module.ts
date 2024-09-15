import { Module } from '@nestjs/common';
import { FrameCarImagesService } from './frameCarImages.service';
import { FrameCarImagesController } from './frameCarImages.controller';
import { PrismaService } from 'src/prisma/prisma.service';
import { FrameCarImagesRepo } from './frameCarImages.repo';

@Module({
  controllers: [FrameCarImagesController],
  providers: [FrameCarImagesService, FrameCarImagesRepo, PrismaService],
  exports: [FrameCarImagesService],
})
export class FrameCarImagesModule {}
