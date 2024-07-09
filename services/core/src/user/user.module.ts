import { Module } from '@nestjs/common';
import { UserController } from './user.controller';
import { UserService } from './user.service';
import { UserRepo } from './user.repo';
import { PrismaService } from 'src/prisma/prisma.service';
import { JwtService } from '@nestjs/jwt';
import { AccessService } from 'src/access/access.service';
import { AccessModule } from 'src/access/access.module';
import { UserMapRole } from 'src/role/user-map-role.repo';

@Module({
  controllers: [UserController],
  providers: [UserService, UserRepo, PrismaService,UserMapRole,JwtService,AccessService],
  exports: [UserService],
})
export class UserModule {}
