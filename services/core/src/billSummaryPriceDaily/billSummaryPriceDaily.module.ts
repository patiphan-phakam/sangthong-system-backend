import { Module } from '@nestjs/common';
import { BillSummaryPriceDailyService } from './billSummaryPriceDaily.service';
import { BillSummaryPriceDailyController } from './billSummaryPriceDaily.controller';
import { PrismaService } from 'src/prisma/prisma.service';
import { BillSummaryPriceDailyRepo } from './billSummaryPriceDaily.repo';
import { JwtService } from '@nestjs/jwt';

@Module({
  controllers: [BillSummaryPriceDailyController],
  providers: [
    BillSummaryPriceDailyService,
    JwtService,
    BillSummaryPriceDailyRepo,
    PrismaService,
  ],
  exports: [BillSummaryPriceDailyService],
})
export class BillSummaryPriceDailyModule {}
