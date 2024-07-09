import { Injectable } from '@nestjs/common';
import { ShelfProductRepo } from './ShelfProduct.repo';
import { Prisma } from '@prisma/client';

@Injectable()
export class ShelfProductService {
  constructor(private productUnitRepo: ShelfProductRepo) {}
  create(createRoleDto: Prisma.ShelfProductCreateInput) {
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

  findByShelfProductId(id: number) {
    return this.productUnitRepo.findFrist({ where: { id } });
  }

  update(id: number, updateRoleDto: Prisma.ShelfProductUpdateInput) {
    return this.productUnitRepo.update({
      where: { id },
      data: updateRoleDto,
    });
  }

  remove(id: number) {
    return this.productUnitRepo.delete({ where: { id } });
  }
}
