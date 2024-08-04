import { Injectable, Logger } from '@nestjs/common';
import { CustomersPriceRepo } from './customersPrice.repo';
import { Prisma, CustomersPrice } from '@prisma/client';

@Injectable()
export class CustomersPriceService {
  constructor(private customersPriceRepo: CustomersPriceRepo) {}

  private logger = new Logger('CustomersPrice service');

  async findAll(query: object, skip: number, take: number) {
    const data = await this.customersPriceRepo.findMany({
      where: { ...query },
      skip: skip,
      take: take,
    });
    const total = await this.customersPriceRepo.count({
      where: { ...query },
      skip: skip,
      take: take,
    });
    return { data: data, total: total };
  }

  async findByPriceNo(priceNo: string) {
    return await this.customersPriceRepo.findFrist({
      where: { priceNo: priceNo },
    });
  }

  async create(data): Promise<CustomersPrice> {
    return await this.customersPriceRepo.create({ data: data });
  }

  async update(priceNo: string, data: Prisma.CustomersPriceUpdateInput) {
    return await this.customersPriceRepo.update({
      where: { priceNo: priceNo },
      data: data,
    });
  }

  async delete(priceNo: string) {
    return await this.customersPriceRepo.delete({
      where: { priceNo: priceNo },
    });
  }
}
