import { PartialType } from '@nestjs/mapped-types';
import { CreateTransportActionDashboardDto } from './create-transport-action-dashboard.dto';

export class UpdateTransportActionDashboardDto extends PartialType(CreateTransportActionDashboardDto) {}
