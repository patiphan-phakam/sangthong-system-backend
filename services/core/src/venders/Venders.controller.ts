import {
  Controller,
  Get,
  Post,
  Body,
  UseGuards,
  Patch,
  Delete,
  Query,
  Param,
  NotFoundException,
} from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { AuthGuard } from 'src/auth/auth.guard';
import { CustomerService } from 'src/customer/customer.service';
import { ProductService } from 'src/product/product.service';
import { ProductBarcodeService } from 'src/productBarcode/ProductBarcode.service';
import { ProductPriceService } from 'src/productPrice/ProductPrice.service';
import { ProductTypeService } from 'src/productType/ProductType.service';
import { ProductUnitService } from 'src/productUnit/ProductUnit.service';
import { ShelfService } from 'src/shelf/Shelf.service';
import { ShelfProductService } from 'src/shelfProduct/ShelfProduct.service';
import { checkNumberHelper } from 'src/utils/convert-helper';

@Controller('venders')
export class VendersController {
  constructor(
    private readonly customerService: CustomerService,
    private readonly productService: ProductService,
    private readonly productBarcodeService: ProductBarcodeService,
    private readonly productPriceService: ProductPriceService,
    private readonly productUnitService: ProductUnitService,
    private readonly shelfService: ShelfService,
    private readonly shelfProductService: ShelfProductService,
  ) {}

  //Customer
  @Post('/customer')
  async create(@Body() createDto: Prisma.CustomerCreateInput) {
    return this.customerService.create(createDto);
  }

  @Get('/customer/:customerId')
  async findByCustomerId(@Param() params) {
    const customerId = params.customerId;
    const data = await this.customerService.findDetailByCustomerId(customerId);
    if (!data) throw new NotFoundException('Not found customer');
    return data;
  }

  @Get('/customer')
  async findAll(
    @Query('query') query,
    @Query('take') take: number,
    @Query('skip') skip: number,
  ) {
    return await this.customerService.findAll(
      query,
      checkNumberHelper(+skip, 0),
      checkNumberHelper(+take, 10),
      { field: 'id', order: 'asc' },
    );
  }

  @Patch('/customer/:customerId')
  async update(
    @Param('customerId') customerId: string,
    @Body() form: Prisma.CustomerUpdateInput,
  ) {
    return await this.customerService.update(customerId, form);
  }
  @Delete('/customer/:customerId')
  async delete(@Param() params) {
    const customerId = params.customerId;
    return await this.customerService.delete(customerId);
  }

  //Product
  @Post('/product')
  createProduct(@Body() createRoleDto: Prisma.ProductCreateInput) {
    return this.productService.create(createRoleDto);
  }

  @Get('/product')
  findAllProduct(
    @Query('query') query,
    @Query('take') take: number,
    @Query('skip') skip: number,
  ) {
    return this.productService.findAll(
      query,
      checkNumberHelper(+skip, 0),
      checkNumberHelper(+take, 10),
    );
  }

  @Get('/product/:proId')
  findByProductId(@Param('proId') proId: string) {
    return this.productService.findByProductId(proId);
  }

  @Patch('/product/:proId')
  updateProduct(
    @Param('proId') proId: string,
    @Body() updateRoleDto: Prisma.ProductUpdateInput,
  ) {
    return this.productService.update(proId, updateRoleDto);
  }

  @Delete('/product/:proId')
  remove(@Param('proId') proId: string) {
    return this.productService.remove(proId);
  }

  //Product Barcode
  @Post('/product-barcode')
  createProductBarCode(
    @Body() createRoleDto: Prisma.ProductBarcodeCreateInput,
  ) {
    return this.productBarcodeService.create(createRoleDto);
  }

  @Get('/product-barcode')
  findAllProductBarCode() {
    return this.productBarcodeService.findAll();
  }

  @Get('/product-barcode/:barcodeId')
  findByBarCodeId(@Param('barcodeId') barcodeId: string) {
    return this.productBarcodeService.findByBarCodeId(barcodeId);
  }

  @Patch('/product-barcode/:barcodeId')
  updateProductBarCode(
    @Param('barcodeId') barcodeId: string,
    @Body() updateRoleDto: Prisma.ProductBarcodeUpdateInput,
  ) {
    return this.productBarcodeService.update(barcodeId, updateRoleDto);
  }

  @Delete('/product-barcode/:barcodeId')
  removeProductBarCode(@Param('barcodeId') barcodeId: string) {
    return this.productBarcodeService.remove(barcodeId);
  }

  //Product Price
  @Post('/product-price')
  createProductPrice(@Body() createRoleDto: Prisma.ProductPriceCreateInput) {
    return this.productPriceService.create(createRoleDto);
  }
  @Get('/product-price/product')
  findByProductPricePro(
    @Query('proId') proId: string,
    @Query('orderPrice') orderPrice: number,
  ) {
    if (proId && orderPrice) {
      return this.productPriceService.findByProductPriceByProductSelect(
        proId,
        +orderPrice,
      );
    }
    return this.productPriceService.findByProId(proId);
  }

