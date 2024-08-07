import {
  Controller,
  Get,
  Post,
  Body,
  Patch,
  Param,
  Delete,
  Query,
} from '@nestjs/common';
import { BillPackImagesService } from './BillPackImage.service';
import { Prisma } from '@prisma/client';
import { checkNumberHelper } from 'src/utils/convert-helper';

@Controller('bill-pack-images')
export class BillPackImagesController {
  constructor(private readonly billPackDetailService: BillPackImagesService) {}

  @Post()
  create(@Body() createRoleDto: Prisma.BillPackImagesCreateInput) {
    return this.billPackDetailService.create(createRoleDto);
  }

  @Get()
  findAll(
    @Query('query') query,
    @Query('take') take: number,
    @Query('skip') skip: number,
  ) {
    return this.billPackDetailService.findAll(
      query,
      checkNumberHelper(+skip, 0),
      checkNumberHelper(+take, 10),
    );
  }

  @Get(':bpiId')
  findByBillPackImagesId(@Param('bpiId') bpiId: string) {
    return this.billPackDetailService.findByBillPackImagesId(bpiId);
  }

  @Get('/bill/:billPackId')
  findByBillId(@Param('billPackId') billPackId: string) {
    return this.billPackDetailService.findByBillId(billPackId);
  }

  @Patch(':bpiId')
  update(
    @Param('bpiId') bpiId: string,
    @Body() updateRoleDto: Prisma.BillPackImagesUpdateInput,
  ) {
    return this.billPackDetailService.update(bpiId, updateRoleDto);
  }

  @Delete(':bpiId')
  remove(@Param('bpiId') bpiId: string) {
    return this.billPackDetailService.remove(bpiId);
  }
}
