import { Module } from '@nestjs/common';
import { JwtService } from '@nestjs/jwt';
import { PrismaService } from 'src/prisma/prisma.service';
import { CustomerPurchasesController, SalesMonthlyController } from './SalesMonthly.controller';
import { CustomerPurchasesService, SalesMonthlyService } from './SalesMonthly.service';
import { SalesLinesController, SalesLinesService } from './SalesLines';

@Module({
  controllers: [SalesMonthlyController, CustomerPurchasesController, SalesLinesController],
  providers: [SalesMonthlyService, CustomerPurchasesService, SalesLinesService, JwtService, PrismaService],
})
export class ReportSalesMonthlyModule {}
