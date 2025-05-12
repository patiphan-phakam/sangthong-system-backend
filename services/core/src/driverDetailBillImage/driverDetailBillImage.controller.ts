import {
  Controller,
  Get,
  Post,
  Body,
  Patch,
  Param,
  Delete,
  Query,
  UseGuards,
  Req,
} from '@nestjs/common';
import { DriverDetailBillImageService } from './driverDetailBillImage.service';
import { Prisma } from '@prisma/client';
import { checkNumberHelper } from 'src/utils/convert-helper';
import { AuthGuard } from 'src/auth/auth.guard';

@Controller('driver-detail-bill-image')
@UseGuards(AuthGuard)
export class DriverDetailBillImageController {
  constructor(private readonly driverService: DriverDetailBillImageService) {}

  @Post()
  create(
    @Body() createRoleDto: Prisma.DriverDetailBillImageCreateInput,
    @Req() req: any,
  ) {
    return this.driverService.create(createRoleDto);
  }

  @Get()
  findAll(
    @Query('query') query,
    @Query('take') take: number,
    @Query('skip') skip: number,
  ) {
    return this.driverService.findAll(
      query,
      checkNumberHelper(+skip, 0),
      checkNumberHelper(+take, 10),
    );
  }

  @Get(':ddbiId')
  findByDriverDetailBillImageId(@Param('ddbiId') ddbiId: string) {
    return this.driverService.findByDriverDetailBillImageId(ddbiId);
  }

  @Get('/bill/:billId')
  findByBillId(@Param('billId') billId: string) {
    return this.driverService.findByBillId(billId);
  }

  @Patch(':ddbiId')
  update(
    @Param('ddbiId') ddbiId: string,
    @Body() updateRoleDto: Prisma.DriverDetailBillImageUpdateInput,
  ) {
    return this.driverService.update(ddbiId, updateRoleDto);
  }

  @Delete(':ddbiId')
  remove(@Param('ddbiId') ddbiId: string) {
    return this.driverService.remove(ddbiId);
  }
}
