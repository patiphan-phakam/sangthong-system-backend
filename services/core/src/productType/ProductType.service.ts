import { Injectable } from '@nestjs/common';
import { ProductTypeRepo } from './ProductType.repo';
import { Prisma } from '@prisma/client';

@Injectable()
export class ProductTypeService {
  constructor(private productTypeRepo: ProductTypeRepo) {}
  create(createRoleDto: Prisma.ProductTypeCreateInput) {
    return this.productTypeRepo.create({ data: createRoleDto });
  }

  async findAll(query: object, skip: number, take: number) {
    const data = await this.productTypeRepo.findMany({
      where: { ...query },
      take: take,
      skip: skip,
      orderBy: { id: 'asc' },
    });
    const result = await this.productTypeRepo.findMany({
      where: { ...query },
    });
    const total = result.length ?? 0;
    return {
      data,
      total,
    };
  }

  findByProductTypeId(proTypeNo: string) {
    return this.productTypeRepo.findFrist({ where: { proTypeNo } });
  }

  update(proTypeNo: string, updateRoleDto: Prisma.ProductTypeUpdateInput) {
    return this.productTypeRepo.update({
      where: { proTypeNo },
      data: updateRoleDto,
    });
  }

  remove(proTypeNo: string) {
    return this.productTypeRepo.delete({ where: { proTypeNo } });
  }
}
