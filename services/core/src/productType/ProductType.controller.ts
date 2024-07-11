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
import { ProductTypeService } from './ProductType.service';
import { Prisma } from '@prisma/client';
import { checkNumberHelper } from 'src/utils/convert-helper';

@Controller('product-type')
export class ProductTypeController {
  constructor(private readonly productTypeService: ProductTypeService) {}

  @Post()
  create(@Body() createRoleDto: Prisma.ProductTypeCreateInput) {
    return this.productTypeService.create(createRoleDto);
  }

  @Get()
  findAll(
    @Query('params') params,
    @Query('take') take: number,
    @Query('skip') skip: number,
  ) {
    return this.productTypeService.findAll(
      params,
      checkNumberHelper(+skip, 0),
      checkNumberHelper(+take, 10),
    );
  }

  @Get(':proTypeNo')
  findByProductTypeId(@Param('proTypeNo') proTypeNo: string) {
    return this.productTypeService.findByProductTypeId(proTypeNo);
  }

  @Patch(':proTypeNo')
  update(
    @Param('proTypeNo') proTypeNo: string,
    @Body() updateRoleDto: Prisma.ProductTypeUpdateInput,
  ) {
    return this.productTypeService.update(proTypeNo, updateRoleDto);
  }

  @Delete(':proTypeNo')
  remove(@Param('proTypeNo') proTypeNo: string) {
    return this.productTypeService.remove(proTypeNo);
  }
}
