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
import { checkNumberHelper } from 'src/utils/convert-helper';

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
  findAll(
    @Query('query') query,
    @Query('take') take: number,
    @Query('skip') skip: number,
  ) {
    return this.productBarcodeService.findAll(
      query,
      checkNumberHelper(+skip, 0),
      checkNumberHelper(+take, 10),
    );
  }

  @Get('check-create')
  checkCreate(@Query('query') query) {
    return this.productBarcodeService.checkCreate(query);
  }

  @Get(':barcodeId')
  findByBarCodeId(@Param('barcodeId') barcodeId: string) {
    return this.productBarcodeService.findByBarCodeId(barcodeId);
  }

  @Patch(':barcodeId')
  update(
    @Param('barcodeId') barcodeId: string,
    @Body() updateRoleDto: Prisma.ProductBarcodeUpdateInput,
  ) {
    return this.productBarcodeService.update(barcodeId, updateRoleDto);
  }

  @Delete(':barcodeId')
  remove(@Param('barcodeId') barcodeId: string) {
    return this.productBarcodeService.remove(barcodeId);
  }
}
