import { Injectable } from '@nestjs/common';
import { ProductUnitRepo } from './ProductUnit.repo';
import { Prisma } from '@prisma/client';

@Injectable()
export class ProductUnitService {
  constructor(private productUnitRepo: ProductUnitRepo) {}
  async create(createRoleDto: Prisma.ProductUnitCreateInput | any) {
    const productUnit = await this.productUnitRepo.findFrist({
      where: { proId: createRoleDto?.proId, unitName: createRoleDto.unitName },
    });
    if (productUnit) {
      return await this.productUnitRepo.update({
        data: createRoleDto,
        where: { unitId: productUnit.unitId },
      });
    }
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

  findByProductUnitId(unitId: string) {
    return this.productUnitRepo.findFrist({ where: { unitId } });
  }

  findByProductId(proId: string) {
    return this.productUnitRepo.findMany({
      where: { proId },
      orderBy: { id: 'asc' },
    });
  }

  findByProductAndUnitName(proId: string, unitName: string) {
    return this.productUnitRepo.findFrist({ where: { proId, unitName } });
  }

  async update(unitId: string, updateRoleDto: Prisma.ProductUnitUpdateInput) {
    return this.productUnitRepo.update({
      where: { unitId },
      data: updateRoleDto,
    });
  }

  async updateByProductAndUnitName(
    proId: string,
    unitName: string,
    updateRoleDto: Prisma.ProductUnitUpdateInput,
  ) {
    const findOne = await this.productUnitRepo.findFrist({
      where: { proId, unitName },
    });
    return this.productUnitRepo.update({
      where: { unitId: findOne.unitId },
      data: updateRoleDto,
    });
  }

  async remove(unitId: string) {
    return this.productUnitRepo.delete({ where: { unitId } });
  }

  async removeByProductAndUnitName(proId: string, unitName: string) {
    const findOne = await this.productUnitRepo.findFrist({
      where: { proId, unitName },
    });
    return this.productUnitRepo.delete({ where: { unitId: findOne.unitId } });
  }
}
