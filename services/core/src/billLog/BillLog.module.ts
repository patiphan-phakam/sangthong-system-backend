import { Module } from '@nestjs/common';
import { BillLogService } from './BillLog.service';
import { BillLogController } from './BillLog.controller';
import { PrismaService } from 'src/prisma/prisma.service';
import { BillLogRepo } from './BillLog.repo';

@Module({
  controllers: [BillLogController],
  providers: [BillLogService, BillLogRepo, PrismaService],
  exports: [BillLogService],
})
export class BillLogModule {}
