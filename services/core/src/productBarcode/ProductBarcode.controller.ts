import {
  Controller,
  Get,
  Post,
  Body,
  Patch,
  Param,
  Delete,
} from '@nestjs/common';
import { ProductBarcodeService } from './ProductBarcode.service';
import { Prisma } from '@prisma/client';

@Controller('product-barcode')
export class ProductBarcodeController {
  constructor(private readonly productBarcodeService: ProductBarcodeService) {}

  @Post()
  create(@Body() createRoleDto: Prisma.ProductBarcodeCreateInput) {
    return this.productBarcodeService.create(createRoleDto);
  }

  @Get()
  findAll() {
    return this.productBarcodeService.findAll();
  }

  @Get(':id')
  findByProductBarcodeId(@Param('id') id: string) {
    return this.productBarcodeService.findByProductBarcodeId(+id);
  }

  @Get('/car/:id')
  findByCarId(@Param('id') id: string) {
    return this.productBarcodeService.findByCarId(+id);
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
