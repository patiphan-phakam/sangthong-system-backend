import {
  Controller,
  Get,
  Post,
  Body,
  Patch,
  Param,
  Delete,
} from '@nestjs/common';
import { ProductPriceService } from './ProductPrice.service';
import { Prisma } from '@prisma/client';

@Controller('product-price')
export class ProductPriceController {
  constructor(private readonly productPriceService: ProductPriceService) {}

  @Post()
  create(@Body() createRoleDto: Prisma.ProductPriceCreateInput) {
    return this.productPriceService.create(createRoleDto);
  }

  @Get()
  findAll() {
    return this.productPriceService.findAll();
  }

  @Get(':id')
  findByProductPriceId(@Param('id') id: string) {
    return this.productPriceService.findByProductPriceId(+id);
  }

  @Get('/car/:id')
  findByCarId(@Param('id') id: string) {
    return this.productPriceService.findByCarId(+id);
  }

  @Patch(':id')
  update(
    @Param('id') id: string,
    @Body() updateRoleDto: Prisma.ProductPriceUpdateInput,
  ) {
    return this.productPriceService.update(+id, updateRoleDto);
  }

  @Delete(':id')
  remove(@Param('id') id: string) {
    return this.productPriceService.remove(+id);
  }
}
