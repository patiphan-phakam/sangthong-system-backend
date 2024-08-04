import { Injectable, Logger } from '@nestjs/common';
import { ProductPriceRepo } from './ProductPrice.repo';
import { Prisma } from '@prisma/client';

@Injectable()
export class ProductPriceService {
  constructor(private productPriceRepo: ProductPriceRepo) {}
  create(createData: Prisma.ProductPriceCreateInput) {
    return this.productPriceRepo.create({ data: createData });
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

  findByProductPriceId(proId: string) {
    return this.productPriceRepo.findFrist({ where: { proId } });
  }
  async findByProductPriceByProductSelect(proId: string, orderPrice: number) {
    console.log(proId, orderPrice);
    const data = await this.productPriceRepo.findFrist({
      where: { proId: proId, orderPrice: orderPrice },
    });

    return data;
  }

  update(
    productPriceId: string,
    updateRoleDto: Prisma.ProductPriceUpdateInput,
  ) {
    return this.productPriceRepo.update({
      where: { productPriceId },
      data: updateRoleDto,
    });
  }

  remove(productPriceId: string) {
    return this.productPriceRepo.delete({ where: { productPriceId } });
  }
}
