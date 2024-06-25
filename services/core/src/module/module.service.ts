import { Injectable } from '@nestjs/common';
import { CreateModuleDto } from './dto/create-module.dto';
import { UpdateModuleDto } from './dto/update-module.dto';
import { ModuleRepo } from './module.repo';

@Injectable()
export class ModuleService {
  constructor(private readonly moduleRepo: ModuleRepo) {}
  create(createModuleDto: CreateModuleDto) {
    return this.moduleRepo.create(createModuleDto)
  }

  findAll() {
    return this.moduleRepo.findAll()
  }

  findOne(id: number) {
    return this.moduleRepo.findByModuleId(id)
  }

  update(id: number, updateModuleDto: UpdateModuleDto) {
    return this.moduleRepo.update(id,updateModuleDto)
  }

  remove(id: number) {
    return this.moduleRepo.delete(id)
  }
}
