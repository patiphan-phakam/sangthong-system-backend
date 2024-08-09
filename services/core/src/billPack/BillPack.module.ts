import { Module } from '@nestjs/common';
import { BillPackService } from './BillPack.service';
import { BillPackController } from './BillPack.controller';
import { PrismaService } from 'src/prisma/prisma.service';
import { BillPackRepo } from './BillPack.repo';
import { JwtService } from '@nestjs/jwt';

@Module({
  controllers: [BillPackController],
  providers: [BillPackService, BillPackRepo, PrismaService, JwtService],
  exports: [BillPackService],
})
export class BillPackModule {}
