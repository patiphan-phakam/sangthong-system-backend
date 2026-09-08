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
  UploadedFiles,
  UseInterceptors,
  Req,
  NotFoundException,
} from '@nestjs/common';
import { DriverDetailService } from './driverDetail.service';
import { Prisma } from '@prisma/client';
import { checkNumberHelper } from 'src/utils/convert-helper';
import { AuthGuard } from 'src/auth/auth.guard';
import { FilesInterceptor } from '@nestjs/platform-express';
import { diskStorage } from 'multer';
import config from 'src/config';
const pathMountDirUpload = config().pathMountDirUpload;
import { v4 as uuidv4 } from 'uuid';
import { extname } from 'path';
@Controller('driver-detail')
@UseGuards(AuthGuard)
export class DriverDetailController {
  constructor(private readonly driverService: DriverDetailService) {}

  @Post()
  create(
    @Body() createRoleDto: Prisma.DriverDetailCreateInput,
    @Req() req: any,
  ) {
    return this.driverService.create(createRoleDto);
  }
  @Post('many')
  createMany(
    @Body() createRoleDto: Prisma.DriverDetailCreateManyInput,
    @Req() req: any,
  ) {
    return this.driverService.createMany(createRoleDto);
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

  @Get('/bill/:billId')
  findByBillId(@Param('billId') billId: string) {
    return this.driverService.findByBillId(billId);
  }
  @Get('/tr/:trid')
  findByTrId(@Param('trid') trid: string) {
    return this.driverService.findByTrId(trid);
  }
  @Get(':driverId')
  findByDriverDetailId(@Param('driverId') driverId: string) {
    return this.driverService.findByDriverDetailId(driverId);
  }
  @Patch(':driverId')
  update(
    @Param('driverId') driverId: string,
    @Body() updateRoleDto: Prisma.DriverDetailUpdateInput,
  ) {
    console.log(updateRoleDto);
    return this.driverService.update(driverId, updateRoleDto);
  }

  @Delete(':driverId')
  remove(@Param('driverId') driverId: string) {
    return this.driverService.remove(driverId);
  }
  @Post('/upload-signature/:driverDetailId')
  @UseInterceptors(
    FilesInterceptor('file', 1, {
      storage: diskStorage({
        destination: `${pathMountDirUpload}/driver-detail-signature`,
        filename: (req, file, callback) => {
          const fileCode = `${uuidv4()}`;
          const fileType = extname(file.originalname);
          callback(null, `${fileCode}${fileType}`);
        },
      }),
    }),
  )
  async uploadSignatureImage(
    @Param('driverDetailId') driverDetailId: string,
    @UploadedFiles() file: Express.Multer.File,
    @Body() body: any,
  ) {
    console.log(file);
    if (file[0]) {
      const image = file[0].filename;
      return this.driverService.update(driverDetailId, {
        signatureImage: image,
      });
    } else {
      throw new NotFoundException('No files found');
    }
  }
}
