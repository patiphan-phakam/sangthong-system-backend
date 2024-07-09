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
import { ShelfService } from './Shelf.service';
import { Prisma } from '@prisma/client';
import { checkNumberHelper } from 'src/utils/convert-helper';

@Controller('shelf')
export class ShelfController {
  constructor(private readonly shelfService: ShelfService) {}

  @Post()
  create(@Body() createRoleDto: Prisma.ShelfCreateInput) {
    return this.shelfService.create(createRoleDto);
  }

  @Get()
  findAll(
    @Query('query') query,
    @Query('take') take: number,
    @Query('skip') skip: number,
  ) {
    return this.shelfService.findAll(
      query,
      checkNumberHelper(+skip, 0),
      checkNumberHelper(+take, 10),
    );
  }

  @Get(':shelfId')
  findByShelfId(@Param('shelfId') shelfId: string) {
    return this.shelfService.findByShelfId(shelfId);
  }

  @Patch(':shelfId')
  update(
    @Param('shelfId') shelfId: string,
    @Body() updateRoleDto: Prisma.ShelfUpdateInput,
  ) {
    return this.shelfService.update(shelfId, updateRoleDto);
  }

  @Delete(':shelfId')
  remove(@Param('shelfId') shelfId: string) {
    return this.shelfService.remove(shelfId);
  }
}
