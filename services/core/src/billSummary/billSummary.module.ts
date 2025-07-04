import { Module } from '@nestjs/common';
import { BillSummaryService } from './billSummary.service';
import { BillSummaryController } from './billSummary.controller';
import { PrismaService } from 'src/prisma/prisma.service';
import { BillSummaryRepo } from './billSummary.repo';
import { JwtService } from '@nestjs/jwt';

@Module({
  controllers: [BillSummaryController],
  providers: [BillSummaryService, JwtService, BillSummaryRepo, PrismaService],
  exports: [BillSummaryService],
})
export class BillSummaryModule {}
