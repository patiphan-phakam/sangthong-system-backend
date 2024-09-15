import { Module } from '@nestjs/common';
import { FrameService } from './frame.service';
import { FrameController } from './frame.controller';
import { PrismaService } from 'src/prisma/prisma.service';
import { FrameRepo } from './frame.repo';

@Module({
  controllers: [FrameController],
  providers: [FrameService, FrameRepo, PrismaService],
  exports: [FrameService],
})
export class FrameModule {}
