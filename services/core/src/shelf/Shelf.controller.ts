import {
  Controller,
  Get,
  Post,
  Body,
  Patch,
  Param,
  Delete,
} from '@nestjs/common';
import { ShelfService } from './Shelf.service';
import { Prisma } from '@prisma/client';

@Controller('shelf')
export class ShelfController {
  constructor(private readonly shelfService: ShelfService) {}

  @Post()
  create(@Body() createRoleDto: Prisma.ShelfCreateInput) {
    return this.shelfService.create(createRoleDto);
  }

  @Get()
  findAll() {
    return this.shelfService.findAll();
  }

  @Get(':id')
  findByShelfId(@Param('id') id: string) {
    return this.shelfService.findByShelfId(+id);
  }

  @Get('/car/:id')
  findByCarId(@Param('id') id: string) {
    return this.shelfService.findByCarId(+id);
  }

  @Patch(':id')
  update(
    @Param('id') id: string,
    @Body() updateRoleDto: Prisma.ShelfUpdateInput,
  ) {
    return this.shelfService.update(+id, updateRoleDto);
  }

  @Delete(':id')
  remove(@Param('id') id: string) {
    return this.shelfService.remove(+id);
  }
}
