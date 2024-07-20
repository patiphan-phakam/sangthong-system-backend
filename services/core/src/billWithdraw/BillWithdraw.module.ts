import { Module } from '@nestjs/common';
import { BillWithdrawService } from './BillWithdraw.service';
import { BillWithdrawController } from './BillWithdraw.controller';
import { PrismaService } from 'src/prisma/prisma.service';
import { BillWithdrawRepo } from './BillWithdraw.repo';
import { JwtService } from '@nestjs/jwt';

@Module({
  controllers: [BillWithdrawController],
  providers: [BillWithdrawService, BillWithdrawRepo, PrismaService, JwtService],
  exports: [BillWithdrawService],
})
export class BillWithdrawModule {}
