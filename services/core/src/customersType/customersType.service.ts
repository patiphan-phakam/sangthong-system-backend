import { Injectable, Logger } from '@nestjs/common';
import { CustomersTypeRepo } from './customersType.repo';
import { Prisma, CustomersType } from '@prisma/client';

@Injectable()
export class CustomersTypeService {
  constructor(private customersTypeRepo: CustomersTypeRepo) {}

  private logger = new Logger('CustomersType service');

  async findAll(query: object, skip: number, take: number) {
    const data = await this.customersTypeRepo.findMany({
      where: { ...query },
      skip: skip,
      take: take,
    });
    const total = await this.customersTypeRepo.count({
      where: { ...query },
      skip: skip,
      take: take,
    });
    return { data: data, total: total };
  }

  async findByTypeNo(typeNo: string) {
    return await this.customersTypeRepo.findFrist({
      where: { typeNo: typeNo },
    });
  }

  async create(data): Promise<CustomersType> {
    return await this.customersTypeRepo.create({ data: data });
  }

  async update(typeNo: string, data: Prisma.CustomersTypeUpdateInput) {
    return await this.customersTypeRepo.update({
      where: { typeNo: typeNo },
      data: data,
    });
  }

  async delete(typeNo: string) {
    return await this.customersTypeRepo.delete({
      where: { typeNo: typeNo },
    });
  }
}
