import { MiddlewareConsumer, Module, RequestMethod } from '@nestjs/common';
import { CustomerController } from './customer.controller';
import { CustomerService } from './customer.service';
import { CustomerRepo } from './customer.repo';
import { PrismaService } from 'src/prisma/prisma.service';
import { VenderMiddleWare } from 'src/hooks/vender-access.hook';

@Module({
  controllers: [CustomerController],
  providers: [CustomerService, CustomerRepo, PrismaService],
  exports: [CustomerService],
})
export class CustomerModule {
  configure(consumer: MiddlewareConsumer) {
    consumer
      .apply(VenderMiddleWare)
      .forRoutes({ path: '/customer/vender*', method: RequestMethod.POST });
  }
}
