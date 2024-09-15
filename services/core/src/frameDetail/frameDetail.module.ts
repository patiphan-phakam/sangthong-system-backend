import { Module } from '@nestjs/common';
import { FrameDetailService } from './frameDetail.service';
import { FrameDetailController } from './frameDetail.controller';
import { PrismaService } from 'src/prisma/prisma.service';
import { FrameDetailRepo } from './frameDetail.repo';

@Module({
  controllers: [FrameDetailController],
  providers: [FrameDetailService, FrameDetailRepo, PrismaService],
  exports: [FrameDetailService],
})
export class FrameDetailModule {}
