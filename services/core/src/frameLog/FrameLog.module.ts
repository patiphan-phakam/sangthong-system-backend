import { Module } from '@nestjs/common';
import { FrameLogService } from './FrameLog.service';
import { FrameLogController } from './FrameLog.controller';
import { PrismaService } from 'src/prisma/prisma.service';
import { FrameLogRepo } from './FrameLog.repo';
import { JwtService } from '@nestjs/jwt';

@Module({
  controllers: [FrameLogController],
  providers: [FrameLogService, JwtService, FrameLogRepo, PrismaService],
  exports: [FrameLogService],
})
export class FrameLogModule {}
