import { Module } from '@nestjs/common';
import { DriverCalendarService } from './driverCalendar.service';
import { DriverCalendarController } from './driverCalendar.controller';
import { PrismaService } from 'src/prisma/prisma.service';
import { DriverCalendarRepo } from './driverCalendar.repo';
import { JwtService } from '@nestjs/jwt';

@Module({
  controllers: [DriverCalendarController],
  providers: [
    DriverCalendarService,
    JwtService,
    DriverCalendarRepo,
    PrismaService,
  ],
  exports: [DriverCalendarService],
})
export class DriverCalendarModule {}
