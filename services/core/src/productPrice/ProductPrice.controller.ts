import {
  Controller,
  Get,
  Post,
  Body,
  Patch,
  Param,
  Delete,
  Query,
  Logger,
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
  @Get('product-select')
  findByProductPriceByProductSelect(
    @Query('proid') proId: string,
    @Query('orderprice') orderPrice: string,
  ) {
    return this.productPriceService.findByProductPriceByProductSelect(
      proId,
      +orderPrice,
    );
  }
  @Get(':productPriceId')
  findByProductPriceId(@Param('productPriceId') productPriceId: string) {
    return this.productPriceService.findByProductPriceId(productPriceId);
  }

  @Patch('/:productPriceId')
  update(
    @Param('productPriceId') productPriceId: string,
    @Body() updateRoleDto: Prisma.ProductPriceUpdateInput,
  ) {
    return this.productPriceService.update(productPriceId, updateRoleDto);
  }

  @Delete(':productPriceId')
  remove(@Param('productPriceId') productPriceId: string) {
    return this.productPriceService.remove(productPriceId);
  }
}
