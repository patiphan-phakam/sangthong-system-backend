import { Injectable } from '@nestjs/common';
import { CalendarUserRepo } from './calendarUser.repo';
import { Prisma } from '@prisma/client';

@Injectable()
export class CalendarUserService {
  constructor(private driverCalendarRepo: CalendarUserRepo) {}
  create(createRoleDto: Prisma.CalendarUserCreateInput) {
    return this.driverCalendarRepo.create({
      data: createRoleDto,
    });
  }

  async findAll() {
    return await this.driverCalendarRepo.findMany({});
  }

  update(
    calendarUserId: string,
    updateRoleDto: Prisma.CalendarUserUpdateInput,
  ) {
    return this.driverCalendarRepo.update({
      where: { calendarUserId },
      data: updateRoleDto,
    });
  }

  remove(calendarUserId: string) {
    return this.driverCalendarRepo.delete({ where: { calendarUserId } });
  }
}
