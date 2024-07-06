import {
  Controller,
  Get,
  Post,
  Body,
  Patch,
  Param,
  Delete,
} from '@nestjs/common';
import { ShelfProductService } from './ShelfProduct.service';
import { Prisma } from '@prisma/client';

@Controller('shelf-product')
export class ShelfProductController {
  constructor(private readonly productUnitService: ShelfProductService) {}

  @Post()
  create(@Body() createRoleDto: Prisma.ShelfProductCreateInput) {
    return this.productUnitService.create(createRoleDto);
  }

  @Get()
  findAll() {
    return this.productUnitService.findAll();
  }

  @Get(':id')
  findByShelfProductId(@Param('id') id: string) {
    return this.productUnitService.findByShelfProductId(+id);
  }

  @Get('/car/:id')
  findByCarId(@Param('id') id: string) {
    return this.productUnitService.findByCarId(+id);
  }

  @Patch(':id')
  update(
    @Param('id') id: string,
    @Body() updateRoleDto: Prisma.ShelfProductUpdateInput,
  ) {
    return this.productUnitService.update(+id, updateRoleDto);
  }

  @Delete(':id')
  remove(@Param('id') id: string) {
    return this.productUnitService.remove(+id);
  }
}
