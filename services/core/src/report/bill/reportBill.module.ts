import { Module } from '@nestjs/common';
import { ReportBillService } from './reportBill.service';
import { ReportBillController } from './reportBill.controller';
import { PrismaService } from 'src/prisma/prisma.service';
import { BillRepo } from 'src/bill/Bill.repo';
import { UserRepo } from 'src/user/user.repo';
import { BillLogRepo } from 'src/billLog/BillLog.repo';
import { BillPackRepo } from 'src/billPack/BillPack.repo';
import { BillCheckRepo } from 'src/billCheck/BillCheck.repo';
import { BillPackImagesRepo } from 'src/billPackImages/BillPackImage.repo';
import { BillCheckImagesRepo } from 'src/billCheckImages/BillCheckImage.repo';

@Module({
  controllers: [ReportBillController],
  providers: [
    ReportBillService,
    PrismaService,
    BillRepo,
    UserRepo,
    BillLogRepo,
    BillPackRepo,
    BillCheckRepo,
    BillPackImagesRepo,
    BillCheckImagesRepo,
  ],
  exports: [ReportBillService],
})
export class ReportBillModule {}
