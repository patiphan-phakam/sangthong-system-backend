// รูปแบบคำตอบหลักของ bridge: บรรทัดละ 1 แถว คั่นช่องด้วย |
// MemberSoft (FoxPro) อ่านได้ด้วย ALINES()/GETWORDNUM() — ปิดท้ายด้วย END|<จำนวนแถวข้อมูล> เพื่อตรวจว่าได้ครบ

// ค่าในช่องห้ามมี | หรือขึ้นบรรทัดใหม่ เพราะจะทำให้แยกช่องผิด — แทนด้วยช่องว่าง
export function cleanField(value: unknown): string {
  return String(value ?? '').replace(/[|\r\n]+/g, ' ');
}

export function pipeLine(fields: unknown[]): string {
  return fields.map(cleanField).join('|');
}

export function pipeDocument(rows: unknown[][]): string {
  return [...rows.map(pipeLine), `END|${rows.length}`].join('\r\n') + '\r\n';
}
