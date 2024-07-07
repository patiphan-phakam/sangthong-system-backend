import {
  Controller,
  Get,
  Post,
  Body,
  Patch,
  Param,
  Delete,
} from '@nestjs/common';
import { ProductTypeService } from './ProductType.service';
import { Prisma } from '@prisma/client';

@Controller('product-type')
export class ProductTypeController {
  constructor(private readonly productTypeService: ProductTypeService) {}

  @Post()
  create(@Body() createRoleDto: Prisma.ProductTypeCreateInput) {
    return this.productTypeService.create(createRoleDto);
  }

  @Get()
  findAll() {
    return this.productTypeService.findAll();
  }

  @Get(':id')
  findByProductTypeId(@Param('id') id: string) {
    return this.productTypeService.findByProductTypeId(+id);
  }

  @Get('/car/:id')
  findByCarId(@Param('id') id: string) {
    return this.productTypeService.findByCarId(+id);
  }

  @Patch(':id')
  update(
    @Param('id') id: string,
    @Body() updateRoleDto: Prisma.ProductTypeUpdateInput,
  ) {
    return this.productTypeService.update(+id, updateRoleDto);
  }

  @Delete(':id')
  remove(@Param('id') id: string) {
    return this.productTypeService.remove(+id);
  }
}
