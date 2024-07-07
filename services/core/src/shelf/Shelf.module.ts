import { Module } from '@nestjs/common';
import { ShelfService } from './Shelf.service';
import { ShelfController } from './Shelf.controller';
import { PrismaService } from 'src/prisma/prisma.service';
import { ShelfRepo } from './Shelf.repo';

@Module({
  controllers: [ShelfController],
  providers: [ShelfService, ShelfRepo, PrismaService],
  exports: [ShelfService],
})
export class ShelfModule {}
