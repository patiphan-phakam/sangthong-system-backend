import {
  Controller,
  Get,
  Post,
  Body,
  Patch,
  Param,
  Delete,
} from '@nestjs/common';
import { CarImageService } from './carImage.service';
import { Prisma } from '@prisma/client';

@Controller('car-image')
export class CarImageController {
  constructor(private readonly carImageService: CarImageService) {}

  @Post()
  create(@Body() createRoleDto: Prisma.CarImageCreateInput) {
    return this.carImageService.create(createRoleDto);
  }

  @Get()
  findAll() {
    return this.carImageService.findAll();
  }

  @Get(':id')
  findByCarImageId(@Param('id') id: string) {
    return this.carImageService.findByCarImageId(id);
  }

  @Get('/car/:id')
  findByCarId(@Param('id') id: string) {
    return this.carImageService.findByCarId(id);
  }

  @Patch(':id')
  update(
    @Param('id') id: string,
    @Body() updateRoleDto: Prisma.CarImageUpdateInput,
  ) {
    return this.carImageService.update(id, updateRoleDto);
  }

  @Delete(':id')
  remove(@Param('id') id: string) {
    return this.carImageService.remove(id);
  }
}
