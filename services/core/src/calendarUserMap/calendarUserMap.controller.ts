import {
  Controller,
  Get,
  Post,
  Body,
  Patch,
  Param,
  Delete,
  UseGuards,
} from '@nestjs/common';
import { CalendarUserMapService } from './calendarUserMap.service';
import { Prisma } from '@prisma/client';
import { AuthGuard } from 'src/auth/auth.guard';

@Controller('calendar-user-map')
@UseGuards(AuthGuard)
export class CalendarUserMapController {
  constructor(
    private readonly calendarUserMapService: CalendarUserMapService,
  ) {}

  @Post()
  create(@Body() createRoleDto: Prisma.CalendarUserMapCreateInput) {
    return this.calendarUserMapService.create(createRoleDto);
  }

  @Get()
  findAll() {
    return this.calendarUserMapService.findAll();
  }

  @Patch(':calendarUserMapId')
  update(
    @Param('calendarUserMapId') calendarUserMapId: string,
    @Body() updateRoleDto: Prisma.CalendarUserMapUpdateInput,
  ) {
    return this.calendarUserMapService.update(calendarUserMapId, updateRoleDto);
  }

  @Delete(':calendarUserMapId')
  remove(@Param('calendarUserMapId') calendarUserMapId: string) {
    return this.calendarUserMapService.remove(calendarUserMapId);
  }
}
