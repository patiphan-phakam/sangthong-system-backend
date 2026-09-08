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
  NotFoundException,
  UploadedFiles,
  UseInterceptors,
} from '@nestjs/common';
import { DriverDetailPaymentImageService } from './driverDetailPaymentImage.service';
import { Prisma } from '@prisma/client';
import { checkNumberHelper } from 'src/utils/convert-helper';
import { AuthGuard } from 'src/auth/auth.guard';
import { FilesInterceptor } from '@nestjs/platform-express';
import { diskStorage } from 'multer';
import { extname } from 'path';
import { v4 as uuidv4 } from 'uuid';
import config from 'src/config';

const pathMountDirUpload = config().pathMountDirUpload;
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

  @Post('/upload/:driverDetailId')
  @UseInterceptors(
    FilesInterceptor('file', 1, {
      storage: diskStorage({
        destination: `${pathMountDirUpload}/driver-detail-payment-images`,
        filename: (req, file, callback) => {
          const fileCode = `${uuidv4()}`;
          const fileType = extname(file.originalname);
          callback(null, `${fileCode}${fileType}`);
        },
      }),
    }),
  )
  async uploadImage(
    @Param('driverDetailId') driverDetailId: string,
    @UploadedFiles() file: Express.Multer.File,
    @Body() body: any,
  ) {
    console.log(body);
    if (file[0]) {
      const image = file[0].filename;
      return this.driverService.create({
        driverDetail: { connect: { driverDetailId: driverDetailId } },
        billId: body.billId,
        image,
      });
    } else {
      throw new NotFoundException('No files found');
    }
  }
}
