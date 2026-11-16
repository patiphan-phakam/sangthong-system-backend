// รัน: node --test tools/import/lib.test.mjs
import test from 'node:test';
import assert from 'node:assert/strict';
import { parseCsv, day, num } from './lib.mjs';

test('parseCsv: BOM, ช่องมี , และ " และขึ้นบรรทัดใหม่, CRLF, แถวว่าง', () => {
  const rows = parseCsv('﻿a,b\r\n"x, y","he said ""hi"""\r\n\r\n"บรรทัด\nใหม่",z\r\n');
  assert.deepEqual(rows, [['a', 'b'], ['x, y', 'he said "hi"'], ['บรรทัด\nใหม่', 'z']]);
});
test('parseCsv: ตรวจตัวคั่น tab และ ;', () => {
  assert.deepEqual(parseCsv('a\tb\n1\t2\n'), [['a', 'b'], ['1', '2']]);
  assert.deepEqual(parseCsv('a;b\n1;2\n'), [['a', 'b'], ['1', '2']]);
});
test('day: ISO, DD/MM/YYYY, ปี พ.ศ., วันที่ไม่จริง', () => {
  const e = [];
  assert.equal(day('2026-10-20', 'd', e, 1), '2026-10-20');
  assert.equal(day('5/1/2026', 'd', e, 1), '2026-01-05');
  assert.equal(day('15/10/2569', 'd', e, 1), '2026-10-15');
  assert.equal(e.length, 0);
  assert.equal(day('2026-13-40', 'd', e, 2), null);
  assert.equal(day('31 ต.ค.', 'd', e, 3), null);
  assert.equal(e.length, 2);
  assert.equal(day('', 'd', e, 4, false), null);
  assert.equal(e.length, 2); // ไม่บังคับ → ไม่ error
});
test('num: ลูกน้ำพันหลัก, ขั้นต่ำ, ว่าง/ไม่ใช่ตัวเลข', () => {
  const e = [];
  assert.equal(num('1,250.50', 'ยอด', e, 1), 1250.5);
  assert.equal(num('0', 'ยอด', e, 2, { min: 0.01 }), null);
  assert.equal(num('abc', 'ยอด', e, 3), null);
  assert.equal(num('', 'ยอด', e, 4), null);
  assert.equal(num('', 'ยอด', e, 5, { required: false }), null);
  assert.equal(e.length, 3);
});
