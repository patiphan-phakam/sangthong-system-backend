import {
  Controller,
  Get,
  Post,
  Body,
  Patch,
  Param,
  Delete,
  Query,
  Logger,
  UploadedFiles,
  UseInterceptors,
} from '@nestjs/common';
import { BillCheckImagesService } from './BillCheckImage.service';
import { Prisma } from '@prisma/client';
import { checkNumberHelper } from 'src/utils/convert-helper';
import { FilesInterceptor } from '@nestjs/platform-express';
import { diskStorage } from 'multer';
import { extname, join } from 'path';
import { v4 as uuidv4 } from 'uuid';
import config from '../config';

const pathMountDirUploadBill = config().pathMountDirUploadBill;

@Controller('bill-check-images')
export class BillCheckImagesController {
  constructor(
    private readonly billCheckDetailService: BillCheckImagesService,
  ) {}

  @Post()
  create(@Body() createRoleDto: Prisma.BillCheckImagesCreateInput) {
    return this.billCheckDetailService.create(createRoleDto);
  }

  @Post('/upload/:billCheckId')
  @UseInterceptors(
    FilesInterceptor('files', 1, {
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
  async uploadImage(
    @Param('billCheckId') billCheckId: string,
    @UploadedFiles() files: Express.Multer.File[],
  ) {
    console.log('🚀 ~ BillCheckImagesController ~ billCheckId:', billCheckId);
    console.log('🚀 ~ BillCheckImagesController ~ files:', files);
    // const result = await this.billCheckDetailService.findByBillCheckId(
    //   billCheckId,
    // );
    return files;
  }

  @Get()
  findAll(
    @Query('query') query,
    @Query('take') take: number,
    @Query('skip') skip: number,
  ) {
    return this.billCheckDetailService.findAll(
      query,
      checkNumberHelper(+skip, 0),
      checkNumberHelper(+take, 10),
    );
  }

  @Get(':bpiId')
  findByBillCheckImagesId(@Param('bpiId') bpiId: string) {
    return this.billCheckDetailService.findByBillCheckImagesId(bpiId);
  }

  @Get('/bill/:billCheckId')
  findByBillId(@Param('billCheckId') billCheckId: string) {
    return this.billCheckDetailService.findByBillCheckId(billCheckId);
  }

  @Patch(':bpiId')
  update(
    @Param('bpiId') bpiId: string,
    @Body() updateRoleDto: Prisma.BillCheckImagesUpdateInput,
  ) {
    return this.billCheckDetailService.update(bpiId, updateRoleDto);
  }

  @Delete(':bpiId')
  remove(@Param('bpiId') bpiId: string) {
    return this.billCheckDetailService.remove(bpiId);
  }
}
