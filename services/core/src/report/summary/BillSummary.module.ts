import { Module } from '@nestjs/common';
import { BillSummaryService } from './BillSummary.service';
import { BillSummaryController } from './BillSummary.controller';
import { PrismaService } from 'src/prisma/prisma.service';
import { BillSummaryDailyRepo } from 'src/report/billSummaryDaily/BillSummaryDaily.repo';
import { JwtService } from '@nestjs/jwt';
import { UserRepo } from 'src/user/user.repo';

@Module({
  controllers: [BillSummaryController],
  providers: [
    BillSummaryService,
    JwtService,
    BillSummaryDailyRepo,
    PrismaService,
    UserRepo,
  ],
  exports: [BillSummaryService],
})
export class ReportBillSummaryModule {}
