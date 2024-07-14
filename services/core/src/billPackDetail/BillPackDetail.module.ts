import { Module } from '@nestjs/common';
import { BillPackDetailService } from './BillPackDetail.service';
import { BillPackDetailController } from './BillPackDetail.controller';
import { PrismaService } from 'src/prisma/prisma.service';
import { BillPackDetailRepo } from './BillPackDetail.repo';

@Module({
  controllers: [BillPackDetailController],
  providers: [BillPackDetailService, BillPackDetailRepo, PrismaService],
  exports: [BillPackDetailService],
})
export class BillPackDetailModule {}
