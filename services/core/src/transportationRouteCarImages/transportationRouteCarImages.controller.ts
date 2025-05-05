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
import { TransportationRouteCarImagesService } from './transportationRouteCarImages.service';
import { Prisma } from '@prisma/client';
import { checkNumberHelper } from 'src/utils/convert-helper';
import { AuthGuard } from 'src/auth/auth.guard';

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
}
