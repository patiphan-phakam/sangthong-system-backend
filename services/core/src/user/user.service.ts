import { Injectable, Logger } from '@nestjs/common';
import { hashPassword } from '../utils/auth-helper';
import { UserRepo } from './user.repo';
import { Prisma, User } from '@prisma/client';

@Injectable()
export class UserService {
  constructor(private userRepo: UserRepo) {}

  private logger = new Logger('User service');

  async findAll() {
    return await this.userRepo.findAll();
  }
  async findDataTable(query: object, skip: number, take: number) {
    const data = await this.userRepo.findDataTable(query, skip, take);
    const total = await this.userRepo.findCountDataTable(query, skip, take);
    return { data: data, total: total };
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

  async findByUsername(username: string) {
    return await this.userRepo.findByUsername(username);
  }

  async update(userId: string, data: Prisma.UserUpdateInput) {
    return await this.userRepo.update(userId, data);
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
