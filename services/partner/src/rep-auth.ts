// ตัวตนผู้แทน (แยกจากผู้ใช้ core): รหัสผ่าน scrypt, token HS256 เซ็นด้วย PARTNER_JWT_SECRET ใส่ cookie httpOnly
// ทุกคำสั่งที่เขียนข้อมูลต้องมี header x-rep: 1 (กันเว็บอื่นยิงแทนด้วย cookie — CSRF)
import { CanActivate, ExecutionContext, ForbiddenException, Injectable, UnauthorizedException, createParamDecorator } from '@nestjs/common';
import { createHash, createHmac, randomBytes, scryptSync, timingSafeEqual } from 'crypto';
import { verifyHs256 } from './common/auth';
import { PrismaService } from './common/prisma.service';
import { ServiceConfig } from './config';

export const REP_COOKIE = 'st_rep';
export const SESSION_HOURS = 12;
export const MAX_FAILS = 5;
export const LOCK_MINUTES = 15;

export interface RepActor {
  accountId: string;
  username: string;
  displayName: string;
  repIds: string[]; // เซลล์ใน purchasing ที่บัญชีนี้ทำงานแทน
}

export const sha256 = (t: string) => createHash('sha256').update(t).digest('hex');
export const newToken = () => randomBytes(32).toString('base64url');

// scrypt$N$r$p$salt$hash
export function hashPassword(pw: string): string {
  const salt = randomBytes(16);
  const h = scryptSync(pw, salt, 32, { N: 16384, r: 8, p: 1 });
  return `scrypt$16384$8$1$${salt.toString('base64url')}$${h.toString('base64url')}`;
}
export function checkPassword(pw: string, stored: string | null): boolean {
  if (!stored) return false;
  const [alg, N, r, p, salt, hash] = stored.split('$');
  if (alg !== 'scrypt') return false;
  const want = Buffer.from(hash, 'base64url');
  const got = scryptSync(pw, Buffer.from(salt, 'base64url'), want.length, { N: Number(N), r: Number(r), p: Number(p) });
  return got.length === want.length && timingSafeEqual(got, want);
}
// ≥ 8 ตัว มีทั้งตัวอักษรและตัวเลข · ไม่ใช่ชื่อผู้ใช้
export function passwordProblem(pw: unknown, username: string): string | null {
  if (typeof pw !== 'string' || pw.length < 8) return 'รหัสผ่านอย่างน้อย 8 ตัว';
  if (pw.length > 200) return 'รหัสผ่านยาวเกินไป';
  if (!/[A-Za-z]/.test(pw) || !/[0-9]/.test(pw)) return 'รหัสผ่านต้องมีทั้งตัวอักษรและตัวเลข';
  if (pw.toLowerCase().includes(username.toLowerCase())) return 'รหัสผ่านห้ามมีชื่อผู้ใช้';
  return null;
}

export function signRepToken(secret: string, accountId: string, sv: number, hours = SESSION_HOURS): string {
  const b64 = (o: unknown) => Buffer.from(JSON.stringify(o)).toString('base64url');
  const now = Math.floor(Date.now() / 1000);
  const h = b64({ alg: 'HS256', typ: 'JWT' });
  const p = b64({ sub: accountId, typ: 'rep', sv, iat: now, exp: now + hours * 3600 });
  return `${h}.${p}.${createHmac('sha256', secret).update(`${h}.${p}`).digest('base64url')}`;
}

export function cookieOf(req: any, name: string): string | null {
  const raw = String(req.headers?.cookie || '');
  for (const part of raw.split(';')) {
    const i = part.indexOf('=');
    if (i > 0 && part.slice(0, i).trim() === name) return decodeURIComponent(part.slice(i + 1).trim());
  }
  return null;
}
export function setRepCookie(res: any, config: ServiceConfig, token: string | null) {
  const attrs = ['Path=/', 'HttpOnly', 'SameSite=Lax', config.cookieSecure ? 'Secure' : '', token ? `Max-Age=${SESSION_HOURS * 3600}` : 'Max-Age=0'].filter(Boolean).join('; ');
  res.setHeader('Set-Cookie', `${REP_COOKIE}=${token ? encodeURIComponent(token) : ''}; ${attrs}`);
}

export const CurrentRep = createParamDecorator((_: unknown, ctx: ExecutionContext): RepActor => ctx.switchToHttp().getRequest().rep);

// ใช้คู่กับ @Public() (ข้าม guard ของพนักงาน) — ตรวจ cookie ผู้แทน + บัญชียังใช้งาน + sessionVersion ตรง
@Injectable()
export class RepGuard implements CanActivate {
  constructor(private config: ServiceConfig, private prisma: PrismaService) {}

  async canActivate(context: ExecutionContext): Promise<boolean> {
    const req = context.switchToHttp().getRequest();
    const tok = cookieOf(req, REP_COOKIE);
    const payload = tok ? verifyHs256(tok, this.config.repJwtSecret) : null;
    if (!payload || payload.typ !== 'rep' || !payload.sub) throw new UnauthorizedException('ต้องเข้าสู่ระบบผู้แทน');
    if (!['GET', 'HEAD'].includes(req.method) && req.headers['x-rep'] !== '1') throw new ForbiddenException('คำขอไม่ถูกต้อง');
    const acc = await this.prisma.repAccount.findUnique({ where: { id: String(payload.sub) }, include: { reps: true } });
    if (!acc || acc.status !== 'active' || acc.sessionVersion !== payload.sv) throw new UnauthorizedException('ต้องเข้าสู่ระบบผู้แทนใหม่');
    req.rep = { accountId: acc.id, username: acc.username, displayName: acc.displayName, repIds: acc.reps.map((r) => r.purchasingRepId) } as RepActor;
    return true;
  }
}
