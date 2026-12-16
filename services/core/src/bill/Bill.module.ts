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
import { BillCheckImagesRepo } from 'src/billCheckImages/BillCheckImage.repo';
import { BillPackImagesRepo } from 'src/billPackImages/BillPackImage.repo';
import { FrameRepo } from 'src/frame/frame.repo';
import { FrameBillImagesRepo } from 'src/frameBillImages/frameBillImages.repo';
import { ProductUnitRepo } from 'src/productUnit/ProductUnit.repo';
import { BillUnitDetailRepo } from 'src/billUnitDetail/BillUnitDetail.repo';
import { StockSyncService } from 'src/stockSync/stock-sync.service';

@Module({
  controllers: [BillController],
  providers: [
    BillService,
    PrismaService,
    StockSyncService,
    CustomerRepo,
    BillRepo,
    BillDetailRepo,
    BillWithdrawRepo,
    BillWithdrawDetailRepo,
    BillCheckRepo,
    BillCheckDetailRepo,
    BillCheckImagesRepo,
    BillPackRepo,
    BillPackDetailRepo,
    BillPackImagesRepo,
    BillLogRepo,
    TransportationLineCustomerRepo,
    FrameRepo,
    FrameBillImagesRepo,
    ProductUnitRepo,
    BillUnitDetailRepo,
  ],
  exports: [BillService],
})
export class BillModule {
  configure(consumer: MiddlewareConsumer) {
    consumer
      .apply(VenderMiddleWare)
      .forRoutes({ path: '/bill/vender*', method: RequestMethod.POST });
  }
}
