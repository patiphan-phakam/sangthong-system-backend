import { Module } from '@nestjs/common';
import { BillLogService } from './BillLog.service';
import { BillLogController } from './BillLog.controller';
import { PrismaService } from 'src/prisma/prisma.service';
import { BillLogRepo } from './BillLog.repo';
import { JwtService } from '@nestjs/jwt';

@Module({
  controllers: [BillLogController],
  providers: [BillLogService, JwtService, BillLogRepo, PrismaService],
  exports: [BillLogService],
})
export class BillLogModule {}
