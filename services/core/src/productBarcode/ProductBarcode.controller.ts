import {
  Controller,
  Get,
  Post,
  Body,
  Patch,
  Param,
  Delete,
  Query,
} from '@nestjs/common';
import { ProductBarcodeService } from './ProductBarcode.service';
import { Prisma } from '@prisma/client';

@Controller('product-barcode')
export class ProductBarcodeController {
  constructor(private readonly productBarcodeService: ProductBarcodeService) {}

  @Post('bill/:billId/:barcode')
  searchProductBarCodeBill(
    @Param('billId') billId: string,
    @Param('barcode') barcode: string,
  ) {
    return this.productBarcodeService.searchProductBarCodeBill(billId, barcode);
  }

  @Post('billCheck/:billId/:barcode')
  searchProductBarCodebillCheck(
    @Param('billId') billId: string,
    @Param('barcode') barcode: string,
  ) {
    return this.productBarcodeService.searchProductBarCodebillCheck(
      billId,
      barcode,
    );
  }

  @Post('/vender')
  async vender(@Query() query) {
    return await this.productBarcodeService.vender(query);
  }

  @Post()
  create(@Body() createRoleDto: Prisma.ProductBarcodeCreateInput) {
    return this.productBarcodeService.create(createRoleDto);
  }

  @Get()
  findAll() {
    return this.productBarcodeService.findAll();
  }

  @Get('/barCode/:id')
  findByBarCodeId(@Param('id') id: string) {
    return this.productBarcodeService.findByBarCodeId(+id);
  }

  @Patch(':id')
  update(
    @Param('id') id: string,
    @Body() updateRoleDto: Prisma.ProductBarcodeUpdateInput,
  ) {
    return this.productBarcodeService.update(+id, updateRoleDto);
  }

  @Delete(':id')
  remove(@Param('id') id: string) {
    return this.productBarcodeService.remove(+id);
  }
}
