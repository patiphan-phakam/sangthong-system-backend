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
import { CarService } from './car.service';
import { CreateCarDto } from './dto/create-car.dto';
import { UpdateCarDto } from './dto/update-car.dto';
import { Prisma } from '@prisma/client';
import { query } from 'express';

@Controller('car')
export class CarController {
  constructor(private readonly carService: CarService) {}

  @Post()
  create(@Body() createCarDto: Prisma.CarCreateInput) {
    return this.carService.create(createCarDto);
  }

  @Get()
  findAll(
    @Query('take') take: Prisma.CarFindManyArgs,
    @Query('skip') skip: Prisma.CarFindManyArgs,
  ) {
    return this.carService.findAll(+take, +skip);
  }

  @Get(':id')
  findOne(@Param('id') id: string) {
    return this.carService.findOne(+id);
  }

  @Patch(':id')
  update(@Param('id') carId: string, @Body() updateCarDto: UpdateCarDto) {
    return this.carService.update(carId, updateCarDto);
  }

  @Delete(':id')
  remove(@Param('id') id: string) {
    return this.carService.remove(id);
  }
}
