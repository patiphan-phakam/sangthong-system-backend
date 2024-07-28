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
import { CarActivityLogService } from './carActivityLog.service';
import { Prisma } from '@prisma/client';
import { checkNumberHelper } from 'src/utils/convert-helper';

@Controller('car-activity-log')
export class CarActivityLogController {
  constructor(private readonly carActivityLogService: CarActivityLogService) {}

  @Post()
  create(@Body() createRoleDto: Prisma.CarActivityLogCreateInput) {
    return this.carActivityLogService.create(createRoleDto);
  }

  @Get()
  findAll(
    @Query('params') query,
    @Query('take') take: number,
    @Query('skip') skip: number,
  ) {
    return this.carActivityLogService.findAll(
      query,
      checkNumberHelper(skip, 0),
      checkNumberHelper(take, 10),
    );
  }

  @Get(':id')
  findByAcId(@Param('id') id: string) {
    return this.carActivityLogService.findByAcId(id);
  }

  @Patch(':id')
  update(
    @Param('id') id: string,
    @Body() updateRoleDto: Prisma.CarActivityLogUpdateInput,
  ) {
    return this.carActivityLogService.update(id, updateRoleDto);
  }

  @Delete(':id')
  remove(@Param('id') id: string) {
    return this.carActivityLogService.remove(id);
  }
}
