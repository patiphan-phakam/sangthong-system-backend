import { Injectable, NotFoundException } from '@nestjs/common';
import { DriverCalendarRepo } from './driverCalendar.repo';
import { Prisma } from '@prisma/client';
import { CalendarUserRepo } from 'src/calendarUser/calendarUser.repo';
import * as dayjs from 'dayjs';

@Injectable()
export class DriverCalendarService {
  constructor(
    private driverCalendarRepo: DriverCalendarRepo,
    private calendarUserRepo: CalendarUserRepo,
  ) {}
  create(createDto: any) {
    if (createDto.date.length === 0) {
      throw new NotFoundException('Date cannot be empty');
    }
    const dataCreate: Prisma.DriverCalendarCreateManyInput = createDto.date.map(
      (date: string) => {
        return {
          transportId: createDto.transportId,
          transportName: createDto.transportName,
          startDate: dayjs(date).startOf('day').toDate(),
          endDate: dayjs(date).endOf('day').toDate(),
          note: createDto.note,
          calendarUserId: createDto.calendarUserId,
        };
      },
    );
    return this.driverCalendarRepo.createMany({ data: dataCreate });
  }

  async findAll() {
    const driverCalendar = await this.driverCalendarRepo.findMany({});
    if (driverCalendar.length === 0) return [];
    return await Promise.all(
      driverCalendar.map(async (calendar) => {
        const calendarUser = await this.calendarUserRepo.findFrist({
          where: { calendarUserId: calendar.calendarUserId },
        });
        return {
          ...calendar,
          calendarUser: calendarUser || null,
        };
      }),
    );
  }

  findByDriverCalendarId(calendarId: string) {
    return this.driverCalendarRepo.findFrist({ where: { calendarId } });
  }

  update(calendarId: string, updateRoleDto: Prisma.DriverCalendarUpdateInput) {
    return this.driverCalendarRepo.update({
      where: { calendarId },
      data: updateRoleDto,
    });
  }

  remove(calendarId: string) {
    return this.driverCalendarRepo.delete({ where: { calendarId } });
  }
}
