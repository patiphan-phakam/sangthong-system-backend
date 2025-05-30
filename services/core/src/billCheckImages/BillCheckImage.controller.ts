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
} from '@nestjs/common';
import { BillCheckImagesService } from './BillCheckImage.service';
import { Prisma } from '@prisma/client';
import { checkNumberHelper } from 'src/utils/convert-helper';
import { FilesInterceptor } from '@nestjs/platform-express';
import { diskStorage } from 'multer';
import { extname, join } from 'path';
import { v4 as uuidv4 } from 'uuid';
import config from '../config';
import { AuthGuard } from 'src/auth/auth.guard';

const pathMountDirUploadBill = config().pathMountDirUploadBill;

@Controller('bill-check-images')
export class BillCheckImagesController {
  constructor(
    private readonly billCheckImagesService: BillCheckImagesService,
  ) {}

  @Post('/upload/:billCheckId')
  @UseInterceptors(
    FilesInterceptor('file', 1, {
      storage: diskStorage({
        destination: `${pathMountDirUploadBill}/check`,
        filename: (req, file, callback) => {
          const fileCode = `${uuidv4()}`;
          const fileType = extname(file.originalname);
          callback(null, `${fileCode}${fileType}`);
        },
      }),
    }),
  )
  @UseGuards(AuthGuard)
  async uploadImage(
    @Param('billCheckId') billCheckId: string,
    @UploadedFiles() file: Express.Multer.File,
    @Req() req: any,
  ) {
    const userId = req.user.userId;
    const username = req.user.username;
    return this.billCheckImagesService.create(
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
    return this.billCheckImagesService.findAll(
      query,
      checkNumberHelper(+skip, 0),
      checkNumberHelper(+take, 10),
    );
  }

  @Get(':bpiId')
  findByBillCheckImagesId(@Param('bpiId') bpiId: string) {
    return this.billCheckImagesService.findByBillCheckImagesId(bpiId);
  }

  @Get('/bill/:billCheckId')
  findByBillId(@Param('billCheckId') billCheckId: string) {
    return this.billCheckImagesService.findByBillCheckId(billCheckId);
  }

  @Get('/driver-detail/:frameid/:cusidmembersoft')
  findFormDriverId(
    @Param('frameid') frameid: string,
    @Param('cusidmembersoft') cusIdMemberSoft: string,
  ) {
    return this.billCheckImagesService.findFormDriverId(
      cusIdMemberSoft,
      frameid,
    );
  }

  @Patch(':bpiId')
  update(
    @Param('bpiId') bpiId: string,
    @Body() updateRoleDto: Prisma.BillCheckImagesUpdateInput,
  ) {
    return this.billCheckImagesService.update(bpiId, updateRoleDto);
  }

  @Delete(':bpiId')
  @UseGuards(AuthGuard)
  remove(@Param('bpiId') bpiId: string, @Req() req: any) {
    const userId = req.user.userId;
    const username = req.user.username;
    return this.billCheckImagesService.remove(bpiId, userId, username);
  }
}
