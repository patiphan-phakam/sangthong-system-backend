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
    return this.roleRepo.findMany({ orderBy: { id: 'asc' } });
  }

  findOne(roleId: string) {
    return this.roleRepo.findFrist({
      where: { roleId: roleId },
      select: {
        roleId: true,
        roleName: true,
        description: true,
        parentRoleId: true,
        roleMapModule: {
          select: { moduleId: true },
        },
      },
      orderBy: { id: 'asc' },
    });
  }

  update(roleId: string, updateRoleDto: UpdateRoleDto) {
    const moduleId = updateRoleDto.moduleId.map((item: string) => ({
      moduleId: item,
    }));
    delete updateRoleDto.moduleId;
    return this.roleRepo.update({
      where: { roleId: roleId },
      data: {
        ...updateRoleDto,
        roleMapModule: {
          set: [],
          createMany: {
            data: moduleId,
          },
        },
      },
    });
  }

  remove(id: number) {
    return this.roleRepo.delete({ where: { id } });
  }
}
