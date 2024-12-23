import { MiddlewareConsumer, Module, RequestMethod } from '@nestjs/common';
import { VendersController } from './Venders.controller';
import { PrismaService } from 'src/prisma/prisma.service';
import { JwtService } from '@nestjs/jwt';
import { VenderMiddleWare } from 'src/hooks/vender-access.hook';
import { CustomerModule } from 'src/customer/customer.module';
import { ProductModule } from 'src/product/product.module';
import { ProductBarcodeModule } from 'src/productBarcode/ProductBarcode.module';
import { ProductPriceModule } from 'src/productPrice/ProductPrice.module';
import { ProductUnitModule } from 'src/productUnit/ProductUnit.module';
import { ShelfModule } from 'src/shelf/Shelf.module';
import { ShelfProductModule } from 'src/shelfProduct/ShelfProduct.module';

@Module({
  controllers: [VendersController],
  imports: [
    CustomerModule,
    ProductModule,
    ProductBarcodeModule,
    ProductPriceModule,
    ProductUnitModule,
    ShelfModule,
    ShelfProductModule,
  ],
  providers: [PrismaService, JwtService],
})
export class VenderModule {
  configure(consumer: MiddlewareConsumer) {
    consumer
      .apply(VenderMiddleWare)
      .forRoutes({ path: '/vender*', method: RequestMethod.ALL });
  }
}
