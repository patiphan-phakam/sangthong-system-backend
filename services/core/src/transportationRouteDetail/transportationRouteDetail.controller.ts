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
} from '@nestjs/common';
import { TransportationRouteDetailService } from './transportationRouteDetail.service';
import { Prisma } from '@prisma/client';
import { checkNumberHelper } from 'src/utils/convert-helper';
import { AuthGuard } from 'src/auth/auth.guard';

@Controller('transportation-route-detail')
@UseGuards(AuthGuard)
export class TransportationRouteDetailController {
  constructor(
    private readonly transportationRouteDetailService: TransportationRouteDetailService,
  ) {}

  @Post()
  create(
    @Body('data')
    createRoleDto: Prisma.TransportationRouteDetailCreateManyInput,
    @Req() req: any,
  ) {
    // const userId = req.user.userId;
    return this.transportationRouteDetailService.create(createRoleDto);
  }

  @Post('many')
  createMany(
    @Body('data')
    createRoleDto: Prisma.TransportationRouteDetailCreateManyInput[],
    @Req() req: any,
  ) {
    // const userId = req.user.userId;
    return this.transportationRouteDetailService.createMany(createRoleDto);
  }

  @Get()
  findAll(
    @Query('query') query,
    @Query('take') take: number,
    @Query('skip') skip: number,
  ) {
    return this.transportationRouteDetailService.findAll(
      query,
      checkNumberHelper(+skip, 0),
      checkNumberHelper(+take, 10),
    );
  }

  @Get('findListCheckDetailById/:id')
  findListCheckDetailById(
    @Param('id') id,
    @Query('take') take: number,
    @Query('skip') skip: number,
    @Query('checkType') checkType: string,
  ) {
    return this.transportationRouteDetailService.findListCheckDetailById(
      id,
      checkNumberHelper(+skip, 0),
      checkNumberHelper(+take, 10),
      checkType,
    );
  }

  @Get('findCusByMembersoft/:cusIdMembersoft/:frameId')
  findCusByMembersoft(
    @Param('cusIdMembersoft') cusIdMembersoft: string,
    @Param('frameId') frameId: string,
  ) {
    return this.transportationRouteDetailService.findCusByMembersoft(
      cusIdMembersoft,
      frameId,
    );
  }

  @Get('find-store-list-check-by-id/:id')
  findStoreListCheckDetailById(@Param('id') id) {
    return this.transportationRouteDetailService.findStoreListCheckDetailById(
      id,
    );
  }

  @Patch(':trdId')
  update(
    @Param('trdId') trdId: string,
    @Body() updateRoleDto: Prisma.TransportationRouteDetailUpdateInput,
  ) {
    return this.transportationRouteDetailService.update(trdId, updateRoleDto);
  }

  @Delete(':trdId')
  remove(@Param('trdId') trdId: string) {
    return this.transportationRouteDetailService.remove(trdId);
  }
}
