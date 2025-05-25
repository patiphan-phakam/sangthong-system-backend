import { Module } from '@nestjs/common';
import { DriverCalendarService } from './driverCalendar.service';
import { DriverCalendarController } from './driverCalendar.controller';
import { PrismaService } from 'src/prisma/prisma.service';
import { DriverCalendarRepo } from './driverCalendar.repo';
import { JwtService } from '@nestjs/jwt';
import { UserRepo } from 'src/user/user.repo';
import { CalendarUserRepo } from 'src/calendarUser/calendarUser.repo';

@Module({
  controllers: [DriverCalendarController],
  providers: [
    DriverCalendarService,
    JwtService,
    DriverCalendarRepo,
    PrismaService,
    UserRepo,
    CalendarUserRepo,
  ],
  exports: [DriverCalendarService],
})
export class DriverCalendarModule {}
