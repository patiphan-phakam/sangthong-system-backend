import { readdirSync, readFileSync } from 'fs';
import { join } from 'path';
import { diffState, effective, parseSave, resolveActor } from './common/permissions';
import { PERMISSIONS } from './permissions.catalog';

const defs = [
  { key: 'x.do', group: 'g', label: 'ทำ', roles: ['worker', 'approver'] },
  { key: 'x.open', group: 'g', label: 'เปิด', roles: ['*'] },
];
const env = { approver: ['boss'], worker: ['w1'] };
const full = (grants: Record<string, string[]> = {}) => ({ 'x.do': ['worker', 'approver'], 'x.open': ['*'], ...grants });

describe('สิทธิ์รายขั้นตอน', () => {
  it('ยังไม่บันทึก = ใช้ env + ค่าตั้งต้น', () => {
    const s = effective(defs, env, {});
    expect(resolveActor('w1', s)).toEqual({ roles: ['worker'], permissions: ['x.do', 'x.open'] });
    expect(resolveActor('nobody', s)).toEqual({ roles: [], permissions: ['x.open'] });
  });

  it('ค่าที่บันทึกชนะ env; บทบาทที่ยังไม่เคยบันทึกใช้ env ต่อ', () => {
    const s = effective(defs, env, { members: { worker: ['w2'] }, overrides: { 'x.do': ['worker'] } });
    expect(resolveActor('w1', s).permissions).toEqual(['x.open']);
    expect(resolveActor('w2', s).permissions).toContain('x.do');
    expect(resolveActor('boss', s)).toEqual({ roles: ['approver'], permissions: ['x.open'] });
  });

  it('เก็บเฉพาะขั้นที่ต่างจากค่าตั้งต้น และตัดชื่อซ้ำ/ว่าง', () => {
    const r = parseSave(defs, { members: { approver: ['boss', ' boss ', ''], night_shift: ['n'] }, grants: full({ 'x.do': ['night_shift'] }) }, 'boss');
    expect(r.members.approver).toEqual(['boss']);
    expect(r.overrides).toEqual({ 'x.do': ['night_shift'] });
  });

  it('กันล็อกตัวเองออก และปฏิเสธค่าที่ไม่รู้จัก', () => {
    const save = (members: any, grants: any = full()) => () => parseSave(defs, { members, grants }, 'boss');
    expect(save({ approver: ['other'] })).toThrow(/กันล็อก/);
    expect(save({ approver: [] })).toThrow(/กันล็อก/);
    expect(save({ approver: ['boss'], 'Bad Name': [] })).toThrow(/ชื่อบทบาท/);
    expect(save({ approver: ['boss'] }, full({ 'x.nope': ['approver'] }))).toThrow(/ไม่รู้จักขั้นตอน/);
    expect(save({ approver: ['boss'] }, full({ 'x.do': ['ghost'] }))).toThrow(/ไม่รู้จักบทบาท/);
    expect(save({ approver: ['boss'] }, { 'x.do': [] })).toThrow(/ไม่ครบ/);
  });

  it('ประวัติบอกเฉพาะที่เปลี่ยน', () => {
    const a = effective(defs, env, {});
    const b = effective(defs, env, { members: { worker: [] } });
    expect(diffState(a, b)).toEqual({ members: { worker: { before: ['w1'], after: [] } }, grants: {} });
  });

  it('ทุก @Can / can() อ้างขั้นตอนที่มีใน catalog และ key ไม่ซ้ำ', () => {
    const keys = PERMISSIONS.map((p) => p.key);
    expect(new Set(keys).size).toBe(keys.length);
    const used: string[] = [];
    for (const f of readdirSync(__dirname).filter((x) => x.endsWith('.ts') && !x.endsWith('.spec.ts'))) {
      const src = readFileSync(join(__dirname, f), 'utf8');
      for (const m of Array.from(src.matchAll(/@Can\(([^)]*)\)|\bcan\(a, ([^)]*)\)/g))) used.push(...Array.from((m[1] || m[2]).matchAll(/'([a-z_]+\.[a-z_]+)'/g), (k) => k[1]));
      // แจ้งเตือนกลาง (alerts.internal.ts) อ้างสิทธิ์ด้วย permission: '…' ให้ notify ตรวจกับ /me
      for (const m of Array.from(src.matchAll(/\bpermission: '([a-z_]+\.[a-z_]+)'/g))) used.push(m[1]);
    }
    expect(used.filter((k) => !keys.includes(k))).toEqual([]);
    expect(keys.filter((k) => !used.includes(k))).toEqual([]);
  });
});
