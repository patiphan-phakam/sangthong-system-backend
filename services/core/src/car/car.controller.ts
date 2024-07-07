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
import { Prisma } from '@prisma/client';

@Controller('car')
export class CarController {
  constructor(private readonly carService: CarService) {}

  @Post()
  create(@Body() createCarDto: Prisma.CarCreateInput) {
    return this.carService.create(createCarDto);
  }

  @Get()
  findAll(
    @Query('query') query,
    @Query('take') take: number,
    @Query('skip') skip: number,
  ) {
    return this.carService.findAll(query, +skip ?? 0 , +take ?? 10 );
  }

  @Get(':carId')
  findByCarId(@Param('carId') carId: string) {
    return this.carService.findByCarId(carId);
  }

  @Patch(':carId')
  update(@Param('carId') carId: string, @Body() update: Prisma.CarUpdateInput) {
    return this.carService.update(carId, update);
  }

  @Delete(':carId')
  remove(@Param('carId') carId: string) {
    return this.carService.remove(carId);
  }
}
