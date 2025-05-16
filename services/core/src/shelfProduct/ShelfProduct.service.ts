import { Injectable } from '@nestjs/common';
import { ShelfProductRepo } from './ShelfProduct.repo';
import { Prisma } from '@prisma/client';

@Injectable()
export class ShelfProductService {
  constructor(private productUnitRepo: ShelfProductRepo) {}
  async create(createRoleDto: Prisma.ShelfProductCreateInput) {
    const productUnit = await this.productUnitRepo.findFrist({
      where: { proId: createRoleDto.proId },
    });
    if (productUnit) {
      return await this.productUnitRepo.update({
        data: createRoleDto,
        where: { proId: productUnit.proId },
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

  async checkCreate(query?: { prodId: string; barcode: string }) {
    const checkDataProId = await this.productUnitRepo.findFrist({
      where: { proId: query?.prodId },
    });
    const checkDataBarcode = await this.productUnitRepo.findFrist({
      where: { shelfId: query?.barcode }, 
    });
    return {
      proId: checkDataProId ? 200 : 500,
      barcode: checkDataBarcode ? 200 : 500,
    };
  }


  findByShelfProductId(id: number) {
    return this.productUnitRepo.findFrist({ where: { id } });
  }

  async findByShelfProductByProId(proId: string) {
    return await this.productUnitRepo.findMany({ where: { proId } });
  }

  update(id: number, updateRoleDto: Prisma.ShelfProductUpdateInput) {
    return this.productUnitRepo.update({
      where: { id },
      data: updateRoleDto,
    });
  }

  updateByProId(proId: string, updateRoleDto: Prisma.ShelfProductUpdateInput) {
    return this.productUnitRepo.update({
      where: { proId },
      data: updateRoleDto,
    });
  }

  remove(id: number) {
    return this.productUnitRepo.delete({ where: { id } });
  }

  removeByProId(proId: string) {
    return this.productUnitRepo.delete({ where: { proId } });
  }
}
