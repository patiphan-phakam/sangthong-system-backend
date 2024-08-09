import { Module } from '@nestjs/common';
import { PublicController } from './public.controller';
import { UserRepo } from 'src/user/user.repo';
import { PrismaService } from 'src/prisma/prisma.service';

@Module({
  controllers: [PublicController],
  providers: [PrismaService, UserRepo],
})
export class PublicModule {}
