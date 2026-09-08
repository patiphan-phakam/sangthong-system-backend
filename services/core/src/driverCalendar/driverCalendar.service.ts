import { Injectable, NotFoundException } from '@nestjs/common';
import { DriverCalendarRepo } from './driverCalendar.repo';
import { Prisma } from '@prisma/client';
import { CalendarUserRepo } from 'src/calendarUser/calendarUser.repo';
import * as dayjs from 'dayjs';
import { TransportationLineRepo } from 'src/transportationLine/TransportationLine.repo';

@Injectable()
export class DriverCalendarService {
  constructor(
    private driverCalendarRepo: DriverCalendarRepo,
    private calendarUserRepo: CalendarUserRepo,
    private transportationLineRepo: TransportationLineRepo,
  ) {}
  async create(createDto: any) {
    if (createDto.date.length === 0) {
      throw new NotFoundException('Date cannot be empty');
    }
    if (createDto.transport.length === 0) {
      throw new NotFoundException('Transport cannot be empty');
    }
    const findTransport = await this.transportationLineRepo.findMany({
      where: {
        tptlId: {
          in: createDto.transport,
        },
      },
    });
    if (findTransport.length === 0) {
      throw new NotFoundException('Transport not found');
    }
    const dataCreate: Prisma.DriverCalendarCreateManyInput = createDto.date.map(
      (date: string) => {
        return {
          transport: findTransport.map((transport) => ({
            tptlId: transport.tptlId,
            name: transport.name,
          })),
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
