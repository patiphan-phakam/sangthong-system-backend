import {
  Controller,
  Get,
  Post,
  Body,
  Patch,
  Param,
  Delete,
} from '@nestjs/common';
import { CarActivityService } from './carActivity.service';
import { Prisma } from '@prisma/client';

@Controller('car-activity')
export class CarActivityController {
  constructor(private readonly carImageService: CarActivityService) {}

  @Post()
  create(@Body() createRoleDto: Prisma.CarActivityCreateInput) {
    return this.carImageService.create(createRoleDto);
  }

  @Get()
  findAll() {
    return this.carImageService.findAll();
  }

  @Get(':id')
  findByAcId(@Param('id') id: string) {
    return this.carImageService.findByAcId(id);
  }

  @Patch(':id')
  update(
    @Param('id') id: string,
    @Body() updateRoleDto: Prisma.CarActivityUpdateInput,
  ) {
    return this.carImageService.update(id, updateRoleDto);
  }

  @Delete(':id')
  remove(@Param('id') id: string) {
    return this.carImageService.remove(id);
  }
}
