import {
  CanActivate,
  ExecutionContext,
  ForbiddenException,
  Injectable,
  SetMetadata,
  UnauthorizedException,
  createParamDecorator,
} from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { createHmac, timingSafeEqual } from 'crypto';
import { ServiceConfig } from '../config';

export interface Actor {
  userId: string;
  username: string;
  roles: string[];
}

export const ROLES_KEY = 'roles';
// ต้องมีอย่างน้อยหนึ่งบทบาทในรายการ
export const Roles = (...roles: string[]) => SetMetadata(ROLES_KEY, roles);
export const PUBLIC_KEY = 'public';
export const Public = () => SetMetadata(PUBLIC_KEY, true);

export const CurrentActor = createParamDecorator(
  (_: unknown, ctx: ExecutionContext): Actor => ctx.switchToHttp().getRequest().actor,
);

// ตรวจ JWT แบบ HS256 (แบบเดียวกับที่ core ออกด้วย @nestjs/jwt) — คืน payload หรือ null
export function verifyHs256(token: string, secret: string, nowSec = Math.floor(Date.now() / 1000)): any | null {
  const parts = token.split('.');
  if (parts.length !== 3) return null;
  try {
    const header = JSON.parse(Buffer.from(parts[0], 'base64url').toString('utf8'));
    if (header.alg !== 'HS256') return null;
    const expected = createHmac('sha256', secret).update(`${parts[0]}.${parts[1]}`).digest();
    const got = Buffer.from(parts[2], 'base64url');
    if (got.length !== expected.length || !timingSafeEqual(got, expected)) return null;
    const payload = JSON.parse(Buffer.from(parts[1], 'base64url').toString('utf8'));
    if (typeof payload.exp === 'number' && nowSec >= payload.exp) return null;
    if (typeof payload.nbf === 'number' && nowSec < payload.nbf) return null;
    return payload;
  } catch {
    return null;
  }
}

export function rolesOf(username: string, roles: Record<string, string[]>): string[] {
  return Object.keys(roles).filter((r) => roles[r].includes(username));
}

// ตรวจ token ที่ core ออก (Bearer, HS256) แล้วแนบบทบาทจาก config
@Injectable()
export class AuthGuard implements CanActivate {
  constructor(private reflector: Reflector, private config: ServiceConfig) {}

  canActivate(context: ExecutionContext): boolean {
    const handlers = [context.getHandler(), context.getClass()];
    if (this.reflector.getAllAndOverride<boolean>(PUBLIC_KEY, handlers)) return true;
    const req = context.switchToHttp().getRequest();
    const [type, token] = (req.headers.authorization || '').split(' ');
    if (type !== 'Bearer' || !token) throw new UnauthorizedException('ต้องเข้าสู่ระบบ');
    const payload = verifyHs256(token, this.config.jwtSecret);
    if (!payload) throw new UnauthorizedException('token ไม่ถูกต้องหรือหมดอายุ');
    if (!payload.userId || !payload.username) throw new UnauthorizedException('token ไม่ครบ');
    const actor: Actor = {
      userId: payload.userId,
      username: payload.username,
      roles: rolesOf(payload.username, this.config.roles),
    };
    req.actor = actor;
    const need = this.reflector.getAllAndOverride<string[]>(ROLES_KEY, handlers);
    if (need && need.length && !need.some((r) => actor.roles.includes(r))) {
      throw new ForbiddenException('ไม่มีสิทธิ์: ต้องเป็น ' + need.join(' หรือ '));
    }
    return true;
  }
}

// ช่องรับเหตุการณ์จาก service อื่น — header x-internal-key
@Injectable()
export class InternalKeyGuard implements CanActivate {
  constructor(private config: ServiceConfig) {}

  canActivate(context: ExecutionContext): boolean {
    const got = String(context.switchToHttp().getRequest().headers['x-internal-key'] || '');
    const a = Buffer.from(got);
    const b = Buffer.from(this.config.internalKey);
    if (a.length !== b.length || !timingSafeEqual(a, b)) throw new UnauthorizedException();
    return true;
  }
}
