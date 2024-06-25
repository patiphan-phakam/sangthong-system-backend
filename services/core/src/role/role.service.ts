import { Injectable } from '@nestjs/common';
import { CreateRoleDto } from './dto/create-role.dto';
import { UpdateRoleDto } from './dto/update-role.dto';
import { RoleRepo } from './role.repo';

@Injectable()
export class RoleService {
  constructor(private roleRepo: RoleRepo) {}
  create(createRoleDto: CreateRoleDto) {
    return this.roleRepo.create(createRoleDto);
  }

  findAll() {
    return this.roleRepo.findAll();
  }

  findOne(id: number) {
    return this.roleRepo.findByRoleId(id);
  }

  update(id: number, updateRoleDto: UpdateRoleDto) {
    return this.roleRepo.update(id, updateRoleDto);
  }

  remove(id: number) {
    return this.roleRepo.delete(id);
  }
}
