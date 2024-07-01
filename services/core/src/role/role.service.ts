import { Injectable } from '@nestjs/common';
import { CreateRoleDto } from './dto/create-role.dto';
import { UpdateRoleDto } from './dto/update-role.dto';
import { RoleRepo } from './role.repo';

@Injectable()
export class RoleService {
  constructor(private roleRepo: RoleRepo) {}
  create(createRoleDto: CreateRoleDto) {
    return this.roleRepo.create({ data: createRoleDto });
  }

  findAll() {
    return this.roleRepo.findAll();
  }

  findOne(id: number) {
    return this.roleRepo.findFrist({ where: { id } });
  }

  update(id: number, updateRoleDto: UpdateRoleDto) {
    return this.roleRepo.update({ where: { id }, data: updateRoleDto });
  }

  remove(id: number) {
    return this.roleRepo.delete({ where: { id } });
  }
}
