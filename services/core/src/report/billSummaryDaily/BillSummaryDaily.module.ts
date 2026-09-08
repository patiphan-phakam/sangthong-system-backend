import { Module } from '@nestjs/common';
import { BillSummaryDailyService } from './BillSummaryDaily.service';
import { BillSummaryDailyController } from './BillSummaryDaily.controller';
import { PrismaService } from 'src/prisma/prisma.service';
import { BillSummaryDailyRepo } from './BillSummaryDaily.repo';
import { JwtService } from '@nestjs/jwt';
import { UserRepo } from 'src/user/user.repo';

@Module({
  controllers: [BillSummaryDailyController],
  providers: [
    BillSummaryDailyService,
    JwtService,
    BillSummaryDailyRepo,
    PrismaService,
    UserRepo,
  ],
  exports: [BillSummaryDailyService],
})
export class ReportBillSummaryDailyModule {}
