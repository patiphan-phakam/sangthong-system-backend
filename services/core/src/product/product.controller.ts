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
import { checkNumberHelper } from 'src/utils/convert-helper';

@Controller('product')
export class ProductController {
  constructor(private readonly carImageService: ProductService) {}

  @Post()
  create(@Body() createRoleDto: Prisma.ProductCreateInput) {
    return this.carImageService.create(createRoleDto);
  }

  @Post('vender')
  async vender(@Query() data) {
    return await this.carImageService.vender(data);
  }

  @Get()
  findAll(
    @Query('query') query,
    @Query('take') take: number,
    @Query('skip') skip: number,
  ) {
    return this.carImageService.findAll(
      query,
      checkNumberHelper(+skip, 0),
      checkNumberHelper(+take, 10),
    );
  }

  @Get(':proId')
  findByProductId(@Param('proId') proId: string) {
    return this.carImageService.findByProductId(proId);
  }

  @Get('/car/:proId')
  findByCarId(@Param('proId') proId: string) {
    return this.carImageService.findByCarId(proId);
  }

  @Patch(':proId')
  update(
    @Param('proId') proId: string,
    @Body() updateRoleDto: Prisma.ProductUpdateInput,
  ) {
    return this.carImageService.update(proId, updateRoleDto);
  }

  @Delete(':proId')
  remove(@Param('proId') proId: string) {
    return this.carImageService.remove(proId);
  }
}
