import {
  Controller,
  Get,
  Post,
  Body,
  Patch,
  Param,
  Delete,
  Query,
  Req,
  UseGuards,
  NotFoundException,
  UploadedFiles,
  UseInterceptors,
} from '@nestjs/common';
import { TransportationRouteCarImagesService } from './transportationRouteCarImages.service';
import { Prisma } from '@prisma/client';
import { checkNumberHelper } from 'src/utils/convert-helper';
import { AuthGuard } from 'src/auth/auth.guard';
import { diskStorage } from 'multer';
import { FilesInterceptor } from '@nestjs/platform-express';
import config from 'src/config';
import { v4 as uuidv4 } from 'uuid';
import { extname } from 'path';
const pathMountDirUpload = config().pathMountDirUpload;

@Controller('transportation-route-car-images')
@UseGuards(AuthGuard)
export class TransportationRouteCarImagesController {
  constructor(
    private readonly transportationRouteCarImagesService: TransportationRouteCarImagesService,
  ) {}

  @Post()
  create(
    @Body() createRoleDto: Prisma.TransportationRouteCarImagesCreateManyInput,
    @Req() req: any,
  ) {
    // const userId = req.user.userId;
    return this.transportationRouteCarImagesService.create(createRoleDto);
  }

  @Get()
  findAll(
    @Query('query') query,
    @Query('take') take: number,
    @Query('skip') skip: number,
  ) {
    return this.transportationRouteCarImagesService.findAll(
      query,
      checkNumberHelper(+skip, 0),
      checkNumberHelper(+take, 10),
    );
  }

  @Patch(':trdId')
  update(
    @Param('trdId') trdId: string,
    @Body() updateRoleDto: Prisma.TransportationRouteCarImagesUpdateInput,
  ) {
    return this.transportationRouteCarImagesService.update(
      trdId,
      updateRoleDto,
    );
  }

  @Delete(':trdId')
  remove(@Param('trdId') trdId: string) {
    return this.transportationRouteCarImagesService.remove(trdId);
  }

  @Post('/upload/:trId')
  @UseInterceptors(
    FilesInterceptor('file', 1, {
      storage: diskStorage({
        destination: `${pathMountDirUpload}/transport-route-images`,
        filename: (req, file, callback) => {
          const fileCode = `${uuidv4()}`;
          const fileType = extname(file.originalname);
          callback(null, `${fileCode}${fileType}`);
        },
      }),
    }),
  )
  async uploadImage(
    @Param('trId') trId: string,
    @UploadedFiles() file: Express.Multer.File,
    @Body() body: any,
  ) {
    if (file[0]) {
      const image = file[0].filename;
      return this.transportationRouteCarImagesService.create({
        trId: trId,
        image,
        carId: '',
      });
    } else {
      throw new NotFoundException('No files found');
    }
  }
}
