import { Injectable } from '@nestjs/common';
import { Prisma, PrismaClient } from '@prisma/client';
import { RoleRepo } from 'src/role/role.repo';
import { UserMapRole } from 'src/role/user-map-role.repo';
import { UserRepo } from 'src/user/user.repo';
const prisma = new PrismaClient();

@Injectable()
export class AccessService {
  constructor(private userRepo: UserRepo, private userMapRole: UserMapRole) {}

  async getUserId(userId: string) {
    const user = (await this.userRepo.findFirst({
      where: { userId: userId },
      select: {
        userMapRole: {
          select: { roleId: true },
        },
      },
    })) as any;
    if (user.userMapRole.length === 0) return [];
    const sql = `WITH RECURSIVE role_hierarchy AS (
      SELECT
          role_id,
          role_name,
          "parentRoleId"
      FROM role
      WHERE role_id = '${user.userMapRole[0].roleId}'
      
      UNION ALL
      
      SELECT
          r.role_id,
          r.role_name,
          r."parentRoleId"
      FROM role r
      INNER JOIN role_hierarchy rh ON r."parentRoleId" = rh.role_id
  )
  SELECT
      role_id,
      role_name,
      "parentRoleId"
  FROM role_hierarchy`;

    const roles = (await prisma.$queryRaw(Prisma.raw(sql))) as {
      role_id: string;
      role_name: string;
      parentRoleId: string;
    }[];

    const userIds = await this.userMapRole.findMany({
      where: {
        roleId: {
          in: roles.map(
            (item: {
              role_id: string;
              role_name: string;
              parentRoleId: string;
            }) => item.role_id,
          ),
        },
      },
      select: {
        userId: true,
      },
    });
    return userIds.length > 0 ? userIds.map((item) => item.userId) : [];
  }
}
