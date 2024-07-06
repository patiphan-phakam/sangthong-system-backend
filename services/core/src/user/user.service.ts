import { Injectable, Logger } from '@nestjs/common';
import { hashPassword } from '../utils/auth-helper';
import { UserRepo } from './user.repo';
import { Prisma, User } from '@prisma/client';

@Injectable()
export class UserService {
  constructor(private userRepo: UserRepo) {}

  private logger = new Logger('User service');

  async findAll(query: object, skip: number, take: number) {
    return await this.userRepo.findAll(query, skip, take);
  }
  async findByUserId(userId: string) {
    return await this.userRepo.findByUserId(userId);
  }
  async findDetailByUserId(userId: string) {
    const user = await this.userRepo.findByUserId(userId);
    if (user) {
      delete user['password'];
    }

    return user;
  }

  async findRoleByUserId(userId: string) {
    return await this.userRepo.findRoleByUserId(userId);
  }

  async findByUsername(username: string) {
    return await this.userRepo.findByUsername(username);
  }

  async update(userId: string, data: Prisma.UserUpdateInput) {
    return await this.userRepo.update(userId, data);
  }
  async updateImage(userId: string, image: string) {
    return await this.userRepo.updateImage(userId, image);
  }

  async assignRole(userId: string, roleId: string[]) {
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
    return await this.userRepo.delete(userId);
  }
}
