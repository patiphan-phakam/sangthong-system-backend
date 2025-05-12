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
import { DriverDetailPaymentImageService } from './driverDetailPaymentImage.service';
import { Prisma } from '@prisma/client';
import { checkNumberHelper } from 'src/utils/convert-helper';
import { AuthGuard } from 'src/auth/auth.guard';

@Controller('driver-detail-payment-image')
@UseGuards(AuthGuard)
export class DriverDetailPaymentImageController {
  constructor(
    private readonly driverService: DriverDetailPaymentImageService,
  ) {}

  @Post()
  create(
    @Body() createRoleDto: Prisma.DriverDetailPaymentImageCreateInput,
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

  @Get(':ddpiId')
  findByDriverDetailPaymentImageId(@Param('ddpiId') ddpiId: string) {
    return this.driverService.findByDriverDetailPaymentImageId(ddpiId);
  }

  @Get('/bill/:billId')
  findByBillId(@Param('billId') billId: string) {
    return this.driverService.findByBillId(billId);
  }

  @Patch(':ddpiId')
  update(
    @Param('ddpiId') ddpiId: string,
    @Body() updateRoleDto: Prisma.DriverDetailPaymentImageUpdateInput,
  ) {
    return this.driverService.update(ddpiId, updateRoleDto);
  }

  @Delete(':ddpiId')
  remove(@Param('ddpiId') ddpiId: string) {
    return this.driverService.remove(ddpiId);
  }
}
