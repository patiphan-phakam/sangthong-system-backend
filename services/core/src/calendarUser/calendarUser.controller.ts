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
import { CalendarUserService } from './calendarUser.service';
import { Prisma } from '@prisma/client';
import { AuthGuard } from 'src/auth/auth.guard';

@Controller('calendar-user')
@UseGuards(AuthGuard)
export class CalendarUserController {
  constructor(private readonly calendarUser: CalendarUserService) {}

  @Post()
  create(@Body() createRoleDto: Prisma.CalendarUserCreateInput) {
    return this.calendarUser.create(createRoleDto);
  }

  @Post('teams')
  createTeams(@Body() data: any) {
    return this.calendarUser.createTeams(data);
  }

  @Get()
  findAll() {
    return this.calendarUser.findAll();
  }

  @Get(':calendarUserId')
  findOne(@Param('calendarUserId') calendarUserId: string) {
    return this.calendarUser.findById(calendarUserId);
  }

  @Patch(':calendarUserId')
  update(
    @Param('calendarUserId') calendarUserId: string,
    @Body() updateRoleDto: Prisma.CalendarUserUpdateInput,
  ) {
    return this.calendarUser.update(calendarUserId, updateRoleDto);
  }

  @Delete(':calendarUserId')
  delete(@Param('calendarUserId') calendarUserId: string) {
    return this.calendarUser.delete(calendarUserId);
  }
}
