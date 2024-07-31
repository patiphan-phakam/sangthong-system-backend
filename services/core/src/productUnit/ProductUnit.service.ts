import { Injectable } from '@nestjs/common';
import { ProductUnitRepo } from './ProductUnit.repo';
import { Prisma } from '@prisma/client';

@Injectable()
export class ProductUnitService {
  constructor(private productUnitRepo: ProductUnitRepo) {}
  create(createRoleDto: Prisma.ProductUnitCreateInput) {
    return this.productUnitRepo.create({ data: createRoleDto });
  }

  async findAll(query: object, skip: number, take: number) {
    const data = await this.productUnitRepo.findMany({
      where: { ...query },
      take: take,
      skip: skip,
      orderBy: { id: 'asc' },
    });
    const result = await this.productUnitRepo.findMany({
      where: { ...query },
    });
    const total = result.length ?? 0;
    return {
      data,
      total,
    };
  }

  findByProductUnitId(proId: string) {
    return this.productUnitRepo.findFrist({ where: { proId } });
  }

  findByProductUnits(proId: string) {
    return this.productUnitRepo.findMany({ where: { proId } });
  }

  findByCarId(proId: string) {
    return this.productUnitRepo.findFrist({ where: { proId } });
  }

  update(unitId: string, updateRoleDto: Prisma.ProductUnitUpdateInput) {
    return this.productUnitRepo.update({
      where: { unitId },
      data: updateRoleDto,
    });
  }

  remove(unitId: string) {
    return this.productUnitRepo.delete({ where: { unitId } });
  }
}
