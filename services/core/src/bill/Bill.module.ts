import { MiddlewareConsumer, Module, RequestMethod } from '@nestjs/common';
import { BillService } from './Bill.service';
import { BillController } from './Bill.controller';
import { PrismaService } from 'src/prisma/prisma.service';
import { BillRepo } from './Bill.repo';
import { VenderMiddleWare } from 'src/hooks/vender-access.hook';

@Module({
  controllers: [BillController],
  providers: [BillService, BillRepo, PrismaService],
  exports: [BillService],
})
export class BillModule {
  configure(consumer: MiddlewareConsumer) {
    consumer
      .apply(VenderMiddleWare)
      .forRoutes({ path: '/bill/vender', method: RequestMethod.POST });
  }
}
