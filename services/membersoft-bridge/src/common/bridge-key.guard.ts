import {
  CanActivate,
  ExecutionContext,
  ForbiddenException,
  Inject,
  Injectable,
  UnauthorizedException,
} from '@nestjs/common';
import { Request } from 'express';
import { timingSafeEqual } from 'crypto';
import { BridgeConfig } from '../config';
import { parseRawQuery } from './raw-query';

export const BRIDGE_CONFIG = 'BRIDGE_CONFIG';

// MemberSoft ส่ง header เองไม่ได้ (GET อย่างเดียว) key จึงอยู่ใน ?key=
// เทียบแบบ timing-safe และตรวจ IP ถ้าตั้ง BRIDGE_ALLOWED_IPS ไว้
@Injectable()
export class BridgeKeyGuard implements CanActivate {
  constructor(@Inject(BRIDGE_CONFIG) private readonly config: BridgeConfig) {}

  canActivate(context: ExecutionContext): boolean {
    const req = context.switchToHttp().getRequest<Request>();

    if (this.config.allowedIps.length) {
      const ip = (req.ip || '').replace(/^::ffff:/, '');
      if (!this.config.allowedIps.includes(ip)) {
        throw new ForbiddenException('ip not allowed');
      }
    }

    const key = parseRawQuery(req.originalUrl).params.find(
      ([k]) => k === 'key',
    )?.[1];
    if (!key || !sameSecret(key, this.config.apiKey)) {
      throw new UnauthorizedException('key invalid');
    }
    return true;
  }
}

function sameSecret(given: string, expected: string): boolean {
  const a = Buffer.from(given);
  const b = Buffer.from(expected);
  return a.length === b.length && timingSafeEqual(a, b);
}
