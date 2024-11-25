import { Injectable, Logger } from '@nestjs/common';
import { ProductPriceRepo } from './ProductPrice.repo';
import { Prisma } from '@prisma/client';

@Injectable()
export class ProductPriceService {
  constructor(private productPriceRepo: ProductPriceRepo) {}
  async create(createData: Prisma.ProductPriceCreateInput | any) {
    const productUnit = await this.productPriceRepo.findFrist({
      where: { proId: createData?.proId, orderPrice: createData.orderPrice },
    });
    if (productUnit) {
      return await this.productPriceRepo.update({
        data: createData,
        where: { productPriceId: productUnit.productPriceId },
      });
    }

    return await this.productPriceRepo.create({ data: createData });
  }

  async findAll(query: object, skip: number, take: number) {
    const data = await this.productPriceRepo.findMany({
      where: { ...query },
      take: take,
      skip: skip,
      orderBy: { id: 'asc' },
    });
    const result = await this.productPriceRepo.findMany({
      where: { ...query },
    });
    const total = result.length ?? 0;
    return {
      data,
      total,
    };
  }

  findByProductPriceId(productPriceId: string) {
    return this.productPriceRepo.findFrist({ where: { productPriceId } });
  }

  findByProId(proId: string) {
    return this.productPriceRepo.findFrist({ where: { proId } });
  }

  async findByProductPriceByProductSelect(proId: string, orderPrice: number) {
    const data = await this.productPriceRepo.findFrist({
      where: { proId, orderPrice },
    });

    return data;
  }

  async update(
    productPriceId: string,
    updateRoleDto: Prisma.ProductPriceUpdateInput,
  ) {
    const findOne = await this.productPriceRepo.findFrist({
      where: { productPriceId },
    });
    return this.productPriceRepo.update({
      where: { productPriceId: findOne.productPriceId },
      data: updateRoleDto,
    });
  }

  async updateByProIdAndOrderPrice(
    proId: string,
    orderPrice: number,
    updateRoleDto: Prisma.ProductPriceUpdateInput,
  ) {
    const findOne = await this.productPriceRepo.findFrist({
      where: { proId, orderPrice },
    });
    return this.productPriceRepo.update({
      where: { productPriceId: findOne.productPriceId },
      data: updateRoleDto,
    });
  }

  async remove(productPriceId: string) {
    const findOne = await this.productPriceRepo.findFrist({
      where: { productPriceId },
    });
    return this.productPriceRepo.delete({
      where: { productPriceId: findOne.productPriceId },
    });
  }

  async removeByProIdAndOrderPrice(proId: string, orderPrice: number) {
    const findOne = await this.productPriceRepo.findFrist({
      where: { proId, orderPrice },
    });
    return this.productPriceRepo.delete({
      where: { productPriceId: findOne.productPriceId },
    });
  }
}
