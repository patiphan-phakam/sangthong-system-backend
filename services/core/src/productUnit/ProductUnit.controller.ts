import {
  Controller,
  Get,
  Post,
  Body,
  Patch,
  Param,
  Delete,
} from '@nestjs/common';
import { ProductUnitService } from './ProductUnit.service';
import { Prisma } from '@prisma/client';

@Controller('product-unit')
export class ProductUnitController {
  constructor(private readonly productUnitService: ProductUnitService) {}

  @Post()
  create(@Body() createRoleDto: Prisma.ProductUnitCreateInput) {
    return this.productUnitService.create(createRoleDto);
  }

  @Get()
  findAll() {
    return this.productUnitService.findAll();
  }

  @Get(':id')
  findByProductUnitId(@Param('id') id: string) {
    return this.productUnitService.findByProductUnitId(+id);
  }

  @Get('/car/:id')
  findByCarId(@Param('id') id: string) {
    return this.productUnitService.findByCarId(+id);
  }

  @Patch(':id')
  update(
    @Param('id') id: string,
    @Body() updateRoleDto: Prisma.ProductUnitUpdateInput,
  ) {
    return this.productUnitService.update(+id, updateRoleDto);
  }

  @Delete(':id')
  remove(@Param('id') id: string) {
    return this.productUnitService.remove(+id);
  }
}
