import {
  Controller,
  Get,
  Post,
  Body,
  Patch,
  Param,
  Delete,
} from '@nestjs/common';
import { ProductService } from './product.service';
import { Prisma } from '@prisma/client';

@Controller('car-image')
export class ProductController {
  constructor(private readonly carImageService: ProductService) {}

  @Post()
  create(@Body() createRoleDto: Prisma.ProductCreateInput) {
    return this.carImageService.create(createRoleDto);
  }

  @Get()
  findAll() {
    return this.carImageService.findAll();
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
