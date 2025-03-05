import {
  Body,
  Controller,
  Delete,
  Get,
  Logger,
  NotFoundException,
  Param,
  Patch,
  Post,
  Put,
  Query,
  Req,
  Res,
  UploadedFiles,
  UseGuards,
  UseInterceptors,
} from '@nestjs/common';
import { UserService } from './user.service';
import { Prisma } from '@prisma/client';
import { extname, join } from 'path';
import { diskStorage } from 'multer';
import { v4 as uuidv4 } from 'uuid';
import { Response } from 'express';
import * as fs from 'fs';
import config from '../config';
import { FilesInterceptor } from '@nestjs/platform-express';
import { AuthGuard } from 'src/auth/auth.guard';
import { checkNumberHelper, getImageType } from 'src/utils/convert-helper';
import { debug } from 'console';

const pathMountDirUpload = config().pathMountDirUpload;

@Controller('user')
export class UserController {
  constructor(private readonly userService: UserService) {}

  private logger = new Logger('User Controller');

  @Get()
  @UseGuards(AuthGuard)
  async findAll(
    @Query('query') query,
    @Query('skip') skip: number,
    @Query('take') take: number,
    @Req() req,
  ) {
    return await this.userService.findAll(
      query,
      checkNumberHelper(+skip, 0),
      checkNumberHelper(+take, 10),
    );
  }

  @Get('options')
  @UseGuards(AuthGuard)
  findCarOptions() {
    return this.userService.findUserOptions();
  }

  @Get(':userId')
  @UseGuards(AuthGuard)
  async findByUserId(@Param() params) {
    const userId = params.userId;
    const data = await this.userService.findByUserId(userId);
    if (!data) throw new NotFoundException('Not found user');
    return data;
  }

  @Get('/detail/:userId')
  @UseGuards(AuthGuard)
  async findDetailByUserId(@Param() params) {
    const userId = params.userId;
    return await this.userService.findDetailByUserId(userId);
  }

  @Get('/roleByUserId/:userId')
  @UseGuards(AuthGuard)
  async findRoleByUserId(@Param() params) {
    const userId = params.userId;
    return await this.userService.findRoleByUserId(userId);
  }

  @Post()
  @UseGuards(AuthGuard)
  async create(@Body() data: Prisma.UserCreateInput) {
    await this.userService.create(data);
  }

  @Patch(':userId')
  @UseGuards(AuthGuard)
  async update(
    @Param('userId') userId: string,
    @Body() form: Prisma.UserUpdateInput,
  ) {
    return await this.userService.update(userId, form);
  }

  @Patch(':userId/assignrole')
  @UseGuards(AuthGuard)
  async assignRole(
    @Param('userId') userId: string,
    @Body('roleId') roleId: string,
  ) {
    return await this.userService.assignRole(userId, roleId);
  }

  @Delete(':userId')
  async delete(@Param() params) {
    const userId = params.userId;
    return await this.userService.delete(userId);
  }

  @Get('/upload-image/:userid')
  async findUserImage( @Res() res: Response ,@Param('userid') userid) {
    const { image } = await this.userService.findByUserId(userid);
     const imagePath = join(
          `${pathMountDirUpload}/users-image`,
          `${image}`,
        );
       debug(imagePath);
        if (fs.existsSync(imagePath)) {
          const fileStream = fs.createReadStream(imagePath);
          const ext = extname(image).toLowerCase();
          const contentType = getImageType(ext);
          res.setHeader('Content-Type', contentType);
          fileStream.pipe(res);
        } else {
          res.status(404).send('Image not found');
        }
  }

  @Post('/upload-image/:userId')
  @UseGuards(AuthGuard)
  @UseInterceptors(
    FilesInterceptor('files', 1, {
      storage: diskStorage({
        destination: `${pathMountDirUpload}/users-image`,
        filename: (req, file, callback) => {
          const fileCode = `${uuidv4()}`;
          const fileType = extname(file.originalname);
          callback(null, `${fileCode}${fileType}`);
        },
      }),
    }),
  )
  async uploadImage(
    @Param('userId') userId: string,
    @UploadedFiles() files: Express.Multer.File[],
  ) {
    const { image } = await this.userService.findByUserId(userId);
    const imagePath = join(`${pathMountDirUpload}/users-image`, `${image}`);
    if (image !== null) {
      fs.unlink(imagePath, (err) => {
        return err;
      });
      await this.userService.update(userId, { image: null });
    }
    Logger.debug(files[0].filename);
    return this.userService.update(userId, { image: files[0].filename });
  }
}
