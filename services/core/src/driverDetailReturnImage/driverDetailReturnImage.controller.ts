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
import { DriverDetailReturnImageService } from './driverDetailReturnImage.service';
import { Prisma } from '@prisma/client';
import { checkNumberHelper } from 'src/utils/convert-helper';
import { AuthGuard } from 'src/auth/auth.guard';

@Controller('driver-detail-return-image')
@UseGuards(AuthGuard)
export class DriverDetailReturnImageController {
  constructor(private readonly driverService: DriverDetailReturnImageService) {}

  @Post()
  create(
    @Body() createRoleDto: Prisma.DriverDetailReturnImageCreateInput,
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

  @Get(':ddriId')
  findByDriverDetailReturnImageId(@Param('ddriId') ddriId: string) {
    return this.driverService.findByDriverDetailReturnImageId(ddriId);
  }

  @Get('/bill/:billId')
  findByBillId(@Param('billId') billId: string) {
    return this.driverService.findByBillId(billId);
  }

  @Patch(':ddriId')
  update(
    @Param('ddriId') ddriId: string,
    @Body() updateRoleDto: Prisma.DriverDetailReturnImageUpdateInput,
  ) {
    return this.driverService.update(ddriId, updateRoleDto);
  }

  @Delete(':ddriId')
  remove(@Param('ddriId') ddriId: string) {
    return this.driverService.remove(ddriId);
  }
}
