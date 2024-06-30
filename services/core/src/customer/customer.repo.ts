import { Injectable, Logger } from '@nestjs/common';
import { PrismaService } from '../prisma/prisma.service';
import { Prisma } from '@prisma/client';

@Injectable()
export class CustomerRepo {
  constructor(private readonly prisma: PrismaService) {}

  private logger = new Logger('car service');

  async findAll() {
    return await this.prisma.customer.findMany();
  }

  async findMany(query: Prisma.CustomerFindManyArgs) {
    return await this.prisma.customer.findMany(query);
  }

  async count() {
    return await this.prisma.customer.count();
  }

  async update(data: Prisma.CustomerUpdateArgs) {
    return await this.prisma.customer.update(data);
  }

  async create(data: Prisma.CustomerCreateInput) {
    return await this.prisma.customer.create({ data });
  }

  async delete(data: Prisma.CustomerDeleteArgs) {
    return await this.prisma.customer.delete(data);
  }
}
