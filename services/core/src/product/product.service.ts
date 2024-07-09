import { Injectable } from '@nestjs/common';
import { ProductRepo } from './product.repo';
import { Prisma } from '@prisma/client';

@Injectable()
export class ProductService {
  constructor(private productRepo: ProductRepo) {}
  create(createRoleDto: Prisma.ProductCreateInput) {
    return this.productRepo.create({ data: createRoleDto });
  }

  async findAll(query: object, skip: number, take: number) {
    const data = await this.productRepo.findMany({
      where: { ...query },
      take: take,
      skip: skip,
      orderBy: { id: 'asc' },
    });
    const result = await this.productRepo.findMany({
      where: { ...query },
    });
    const total = result.length ?? 0;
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
}
