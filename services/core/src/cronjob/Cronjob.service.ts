import { Injectable, Logger } from '@nestjs/common';
import { Cron, CronExpression } from '@nestjs/schedule';

@Injectable()
export class CronjobService {
  constructor() {}

  private readonly logger = new Logger(CronjobService.name);

  @Cron(CronExpression.EVERY_10_SECONDS)
  async job() {
    this.logger.verbose('log jon running!');
  }
}
