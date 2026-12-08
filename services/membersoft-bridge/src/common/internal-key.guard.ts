import {
  CanActivate,
  ExecutionContext,
  Inject,
  Injectable,
  UnauthorizedException,
} from '@nestjs/common';
import { Request } from 'express';
import { timingSafeEqual } from 'crypto';
import { BridgeConfig } from '../config';
import { BRIDGE_CONFIG } from './bridge-key.guard';

// ช่องรับเหตุการณ์จาก service อื่น (purchasing/returns) ผ่าน header x-internal-key — คนละ key กับที่ MemberSoft ใช้
// nginx ไม่เปิด path /internal/ ออกนอกเครื่อง
@Injectable()
export class InternalKeyGuard implements CanActivate {
  constructor(@Inject(BRIDGE_CONFIG) private readonly config: BridgeConfig) {}

  canActivate(context: ExecutionContext): boolean {
    const req = context.switchToHttp().getRequest<Request>();
    const given = String(req.headers['x-internal-key'] ?? '');
    const a = Buffer.from(given);
    const b = Buffer.from(this.config.internalKey);
    if (!a.length || a.length !== b.length || !timingSafeEqual(a, b)) {
      throw new UnauthorizedException('internal key invalid');
    }
    return true;
  }
}
