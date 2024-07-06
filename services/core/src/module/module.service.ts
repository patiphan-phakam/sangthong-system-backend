import { Injectable } from '@nestjs/common';
import { CreateModuleDto } from './dto/create-module.dto';
import { UpdateModuleDto } from './dto/update-module.dto';
import { ModuleRepo } from './module.repo';

@Injectable()
export class ModuleService {
  constructor(private readonly moduleRepo: ModuleRepo) {}

  create(createModuleDto: CreateModuleDto) {
    return this.moduleRepo.create({ data: createModuleDto });
  }

  async findOptionSelect() {
    return this.moduleRepo.findMany({});
  }

  async findAll(query: CreateModuleDto, skip: number, take: number) {
    query = query || ({} as any);
    const jsonFilter = [
      query.name && { name: query.name },
      query.description && { description: query.description },
    ].filter(Boolean);

    const whereClause =
      jsonFilter.length > 0 ? { AND: jsonFilter } : ({} as any);

    const data = await this.moduleRepo.findMany({
      where: whereClause,
      skip,
      take,
      orderBy: { id: 'asc' },
    });
    const total = await this.moduleRepo.count({ where: whereClause });
    return { data: data, total: total };
  }

  findOne(id: number) {
    return this.moduleRepo.findFrist({ where: { id } });
  }

  update(id: number, updateModuleDto: UpdateModuleDto) {
    return this.moduleRepo.update({ where: { id }, data: updateModuleDto });
  }

  remove(id: number) {
    return this.moduleRepo.delete({ where: { id } });
  }
}
