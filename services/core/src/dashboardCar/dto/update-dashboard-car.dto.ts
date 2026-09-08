import { PartialType } from '@nestjs/mapped-types';
import { CreateDashboardCarDto } from './create-dashboard-car.dto';

export class UpdateDashboardCarDto extends PartialType(CreateDashboardCarDto) {}
