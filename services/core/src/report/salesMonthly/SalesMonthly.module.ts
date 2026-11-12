import { Module } from '@nestjs/common';
import { JwtService } from '@nestjs/jwt';
import { PrismaService } from 'src/prisma/prisma.service';
import { CustomerPurchasesController, SalesMonthlyController } from './SalesMonthly.controller';
import { CustomerPurchasesService, SalesMonthlyService } from './SalesMonthly.service';

@Module({
  controllers: [SalesMonthlyController, CustomerPurchasesController],
  providers: [SalesMonthlyService, CustomerPurchasesService, JwtService, PrismaService],
})
export class ReportSalesMonthlyModule {}
