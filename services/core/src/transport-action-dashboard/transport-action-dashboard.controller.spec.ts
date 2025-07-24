import { Test, TestingModule } from '@nestjs/testing';
import { TransportActionDashboardController } from './transport-action-dashboard.controller';
import { TransportActionDashboardService } from './transport-action-dashboard.service';

describe('TransportActionDashboardController', () => {
  let controller: TransportActionDashboardController;

  beforeEach(async () => {
    const module: TestingModule = await Test.createTestingModule({
      controllers: [TransportActionDashboardController],
      providers: [TransportActionDashboardService],
    }).compile();

    controller = module.get<TransportActionDashboardController>(TransportActionDashboardController);
  });

  it('should be defined', () => {
    expect(controller).toBeDefined();
  });
});
