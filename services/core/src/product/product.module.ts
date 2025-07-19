import { MiddlewareConsumer, Module, RequestMethod } from '@nestjs/common';
import { ProductService } from './product.service';
import { ProductController } from './product.controller';
import { PrismaService } from 'src/prisma/prisma.service';
import { ProductRepo } from './product.repo';
import { VenderMiddleWare } from 'src/hooks/vender-access.hook';
import { ProductUnitRepo } from 'src/productUnit/ProductUnit.repo';
import { ProductPriceRepo } from 'src/productPrice/ProductPrice.repo';

@Module({
  controllers: [ProductController],
  providers: [
    ProductService,
    ProductRepo,
    PrismaService,
    ProductUnitRepo,
    ProductPriceRepo,
  ],
  exports: [ProductService],
})
export class ProductModule {
  configure(consumer: MiddlewareConsumer) {
    consumer
      .apply(VenderMiddleWare)
      .forRoutes({ path: '/product/vender*', method: RequestMethod.POST });
  }
}
