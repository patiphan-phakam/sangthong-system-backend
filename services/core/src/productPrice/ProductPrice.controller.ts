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
import { ProductPriceService } from './ProductPrice.service';
import { Prisma } from '@prisma/client';
import { checkNumberHelper } from 'src/utils/convert-helper';

@Controller('product-price')
export class ProductPriceController {
  constructor(private readonly productPriceService: ProductPriceService) {}

  @Post()
  create(@Body() createRoleDto: Prisma.ProductPriceCreateInput) {
    return this.productPriceService.create(createRoleDto);
  }

  @Get()
  findAll(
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

  @Get(':proId')
  findByProductPriceId(@Param('proId') proId: string) {
    return this.productPriceService.findByProductPriceId(proId);
  }

  @Patch(':proId')
  update(
    @Param('proId') proId: string,
    @Body() updateRoleDto: Prisma.ProductPriceUpdateInput,
  ) {
    return this.productPriceService.update(proId, updateRoleDto);
  }

  @Delete(':proId')
  remove(@Param('proId') proId: string) {
    return this.productPriceService.remove(proId);
  }
}
