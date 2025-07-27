import { PartialType } from '@nestjs/mapped-types';
import { CreateTransportDashboardDto } from './create-transport-dashboard.dto';

export class UpdateTransportDashboardDto extends PartialType(CreateTransportDashboardDto) {}
