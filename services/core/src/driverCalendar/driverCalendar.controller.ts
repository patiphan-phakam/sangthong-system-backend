import {
  Controller,
  Get,
  Post,
  Body,
  Patch,
  Param,
  Delete,
  Query,
  UseGuards,
  Req,
} from '@nestjs/common';
import { DriverCalendarService } from './driverCalendar.service';
import { Prisma } from '@prisma/client';
import { checkNumberHelper } from 'src/utils/convert-helper';
import { AuthGuard } from 'src/auth/auth.guard';

@Controller('driver-calendar')
@UseGuards(AuthGuard)
export class DriverCalendarController {
  constructor(private readonly driverService: DriverCalendarService) {}

  @Post()
  create(
    @Body() createRoleDto: Prisma.DriverCalendarCreateInput,
    @Req() req: any,
  ) {
    return this.driverService.create(createRoleDto);
  }

  @Get()
  findAll() {
    return this.driverService.findAll();
  }

  @Get(':calendarId')
  findByDriverCalendarId(@Param('calendarId') calendarId: string) {
    return this.driverService.findByDriverCalendarId(calendarId);
  }

  @Patch(':calendarId')
  update(
    @Param('calendarId') calendarId: string,
    @Body() updateRoleDto: Prisma.DriverCalendarUpdateInput,
  ) {
    return this.driverService.update(calendarId, updateRoleDto);
  }

  @Delete(':calendarId')
  remove(@Param('calendarId') calendarId: string) {
    return this.driverService.remove(calendarId);
  }
}
