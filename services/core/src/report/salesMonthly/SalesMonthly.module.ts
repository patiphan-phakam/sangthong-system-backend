import { Module } from '@nestjs/common';
import { JwtService } from '@nestjs/jwt';
import { PrismaService } from 'src/prisma/prisma.service';
import { SalesMonthlyController } from './SalesMonthly.controller';
import { SalesMonthlyService } from './SalesMonthly.service';

@Module({
  controllers: [SalesMonthlyController],
  providers: [SalesMonthlyService, JwtService, PrismaService],
})
export class ReportSalesMonthlyModule {}
