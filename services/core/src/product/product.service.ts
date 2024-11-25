import { Injectable } from '@nestjs/common';
import { ProductRepo } from './product.repo';
import { Prisma } from '@prisma/client';

@Injectable()
export class ProductService {
  constructor(private productRepo: ProductRepo) {}
  async create(createRoleDto: Prisma.ProductCreateInput) {
    const product = await this.productRepo.findFrist({
      where: {
        proId: createRoleDto.proId,
      },
    });
    if (!product) {
      return this.productRepo.create({ data: createRoleDto });
    }
    return this.productRepo.update({
      data: createRoleDto,
      where: {
        proId: product.proId,
      },
    });
  }

  async findAll(query: object, skip: number, take: number) {
    const data = await this.productRepo.findMany({
      where: { ...query },
      take: take,
      skip: skip,
      orderBy: { id: 'asc' },
    });
    const result = await this.productRepo.count({
      where: { ...query },
    });
    const total = result ?? 0;
    return {
      data,
      total,
    };
  }

  findByProductId(proId: string) {
    return this.productRepo.findFrist({ where: { proId } });
  }

  findByCarId(proId: string) {
    return this.productRepo.findFrist({ where: { proId } });
  }

  update(proId: string, updateRoleDto: Prisma.ProductUpdateInput) {
    return this.productRepo.update({
      where: { proId },
      data: updateRoleDto,
    });
  }

  remove(proId: string) {
    return this.productRepo.delete({ where: { proId } });
  }

  async vender(query: any) {
    const dataCheck = (query = Object.fromEntries(
      Object.entries(query).map(([key, value]) => [
        key,
        value === 'null' ? null : value,
      ]),
    ) as any);

    delete dataCheck.key;
    const data = {
      ...dataCheck,
      proGenShow: parseInt(dataCheck.proGenShow),
      proSold: parseInt(dataCheck.proSold),
      coin: parseFloat(dataCheck.coin),
      doubleCoin: parseFloat(dataCheck.doubleCoin),
    };
    const product = await this.productRepo.findFrist({
      where: {
        proId: data.proId,
      },
    });
    if (product) {
      return await this.productRepo.update({
        data,
        where: { proId: product.proId },
      });
    }
    return await this.productRepo.create({ data });
  }
}
