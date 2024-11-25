import { Injectable } from '@nestjs/common';
import { ShelfRepo } from './Shelf.repo';
import { Prisma } from '@prisma/client';

@Injectable()
export class ShelfService {
  constructor(private shelfRepo: ShelfRepo) {}
  async create(createRoleDto: Prisma.ShelfCreateInput) {
    const productUnit = await this.shelfRepo.findFrist({
      where: { shelfId: createRoleDto.shelfId },
    });
    if (productUnit) {
      return await this.shelfRepo.update({
        data: createRoleDto,
        where: { shelfId: productUnit.shelfId },
      });
    }
    return this.shelfRepo.create({ data: createRoleDto });
  }

  async findAll(query: object, skip: number, take: number) {
    const data = await this.shelfRepo.findMany({
      where: { ...query },
      take: take,
      skip: skip,
      orderBy: { id: 'asc' },
    });
    const result = await this.shelfRepo.findMany({
      where: { ...query },
    });
    const total = result.length ?? 0;
    return {
      data,
      total,
    };
  }

  findByShelfId(shelfId: string) {
    return this.shelfRepo.findFrist({ where: { shelfId } });
  }

  update(shelfId: string, updateRoleDto: Prisma.ShelfUpdateInput) {
    return this.shelfRepo.update({
      where: { shelfId },
      data: updateRoleDto,
    });
  }

  remove(shelfId: string) {
    return this.shelfRepo.delete({ where: { shelfId } });
  }
}
