import { Injectable } from '@nestjs/common';
import { DriverCalendarRepo } from './driverCalendar.repo';
import { Prisma } from '@prisma/client';
import { UserRepo } from 'src/user/user.repo';

@Injectable()
export class DriverCalendarService {
  constructor(
    private driverCalendarRepo: DriverCalendarRepo,
    private userRepo: UserRepo,
  ) {}
  create(createRoleDto: Prisma.DriverCalendarCreateInput) {
    return this.driverCalendarRepo.create({
      data: createRoleDto,
    });
  }

  async findAll() {
    const driverCalendar = await this.driverCalendarRepo.findMany({});
    if (driverCalendar.length === 0) return [];
    return await Promise.all(
      driverCalendar.map(async (calendar) => {
        const user = await this.userRepo.findFirst({
          where: { userId: calendar.userId },
        });
        return {
          ...calendar,
          user: user || null,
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
