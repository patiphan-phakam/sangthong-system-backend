import { Injectable, Logger, NotFoundException } from '@nestjs/common';
import { hashPassword } from '../utils/auth-helper';
import { CustomerRepo } from './customer.repo';
import { Prisma, Customer } from '@prisma/client';

@Injectable()
export class CustomerService {
  constructor(private customerRepo: CustomerRepo) {}

  private logger = new Logger('Customer service');

  async findAll(
    query: object,
    skip: number,
    take: number,
    sorter: { field: string; order: 'asc' | 'desc' },
  ) {
    const data = await this.customerRepo.findMany({
      where: { ...query },
      skip: skip,
      take: take,
      orderBy: { [sorter.field]: sorter.order },
    });
    const total = await this.customerRepo.count({
      where: { ...query },
    });
    return { data: data, total: total };
  }
  async findList() {
    return this.customerRepo.findMany({
      select: {
        id: true,
        cusId: true,
        titleName: true,
        firstName: true,
        lastName: true,
        storeName: true,
        cusIdMembersoft: true,
        cusPriceNo: true,
      },
    });
  }
  async findByCustomerId(customerId: string) {
    return await this.customerRepo.findFrist({ where: { cusId: customerId } });
  }
  async findDetailByCustomerId(customerId: string) {
    const customer = await this.customerRepo.findFrist({
      where: { cusId: customerId },
    });
    if (customer) {
      delete customer['password'];
    }

    return customer;
  }

  async update(customerId: string, data: Prisma.CustomerUpdateInput) {
    return await this.customerRepo.update({
      where: { cusId: customerId },
      data: data,
    });
  }

  async create(data): Promise<Customer> {
    // const hashpassword = await hashPassword(data.password);
    // const dataCreate = {
    //   ...data,
    //   password: hashpassword,
    // };
    const customer = await this.customerRepo.findFrist({
      where: { cusIdMembersoft: data.cusIdMembersoft },
    });
    if (!customer) {
      return await this.customerRepo.create({ data: data });
    }
    return await this.customerRepo.update({
      data,
      where: { cusId: customer.cusId },
    });
  }

  async delete(customerId: string) {
    return await this.customerRepo.delete({ where: { cusId: customerId } });
  }

  async vender(data: any) {
    const dataCheck = (data = Object.fromEntries(
      Object.entries(data).map(([key, value]) => [
        key,
        value === 'null' ? null : value,
      ]),
    ) as any);

    delete dataCheck.id;
    delete dataCheck.key;
    delete dataCheck.cusId;
    if (!dataCheck.cusIdMembersoft)
      throw new NotFoundException('not found cusIdMembersoft!');
    const customer = await this.customerRepo.findFrist({
      where: { cusIdMembersoft: dataCheck.cusIdMembersoft },
    });
    if (customer) {
      return await this.customerRepo.update({
        data: dataCheck,
        where: { cusId: customer.cusId },
      });
    }
    return await this.customerRepo.create({ data: dataCheck });
  }
}