  @Get('/product-price')
  findAllProductPrice(
    @Query('query') query,
    @Query('take') take: number,
    @Query('skip') skip: number,
  ) {
    return this.productPriceService.findAll(
      query,
      checkNumberHelper(+skip, 0),
      checkNumberHelper(+take, 10),
    );
  }

  @Get('/product-price/:productPriceId')
  findByProductPriceId(@Param('productPriceId') productPriceId: string) {
    return this.productPriceService.findByProductPriceId(productPriceId);
  }

  @Patch('/product-price/product')
  updateProductPrice(
    @Query('proId') proId: string,
    @Query('orderPrice') orderPrice: string,
    @Body() updateRoleDto: Prisma.ProductBarcodeUpdateInput,
  ) {
    return this.productPriceService.updateByProIdAndOrderPrice(
      proId,
      +orderPrice,
      updateRoleDto,
    );
  }

  @Delete('/product-price/product')
  removeProductPrice(
    @Query('proId') proId: string,
    @Query('orderPrice') orderPrice: string,
  ) {
    return this.productPriceService.removeByProIdAndOrderPrice(
      proId,
      +orderPrice,
    );
  }

  //Product Unit
  @Post('/product-unit')
  createUnit(@Body() createRoleDto: Prisma.ProductUnitCreateInput) {
    return this.productUnitService.create(createRoleDto);
  }

  @Get('/product-unit')
  findAllUnit(
    @Query('query') query,
    @Query('take') take: number,
    @Query('skip') skip: number,
  ) {
    return this.productUnitService.findAll(
      query,
      checkNumberHelper(+skip, 0),
      checkNumberHelper(+take, 10),
    );
  }
  @Get('/product-unit/product')
  findByProductUnit(
    @Query('proId') proId: string,
    @Query('unitName') unitName: string,
  ) {
    if (proId && unitName) {
      return this.productUnitService.findByProductAndUnitName(proId, unitName);
    }
    return this.productUnitService.findByProductId(proId);
  }

  @Get('/product-unit/:unitId')
  findByProductUnitId(@Param('unitId') unitId: string) {
    return this.productUnitService.findByProductUnitId(unitId);
  }

  @Patch('/product-unit/product')
  updateUnit(
    @Query('proId') proId: string,
    @Query('unitName') unitName: string,
    @Body() updateRoleDto: Prisma.ProductUnitUpdateInput,
  ) {
    return this.productUnitService.updateByProductAndUnitName(
      proId,
      unitName,
      updateRoleDto,
    );
  }

  @Delete('/product-unit/product')
  removeUnit(
    @Query('proId') proId: string,
    @Query('unitName') unitName: string,
  ) {
    return this.productUnitService.removeByProductAndUnitName(proId, unitName);
  }

  //Shelf
  @Post('/shelf')
  createShelf(@Body() createRoleDto: Prisma.ShelfCreateInput) {
    return this.shelfService.create(createRoleDto);
  }

  @Get('/shelf')
  findAllShelf(
    @Query('query') query,
    @Query('take') take: number,
    @Query('skip') skip: number,
  ) {
    return this.shelfService.findAll(
      query,
      checkNumberHelper(+skip, 0),
      checkNumberHelper(+take, 10),
    );
  }

  @Get('/shelf/:shelfId')
  findByShelfId(@Param('shelfId') shelfId: string) {
    return this.shelfService.findByShelfId(shelfId);
  }

  @Patch('/shelf/:shelfId')
  updateShelf(
    @Param('shelfId') shelfId: string,
    @Body() updateRoleDto: Prisma.ShelfUpdateInput,
  ) {
    return this.shelfService.update(shelfId, updateRoleDto);
  }

  @Delete('/shelf/:shelfId')
  removeShelf(@Param('shelfId') shelfId: string) {
    return this.shelfService.remove(shelfId);
  }

  //ShelfProduct
  @Post('/shelf-product')
  createShelfProduct(@Body() createRoleDto: Prisma.ShelfProductCreateInput) {
    return this.shelfProductService.create(createRoleDto);
  }

  @Get('/shelf-product')
  findAllShelfProduct(
    @Query('query') query,
    @Query('take') take: number,
    @Query('skip') skip: number,
  ) {
    return this.shelfProductService.findAll(
      query,
      checkNumberHelper(+skip, 0),
      checkNumberHelper(+take, 10),
    );
  }

  @Get('/shelf-product/product/:proId')
  findByShelfProductId(@Param('proId') proId: string) {
    return this.shelfProductService.findByShelfProductByProId(proId);
  }

  @Patch('/shelf-product/product/:proId')
  updateShelfProduct(
    @Param('proId') proId: string,
    @Body() updateRoleDto: Prisma.ShelfProductUpdateInput,
  ) {
    return this.shelfProductService.updateByProId(proId, updateRoleDto);
  }

  @Delete('/shelf-product/product/:proId')
  removeShelfProduct(@Param('proId') proId: string) {
    return this.shelfProductService.removeByProId(proId);
  }
}
