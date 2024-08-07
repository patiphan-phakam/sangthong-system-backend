import { Injectable } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { BillPackImagesRepo } from './BillPackImage.repo';

@Injectable()
export class BillPackImagesService {
  constructor(private billPackImagesRepo: BillPackImagesRepo) {}
  create(createRoleDto: Prisma.BillPackImagesCreateInput) {
    return this.billPackImagesRepo.create({ data: createRoleDto });
  }

  async findAll(query: object, skip: number, take: number) {
    const data = await this.billPackImagesRepo.findMany({
      where: { ...query },
      take: take,
      skip: skip,
      orderBy: { id: 'asc' },
    });
    const result = await this.billPackImagesRepo.findMany({
      where: { ...query },
    });
    const total = result.length ?? 0;
    return {
      data,
      total,
    };
  }

  findByBillPackImagesId(bpiId: string) {
    return this.billPackImagesRepo.findFrist({ where: { bpiId } });
  }

  findByBillId(billPackId: string) {
    return this.billPackImagesRepo.findFrist({ where: { billPackId } });
  }

  update(bpiId: string, updateRoleDto: Prisma.BillPackImagesUpdateInput) {
    return this.billPackImagesRepo.update({
      where: { bpiId },
      data: updateRoleDto,
    });
  }

  remove(bpiId: string) {
    return this.billPackImagesRepo.delete({ where: { bpiId } });
  }
}
