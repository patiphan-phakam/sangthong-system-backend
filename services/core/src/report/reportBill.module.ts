import { Module } from '@nestjs/common';
import { ReportBillService } from './reportBill.service';
import { ReportBillController } from './repotBill.controller';
import { PrismaService } from 'src/prisma/prisma.service';
import { BillRepo } from 'src/bill/Bill.repo';
import { UserRepo } from 'src/user/User.repo';
import { BillLogRepo } from 'src/billLog/BillLog.repo';

@Module({
  controllers: [ReportBillController],
  providers: [
    ReportBillService,
    PrismaService,
    BillRepo,
    UserRepo,
    BillLogRepo,
  ],
  exports: [ReportBillService],
})
export class reportBillModule {}
