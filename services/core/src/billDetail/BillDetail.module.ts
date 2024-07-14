import { Module } from '@nestjs/common';
import { BillDetailService } from './BillDetail.service';
import { BillDetailController } from './BillDetail.controller';
import { PrismaService } from 'src/prisma/prisma.service';
import { BillDetailRepo } from './BillDetail.repo';

@Module({
  controllers: [BillDetailController],
  providers: [BillDetailService, BillDetailRepo, PrismaService],
  exports: [BillDetailService],
})
export class BillDetailModule {}
