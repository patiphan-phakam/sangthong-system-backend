import { Module } from '@nestjs/common';
import { CalendarUserMapService } from './calendarUserMap.service';
import { CalendarUserMapController } from './calendarUserMap.controller';
import { PrismaService } from 'src/prisma/prisma.service';
import { CalendarUserMapRepo } from './calendarUserMap.repo';
import { JwtService } from '@nestjs/jwt';
import { UserRepo } from 'src/user/user.repo';

@Module({
  controllers: [CalendarUserMapController],
  providers: [
    CalendarUserMapService,
    JwtService,
    CalendarUserMapRepo,
    PrismaService,
    UserRepo,
  ],
  exports: [CalendarUserMapService],
})
export class CalendarUserMapModule {}
