import { Injectable } from '@nestjs/common';
import { DriverCalendarRepo } from './driverCalendar.repo';
import { Prisma } from '@prisma/client';

@Injectable()
export class DriverCalendarService {
  constructor(private driverCalendarRepo: DriverCalendarRepo) {}
  create(createRoleDto: Prisma.DriverCalendarCreateInput) {
    return this.driverCalendarRepo.create({
      data: createRoleDto,
    });
  }

  async findAll(query: object, skip: number, take: number) {
    const data = await this.driverCalendarRepo.findMany({
      where: { ...query },
      take: take,
      skip: skip,
      orderBy: { id: 'asc' },
    });
    const result = await this.driverCalendarRepo.findMany({
      where: { ...query },
    });
    const total = result.length ?? 0;
    return {
      data,
      total,
    };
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
