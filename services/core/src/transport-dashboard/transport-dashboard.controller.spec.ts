import { Test, TestingModule } from '@nestjs/testing';
import { TransportDashboardController } from './transport-dashboard.controller';
import { TransportDashboardService } from './transport-dashboard.service';

describe('TransportDashboardController', () => {
  let controller: TransportDashboardController;

  beforeEach(async () => {
    const module: TestingModule = await Test.createTestingModule({
      controllers: [TransportDashboardController],
      providers: [TransportDashboardService],
    }).compile();

    controller = module.get<TransportDashboardController>(TransportDashboardController);
  });

  it('should be defined', () => {
    expect(controller).toBeDefined();
  });
});
