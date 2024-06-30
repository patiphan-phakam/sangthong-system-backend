import { Injectable } from '@nestjs/common';
import { CreateModuleDto } from './dto/create-module.dto';
import { UpdateModuleDto } from './dto/update-module.dto';
import { ModuleRepo } from './module.repo';

@Injectable()
export class ModuleService {
  constructor(private readonly moduleRepo: ModuleRepo) {}
  create(createModuleDto: CreateModuleDto) {
    return this.moduleRepo.create(createModuleDto);
  }

  async findAll(
    query: {
      name: string;
      description?: string | null;
    },
    skip: number,
    take: number,
  ) {
    const jsonFilter = [
      query.name && { id: query.name },
      query.description && { phoneNumber: query.description },
    ].filter(Boolean);

    const whereClause =
      jsonFilter.length > 0 ? { AND: jsonFilter } : ({} as any);

    const data = this.moduleRepo.findMany({
      where: whereClause,
      skip,
      take,
      orderBy: { id: 'asc' },
    });
    const total = this.moduleRepo.count({ where: whereClause });
    return { data: data, total: total };
  }

  findOne(id: number) {
    return this.moduleRepo.findByModuleId(id);
  }

  update(id: number, updateModuleDto: UpdateModuleDto) {
    return this.moduleRepo.update(id, updateModuleDto);
  }

  remove(id: number) {
    return this.moduleRepo.delete(id);
  }
}
