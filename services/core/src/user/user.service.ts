import { Injectable, Logger } from '@nestjs/common';
import { hashPassword } from '../utils/auth-helper';
import { UserRepo } from './user.repo';
import { Prisma, User } from '@prisma/client';
import { AccessService } from 'src/access/access.service';

@Injectable()
export class UserService {
  constructor(
    private userRepo: UserRepo,
    private accessService: AccessService,
  ) {}

  private logger = new Logger('User service');

  async findAll(query: object, skip: number, take: number) {
    const data = await this.userRepo.findMany({
      where: query,
      take: take,
      skip: skip,
      orderBy: { id: 'asc' },
    });
    const result = await this.userRepo.findMany({
      where: query,
    });
    const total = result.length ?? 0;
    return {
      data,
      total,
    };
  }

  async findUserOptions() {
    return await this.userRepo.findMany({
      orderBy: [{ showLevel: 'desc' }, { id: 'asc' }],
    });
  }
  async findByUserId(userId: string) {
    return await this.userRepo.findFirst({ where: { userId } });
  }
  async findDetailByUserId(userId: string) {
    const user = await this.userRepo.findFirst({ where: { userId } });
    if (user) {
      delete user['password'];
    }

    return user;
  }

  async findRoleByUserId(userId: string) {
    return await this.userRepo.findRoleByUserId(userId);
  }

  async findByUsername(username: string) {
    return await this.userRepo.findFirst({ where: { username } });
  }

  async update(userId: string, data: Prisma.UserUpdateInput) {
    return await this.userRepo.update({
      where: { userId },
      data: data,
    });
  }
  async updateImage(userId: string, image: string) {
    return await this.userRepo.updateImage(userId, image);
  }

  async assignRole(userId: string, roleId: string) {
    return await this.userRepo.assignRole(userId, roleId);
  }

  async create(data): Promise<User> {
    const hashpassword = await hashPassword(data.password);
    const dataCreate = {
      ...data,
      password: hashpassword,
    };
    return await this.userRepo.create(dataCreate);
  }
  async delete(userId: string) {
    return await this.userRepo.delete({ where: { userId: userId } });
  }
  async getModuleByUserId(userId: string) {
    const data = (await this.userRepo.findFirst({
      where: { userId: userId },
      select: {
        userMapRole: {
          select: {
            role: {
              select: {
                roleMapModule: {
                  select: { module: { select: { name: true } } },
                },
              },
            },
          },
        },
      },
    })) as any;
    return await data.userMapRole.flatMap(
      (roleData: { role: { roleMapModule: { module: { name: string } }[] } }) =>
        roleData.role.roleMapModule.map(
          (moduleData: { module: { name: string } }) => moduleData.module.name,
        ),
    );
  }
}
