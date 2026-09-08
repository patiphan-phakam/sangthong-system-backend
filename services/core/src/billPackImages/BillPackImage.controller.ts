import {
  Controller,
  Get,
  Post,
  Body,
  Patch,
  Param,
  Delete,
  Query,
  UploadedFiles,
  UseInterceptors,
  UseGuards,
  Req,
} from '@nestjs/common';
import { BillPackImagesService } from './BillPackImage.service';
import { Prisma } from '@prisma/client';
import { checkNumberHelper } from 'src/utils/convert-helper';
import { FilesInterceptor } from '@nestjs/platform-express';
import { diskStorage } from 'multer';
import { extname } from 'path';
import { v4 as uuidv4 } from 'uuid';
import config from '../config';
import { AuthGuard } from 'src/auth/auth.guard';

const pathMountDirUploadBill = config().pathMountDirUploadBill;

@Controller('bill-pack-images')
export class BillPackImagesController {
  constructor(private readonly billPackImagesService: BillPackImagesService) {}

  @Post('/upload/:billCheckId')
  @UseGuards(AuthGuard)
  @UseInterceptors(
    FilesInterceptor('file', 1, {
      storage: diskStorage({
        destination: `${pathMountDirUploadBill}/pack`,
        filename: (req, file, callback) => {
          const fileCode = `${uuidv4()}`;
          const fileType = extname(file.originalname);
          callback(null, `${fileCode}${fileType}`);
        },
      }),
    }),
  )
  async uploadImage(
    @Param('billCheckId') billCheckId: string,
    @UploadedFiles() file: Express.Multer.File,
    @Req() req: any,
  ) {
    const userId = req.user.userId;
    const username = req.user.username;
    return this.billPackImagesService.create(
      billCheckId,
      file,
      userId,
      username,
    );
  }

  @Get()
  findAll(
    @Query('query') query,
    @Query('take') take: number,
    @Query('skip') skip: number,
  ) {
    return this.billPackImagesService.findAll(
      query,
      checkNumberHelper(+skip, 0),
      checkNumberHelper(+take, 10),
    );
  }

  @Get(':bpiId')
  findByBillPackImagesId(@Param('bpiId') bpiId: string) {
    return this.billPackImagesService.findByBillPackImagesId(bpiId);
  }

  @Get('/bill/:billPackId')
  findByBillId(@Param('billPackId') billPackId: string) {
    return this.billPackImagesService.findByBillId(billPackId);
  }
  @Get('/driver-detail/:frameid/:cusidmembersoft')
  findFormDriverId(
    @Param('frameid') frameid: string,
    @Param('cusidmembersoft') cusIdMemberSoft: string,
  ) {
    return this.billPackImagesService.findFormDriverId(
      cusIdMemberSoft,
      frameid,
    );
  }
  @Patch(':bpiId')
  update(
    @Param('bpiId') bpiId: string,
    @Body() updateRoleDto: Prisma.BillPackImagesUpdateInput,
  ) {
    return this.billPackImagesService.update(bpiId, updateRoleDto);
  }

  @Delete(':bpiId')
  @UseGuards(AuthGuard)
  remove(@Param('bpiId') bpiId: string, @Req() req: any) {
    const userId = req.user.userId;
    const username = req.user.username;
    return this.billPackImagesService.remove(bpiId, userId, username);
  }
}
