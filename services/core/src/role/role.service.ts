import { Injectable } from '@nestjs/common';
import { CreateRoleDto } from './dto/create-role.dto';
import { UpdateRoleDto } from './dto/update-role.dto';
import { RoleRepo } from './role.repo';
import { Prisma } from '@prisma/client';

@Injectable()
export class RoleService {
  constructor(private roleRepo: RoleRepo) {}
  create(createRoleDto: Prisma.RoleCreateInput) {
    return this.roleRepo.create({ data: createRoleDto });
  }

  createSub(createRoleDto: Prisma.RoleCreateInput) {
    return this.roleRepo.create({ data: createRoleDto });
  }

  findAll() {
    return this.roleRepo.findAll();
  }

  findOne(id: string) {
    return this.roleRepo.findFrist({ where: { roleId: id } });
  }

  update(roleId: string, updateRoleDto: UpdateRoleDto) {
    console.log(roleId)
    return this.roleRepo.update({
      where: { roleId: roleId },
      data: updateRoleDto,
    });
  }

  remove(id: number) {
    return this.roleRepo.delete({ where: { id } });
  }
}
