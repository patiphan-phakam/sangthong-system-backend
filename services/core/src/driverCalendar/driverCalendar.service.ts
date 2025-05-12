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

  async findAll() {
    return await this.driverCalendarRepo.findMany({});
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
