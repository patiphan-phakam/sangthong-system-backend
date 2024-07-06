import { Injectable } from '@nestjs/common';
import { ShelfRepo } from './Shelf.repo';
import { Prisma } from '@prisma/client';

@Injectable()
export class ShelfService {
  constructor(private shelfRepo: ShelfRepo) {}
  create(createRoleDto: Prisma.ShelfCreateInput) {
    return this.shelfRepo.create({ data: createRoleDto });
  }

  findAll() {
    return this.shelfRepo.findAll();
  }

  findByShelfId(id: number) {
    return this.shelfRepo.findFrist({ where: { id } });
  }

  findByCarId(id: number) {
    return this.shelfRepo.findFrist({ where: { id } });
  }

  update(id: number, updateRoleDto: Prisma.ShelfUpdateInput) {
    return this.shelfRepo.update({
      where: { id },
      data: updateRoleDto,
    });
  }

  remove(id: number) {
    return this.shelfRepo.delete({ where: { id } });
  }
}
