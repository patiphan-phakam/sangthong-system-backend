import { Module } from '@nestjs/common';
import { BillCheckService } from './BillCheck.service';
import { BillCheckController } from './BillCheck.controller';
import { PrismaService } from 'src/prisma/prisma.service';
import { BillCheckRepo } from './BillCheck.repo';

@Module({
  controllers: [BillCheckController],
  providers: [BillCheckService, BillCheckRepo, PrismaService],
  exports: [BillCheckService],
})
export class BillCheckModule {}
