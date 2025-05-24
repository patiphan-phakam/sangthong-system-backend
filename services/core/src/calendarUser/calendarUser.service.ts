import {
  Injectable,
  InternalServerErrorException,
  NotFoundException,
} from '@nestjs/common';
import { CalendarUserRepo } from './calendarUser.repo';
import { Prisma } from '@prisma/client';
import { CalendarUserMapRepo } from 'src/calendarUserMap/calendarUserMap.repo';
import { UserRepo } from 'src/user/user.repo';

@Injectable()
export class CalendarUserService {
  constructor(
    private calendarUserRepo: CalendarUserRepo,
    private calendarUserMapRepo: CalendarUserMapRepo,
    private userRepo: UserRepo,
  ) {}
  create(createRoleDto: Prisma.CalendarUserCreateInput) {
    return this.calendarUserRepo.create({
      data: createRoleDto,
    });
  }

  async createTeams(data: any) {
    if (!data.users || data.users.length === 0) {
      throw new NotFoundException(
        'Users are required to create a calendar user',
      );
    }
    const getUserByUserId = await this.userRepo.findMany({
      where: {
        userId: { in: data.users },
      },
    });
    if (getUserByUserId.length === 0) {
      throw new NotFoundException('No users found with the provided user IDs');
    }
    const createCalendarUserDto: Prisma.CalendarUserCreateInput = {
      name: getUserByUserId.map((user) => user.nickname).join('/'),
      description: data.description,
    };
    const createCalendarUser = await this.calendarUserRepo.create({
      data: createCalendarUserDto,
    });
    if (createCalendarUser) {
      const calendarUserMapData: Prisma.CalendarUserMapCreateManyInput[] =
        getUserByUserId.map((user) => ({
          calendarUserId: createCalendarUser.calendarUserId,
          userId: user.userId,
          name: `${user.nickname} (${user.username})`,
          nickname: user.nickname,
          username: user.username,
        }));
      await this.calendarUserMapRepo.createMany({
        data: calendarUserMapData,
      });
      return createCalendarUser;
    }
    throw new InternalServerErrorException('Cannot create calendar user');
  }

  async findAll() {
    return await this.calendarUserRepo.findMany({});
  }

  async findById(calendarUserId: string) {
    return await this.calendarUserRepo.findFrist({
      where: {
        calendarUserId,
      },
      include: {
        calendarUserMap: true,
      },
    });
  }

  update(
    calendarUserId: string,
    updateRoleDto: Prisma.CalendarUserUpdateInput,
  ) {
    return this.calendarUserRepo.update({
      where: { calendarUserId },
      data: updateRoleDto,
    });
  }

  async delete(calendarUserId: string) {
    const deleteCalendarUserMap = await this.calendarUserMapRepo.deleteMany({
      where: { calendarUserId },
    });
    if (deleteCalendarUserMap) {
      const deleteCalendarUser = await this.calendarUserRepo.delete({
        where: { calendarUserId },
      });
      return deleteCalendarUser;
    }
    throw new NotFoundException(
      `Calendar user with ID ${calendarUserId} not found`,
    );
  }
}
