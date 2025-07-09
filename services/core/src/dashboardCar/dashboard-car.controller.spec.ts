import { Test, TestingModule } from '@nestjs/testing';
import { DashboardCarController } from './dashboard-car.controller';
import { DashboardCarService } from './dashboard-car.service';

describe('DashboardCarController', () => {
  let controller: DashboardCarController;

  beforeEach(async () => {
    const module: TestingModule = await Test.createTestingModule({
      controllers: [DashboardCarController],
      providers: [DashboardCarService],
    }).compile();

    controller = module.get<DashboardCarController>(DashboardCarController);
  });

  it('should be defined', () => {
    expect(controller).toBeDefined();
  });
});
