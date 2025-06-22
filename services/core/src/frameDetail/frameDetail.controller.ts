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
  Req,
  UseGuards,
} from '@nestjs/common';
import { FrameDetailService } from './frameDetail.service';
import { Prisma } from '@prisma/client';
import { checkNumberHelper } from 'src/utils/convert-helper';
import { AuthGuard } from 'src/auth/auth.guard';

@Controller('frame-detail')
@UseGuards(AuthGuard)
export class FrameDetailController {
  constructor(private readonly frameService: FrameDetailService) {}

  @Post('createMany/:frameId')
  createMany(
    @Param('frameId') frameId: string,
    @Body() billId: { billId: string; cusIdMembersoft: string }[],
    @Req() req,
  ) {
    const userId = req.user.userId;
    return this.frameService.createMany(frameId, billId, userId);
  }

  @Post()
  create(@Body() createRoleDto: Prisma.FrameDetailCreateInput) {
    return this.frameService.create(createRoleDto);
  }

  @Get()
  findAll(
    @Query('query') query,
    @Query('take') take: number,
    @Query('skip') skip: number,
  ) {
    return this.frameService.findAll(
      query,
      checkNumberHelper(+skip, 0),
      checkNumberHelper(+take, 10),
    );
  }

  @Get('/frame/:frameId')
  findByFrameId(@Param('frameId') frameId: string) {
    return this.frameService.findByFrameId(frameId);
  }

  @Get(':fdId')
  findByFrameDetailId(@Param('fdId') fdId: string) {
    return this.frameService.findByFrameDetailId(fdId);
  }

  @Patch('/level')
  updateLevel(@Body() updateRoleDto: { id: number; level: number }[]) {
    return this.frameService.updateLevel(updateRoleDto);
  }

  @Patch(':fdId')
  update(
    @Param('fdId') fdId: string,
    @Body() updateRoleDto: Prisma.FrameDetailUpdateInput,
  ) {
    return this.frameService.update(fdId, updateRoleDto);
  }

  @Patch(':frameId/:cusIdMembersoft')
  updateListCheck(
    @Param('frameId') frameId: string,
    @Param('cusIdMembersoft') cusIdMembersoft: string,
    @Body() updateRoleDto: Prisma.FrameDetailUpdateInput,
  ) {
    return this.frameService.updateListCheck(
      frameId,
      cusIdMembersoft,
      updateRoleDto,
    );
  }

    @Patch('read-check/:frameId/:cusIdMembersoft')
  updateReadCheck(
    @Param('frameId') frameId: string,
    @Param('cusIdMembersoft') cusIdMembersoft: string,
    @Body() updateRoleDto: Prisma.FrameDetailUpdateInput,
  ) {
    return this.frameService.updateReadCheck(
      frameId,
      cusIdMembersoft,
      updateRoleDto,
    );
  }

  @Delete(':fdId')
  remove(@Param('fdId') fdId: string) {
    return this.frameService.remove(fdId);
  }
}
