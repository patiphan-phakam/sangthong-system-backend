import {
  Injectable,
  NestMiddleware,
  NotFoundException,
  UnauthorizedException,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { Request, Response, NextFunction } from 'express';

@Injectable()
export class VenderMiddleWare implements NestMiddleware {
  constructor(private configService: ConfigService) {}
  use(req: Request, res: Response, next: NextFunction) {
    const { key } = req.query;
    const apiKey =
      this.configService.get<string>('API_KEY') ?? 'keyforvenderveryverystrong';
    if (!key) throw new NotFoundException('not found key');
    if (key != apiKey) {
      throw new UnauthorizedException('key invalid');
    }
    next();
  }
}
