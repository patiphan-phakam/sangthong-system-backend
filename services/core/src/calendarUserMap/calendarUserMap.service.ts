import { Injectable } from '@nestjs/common';
import { CalendarUserMapRepo } from './calendarUserMap.repo';
import { Prisma } from '@prisma/client';

@Injectable()
export class CalendarUserMapService {
  constructor(private driverCalendarMapRepo: CalendarUserMapRepo) {}
  create(createRoleDto: Prisma.CalendarUserMapCreateInput) {
    return this.driverCalendarMapRepo.create({
      data: createRoleDto,
    });
  }

  async findAll() {
    return await this.driverCalendarMapRepo.findMany({});
  }

  update(
    calendarUserMapId: string,
    updateRoleDto: Prisma.CalendarUserMapUpdateInput,
  ) {
    return this.driverCalendarMapRepo.update({
      where: { calendarUserMapId },
      data: updateRoleDto,
    });
  }

  remove(calendarUserMapId: string) {
    return this.driverCalendarMapRepo.delete({ where: { calendarUserMapId } });
  }
}
