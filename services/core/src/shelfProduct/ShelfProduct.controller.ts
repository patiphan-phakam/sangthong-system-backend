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
import { ShelfProductService } from './ShelfProduct.service';
import { Prisma } from '@prisma/client';
import { checkNumberHelper } from 'src/utils/convert-helper';

@Controller('shelf-product')
export class ShelfProductController {
  constructor(private readonly shelfProductService: ShelfProductService) {}

  @Post()
  create(@Body() createRoleDto: Prisma.ShelfProductCreateInput) {
    return this.shelfProductService.create(createRoleDto);
  }

  @Get()
  findAll(
    @Query('query') query,
    @Query('take') take: number,
    @Query('skip') skip: number,
  ) {
    return this.shelfProductService.findAll(
      query,
      checkNumberHelper(+skip, 0),
      checkNumberHelper(+take, 10),
    );
  }

   @Get('check-create')
  checkCreate(@Query('query') query) {
    return this.shelfProductService.checkCreate(query);
  }

  @Get(':id')
  findByShelfProductId(@Param('id') id: string) {
    return this.shelfProductService.findByShelfProductId(+id);
  }

  @Patch(':id')
  update(
    @Param('id') id: string,
    @Body() updateRoleDto: Prisma.ShelfProductUpdateInput,
  ) {
    return this.shelfProductService.update(+id, updateRoleDto);
  }

  @Delete(':id')
  remove(@Param('id') id: string) {
    return this.shelfProductService.remove(+id);
  }
}
