import { MiddlewareConsumer, Module, RequestMethod } from '@nestjs/common';
import { BillService } from './Bill.service';
import { BillController } from './Bill.controller';
import { PrismaService } from 'src/prisma/prisma.service';
import { BillRepo } from './Bill.repo';
import { VenderMiddleWare } from 'src/hooks/vender-access.hook';
import { BillDetailRepo } from 'src/billDetail/BillDetail.repo';
import { CustomerRepo } from 'src/customer/customer.repo';
import { BillWithdrawRepo } from 'src/billWithdraw/BillWithdraw.repo';
import { BillCheckRepo } from 'src/billCheck/BillCheck.repo';
import { BillPackRepo } from 'src/billPack/BillPack.repo';
import { BillCheckDetailRepo } from 'src/billCheckDetail/BillCheckDetail.repo';
import { BillPackDetailRepo } from 'src/billPackDetail/BillPackDetail.repo';
import { BillWithdrawDetailRepo } from 'src/billWithdrawDetail/BillWithdrawDetail.repo';
import { BillLogRepo } from 'src/billLog/BillLog.repo';
import { TransportationLineCustomerRepo } from 'src/TransportationLineCustomer/TransportationLineCustomer.repo';
import { FrameRepo } from 'src/frame/frame.repo';

@Module({
  controllers: [BillController],
  providers: [
    BillService,
    BillRepo,
    PrismaService,
    CustomerRepo,
    BillDetailRepo,
    BillWithdrawRepo,
    BillCheckRepo,
    BillPackRepo,
    BillWithdrawDetailRepo,
    BillCheckDetailRepo,
    BillPackDetailRepo,
    BillLogRepo,
    TransportationLineCustomerRepo,
    FrameRepo,
  ],
  exports: [BillService],
})
export class BillModule {
  configure(consumer: MiddlewareConsumer) {
    consumer
      .apply(VenderMiddleWare)
      .forRoutes({ path: '/bill/vender', method: RequestMethod.POST });
  }
}
