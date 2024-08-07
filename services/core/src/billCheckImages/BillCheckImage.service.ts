import { Injectable } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { BillCheckImagesRepo } from './BillCheckImage.repo';

@Injectable()
export class BillCheckImagesService {
  constructor(private billCheckImagesRepo: BillCheckImagesRepo) {}
  create(createRoleDto: Prisma.BillCheckImagesCreateInput) {
    return this.billCheckImagesRepo.create({ data: createRoleDto });
  }

  async findAll(query: object, skip: number, take: number) {
    const data = await this.billCheckImagesRepo.findMany({
      where: { ...query },
      take: take,
      skip: skip,
      orderBy: { id: 'asc' },
    });
    const result = await this.billCheckImagesRepo.findMany({
      where: { ...query },
    });
    const total = result.length ?? 0;
    return {
      data,
      total,
    };
  }

  findByBillCheckImagesId(bciId: string) {
    return this.billCheckImagesRepo.findFrist({ where: { bciId } });
  }

  findByBillCheckId(billCheckId: string) {
    return this.billCheckImagesRepo.findMany({ where: { billCheckId } });
  }

  update(bciId: string, updateRoleDto: Prisma.BillCheckImagesUpdateInput) {
    return this.billCheckImagesRepo.update({
      where: { bciId },
      data: updateRoleDto,
    });
  }

  remove(bciId: string) {
    return this.billCheckImagesRepo.delete({ where: { bciId } });
  }
}
