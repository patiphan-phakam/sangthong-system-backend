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
} from '@nestjs/common';
import { UserService } from './user.service';
import { Prisma } from '@prisma/client';

@Controller('user')
export class UserController {
  constructor(private readonly userService: UserService) {}

  private logger = new Logger('User Controller');

  @Get()
  async findAll(
    @Query('query') query,
    @Query('skip') skip,
    @Query('take') take,
  ) {
    return await this.userService.findAll(
      query,
      Number(skip) ?? 0,
      Number(take) ?? 10,
    );
  }

  @Get(':userId')
  async findByUserId(@Param() params) {
    const userId = params.userId;
    const data = await this.userService.findByUserId(userId);
    if (!data) throw new NotFoundException('Not found user');
    return data;
  }
  @Get('/detail/:userId')
  async findDetailByUserId(@Param() params) {
    const userId = params.userId;
    return await this.userService.findDetailByUserId(userId);
  }

  @Post()
  async create(@Body() data) {
    await this.userService.create(data);
  }
  @Patch(':userId')
  async update(
    @Param('userId') userId: string,
    @Body() form: Prisma.UserUpdateInput,
  ) {
    return await this.userService.update(userId, form);
  }
  @Delete(':userId')
  async delete(@Param() params) {
    const userId = params.userId;
    return await this.userService.delete(userId);
  }
}
