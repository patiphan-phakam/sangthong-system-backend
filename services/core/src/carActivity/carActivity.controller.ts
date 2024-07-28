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
import { CarActivityService } from './carActivity.service';
import { Prisma } from '@prisma/client';
import { checkNumberHelper } from 'src/utils/convert-helper';

@Controller('car-activity')
export class CarActivityController {
  constructor(private readonly caractivityService: CarActivityService) {}

  @Post()
  create(@Body() createRoleDto: Prisma.CarActivityCreateInput) {
    return this.caractivityService.create(createRoleDto);
  }

  @Get()
  findAll(
    @Query('params') params,
    @Query('take') take: number,
    @Query('skip') skip: number,
  ) {
    return this.caractivityService.findAll(
      params,
      checkNumberHelper(skip, 0),
      checkNumberHelper(take, 10),
    );
  }

  @Get('options')
  findCarOptions() {
    return this.caractivityService.findCarOptions();
  }

  @Get(':acId')
  findByAcId(@Param('acId') acId: string) {
    return this.caractivityService.findByAcId(acId);
  }

  @Patch(':acId')
  update(
    @Param('acId') acId: string,
    @Body() updateRoleDto: Prisma.CarActivityUpdateInput,
  ) {
    return this.caractivityService.update(acId, updateRoleDto);
  }

  @Delete(':acId')
  remove(@Param('acId') acId: string) {
    return this.caractivityService.remove(acId);
  }
}
