import { Module } from '@nestjs/common';
import { TransportLogService } from './TransportLog.service';
import { TransportLogController } from './TransportLog.controller';
import { PrismaService } from 'src/prisma/prisma.service';
import { TransportLogRepo } from './TransportLog.repo';
import { JwtService } from '@nestjs/jwt';

@Module({
  controllers: [TransportLogController],
  providers: [TransportLogService, JwtService, TransportLogRepo, PrismaService],
  exports: [TransportLogService],
})
export class TransportLogModule {}
