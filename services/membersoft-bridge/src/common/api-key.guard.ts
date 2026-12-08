import { CanActivate, ExecutionContext, Inject, Injectable } from '@nestjs/common';
import { Request } from 'express';
import { timingSafeEqual } from 'crypto';
import { BridgeConfig } from '../config';
import { V1Error } from '../v1/v1-error';
import { BRIDGE_CONFIG } from './bridge-key.guard';

// REST API v1: key อยู่ใน header เท่านั้น (Authorization: Bearer <key> หรือ X-API-Key) ไม่รับใน URL
@Injectable()
export class ApiKeyGuard implements CanActivate {
  constructor(@Inject(BRIDGE_CONFIG) private readonly config: BridgeConfig) {}

  canActivate(context: ExecutionContext): boolean {
    const req = context.switchToHttp().getRequest<Request>();
    if (this.config.allowedIps.length) {
      const ip = (req.ip || '').replace(/^::ffff:/, '');
      if (!this.config.allowedIps.includes(ip)) throw new V1Error(403, 'forbidden', 'ip not allowed');
    }
    const bearer = /^Bearer\s+(\S+)$/i.exec(String(req.headers.authorization ?? ''))?.[1];
    const given = Buffer.from(bearer ?? String(req.headers['x-api-key'] ?? ''));
    const expected = Buffer.from(this.config.apiKey);
    if (given.length !== expected.length || !timingSafeEqual(given, expected)) {
      throw new V1Error(401, 'unauthorized', 'missing or invalid API key');
    }
    return true;
  }
}
