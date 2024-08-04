import { Test, TestingModule } from '@nestjs/testing';
import { CustomersPriceController } from './customers-price.controller';
import { CustomersPriceService } from './customers-price.service';

describe('CustomersPriceController', () => {
  let controller: CustomersPriceController;

  beforeEach(async () => {
    const module: TestingModule = await Test.createTestingModule({
      controllers: [CustomersPriceController],
      providers: [CustomersPriceService],
    }).compile();

    controller = module.get<CustomersPriceController>(CustomersPriceController);
  });

  it('should be defined', () => {
    expect(controller).toBeDefined();
  });
});
