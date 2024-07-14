import { Module } from '@nestjs/common';
import { BillCheckDetailService } from './BillCheck.service';
import { BillCheckDetailController } from './BillCheck.controller';
import { PrismaService } from 'src/prisma/prisma.service';
import { BillCheckDetailRepo } from './BillCheck.repo';

@Module({
  controllers: [BillCheckDetailController],
  providers: [BillCheckDetailService, BillCheckDetailRepo, PrismaService],
  exports: [BillCheckDetailService],
})
export class BillCheckDetailModule {}
