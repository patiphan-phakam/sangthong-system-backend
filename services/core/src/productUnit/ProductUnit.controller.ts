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
import { ProductUnitService } from './ProductUnit.service';
import { Prisma } from '@prisma/client';
import { checkNumberHelper } from 'src/utils/convert-helper';

@Controller('product-unit')
export class ProductUnitController {
  constructor(private readonly productUnitService: ProductUnitService) {}

  @Post()
  create(@Body() createRoleDto: Prisma.ProductUnitCreateInput) {
    return this.productUnitService.create(createRoleDto);
  }

  @Get()
  findAll(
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

  @Get(':proId')
  findByProductUnitId(@Param('proId') proId: string) {
    return this.productUnitService.findByProductUnitId(proId);
  }

  @Get('products/:proId')
  findByProductUnits(@Param('proId') proId: string) {
    return this.productUnitService.findByProductUnits(proId);
  }

  @Patch(':proId')
  update(
    @Param('proId') proId: string,
    @Body() updateRoleDto: Prisma.ProductUnitUpdateInput,
  ) {
    return this.productUnitService.update(proId, updateRoleDto);
  }

  @Delete(':proId')
  remove(@Param('proId') proId: string) {
    return this.productUnitService.remove(proId);
  }
}
