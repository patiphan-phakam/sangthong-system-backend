import { Module } from '@nestjs/common';
import { CalendarUserService } from './calendarUser.service';
import { CalendarUserController } from './calendarUser.controller';
import { PrismaService } from 'src/prisma/prisma.service';
import { CalendarUserRepo } from './calendarUser.repo';
import { JwtService } from '@nestjs/jwt';
import { UserRepo } from 'src/user/user.repo';
import { CalendarUserMapRepo } from 'src/calendarUserMap/calendarUserMap.repo';

@Module({
  controllers: [CalendarUserController],
  providers: [
    CalendarUserService,
    JwtService,
    CalendarUserRepo,
    PrismaService,
    UserRepo,
    CalendarUserMapRepo,
  ],
  exports: [CalendarUserService],
})
export class CalendarUserModule {}
