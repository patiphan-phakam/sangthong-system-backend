import { Test, TestingModule } from '@nestjs/testing';
import { CustomersTypeController } from './customers-type.controller';
import { CustomersTypeService } from './customers-type.service';

describe('CustomersTypeController', () => {
  let controller: CustomersTypeController;

  beforeEach(async () => {
    const module: TestingModule = await Test.createTestingModule({
      controllers: [CustomersTypeController],
      providers: [CustomersTypeService],
    }).compile();

    controller = module.get<CustomersTypeController>(CustomersTypeController);
  });

  it('should be defined', () => {
    expect(controller).toBeDefined();
  });
});
