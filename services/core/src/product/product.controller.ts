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
import { ProductService } from './product.service';
import { Prisma } from '@prisma/client';

@Controller('product')
export class ProductController {
  constructor(private readonly carImageService: ProductService) {}

  @Post()
  create(@Body() createRoleDto: Prisma.ProductCreateInput) {
    return this.carImageService.create(createRoleDto);
  }

  @Get()
  findAll(
    @Query('query') query,
    @Query('take') take: number,
    @Query('skip') skip: number,
  ) {
    return this.carImageService.findAll(query, +skip ?? 0, +take ?? 10);
  }

  @Get(':id')
  findByProductId(@Param('id') id: string) {
    return this.carImageService.findByProductId(+id);
  }

  @Get('/car/:id')
  findByCarId(@Param('id') id: string) {
    return this.carImageService.findByCarId(+id);
  }

  @Patch(':id')
  update(
    @Param('id') id: string,
    @Body() updateRoleDto: Prisma.ProductUpdateInput,
  ) {
    return this.carImageService.update(+id, updateRoleDto);
  }

  @Delete(':id')
  remove(@Param('id') id: string) {
    return this.carImageService.remove(+id);
  }
}
