// รูปแบบคำตอบหลักของ bridge: บรรทัดละ 1 แถว คั่นช่องด้วย |
// MemberSoft (FoxPro) อ่านได้ด้วย ALINES()/GETWORDNUM() — ปิดท้ายด้วย END|<จำนวน> เพื่อตรวจว่าได้ครบ
// END นับจำนวนแถวโดยค่าเริ่มต้น; ช่องที่ส่งเป็นเอกสาร (H + L หลายบรรทัด) ส่ง count = จำนวนเอกสาร

// ค่าในช่องห้ามมี | หรือขึ้นบรรทัดใหม่ เพราะจะทำให้แยกช่องผิด — แทนด้วยช่องว่าง
export function cleanField(value: unknown): string {
  return String(value ?? '').replace(/[|\r\n]+/g, ' ');
}

export function pipeLine(fields: unknown[]): string {
  return fields.map(cleanField).join('|');
}

export function pipeDocument(rows: unknown[][], count = rows.length): string {
  return [...rows.map(pipeLine), `END|${count}`].join('\r\n') + '\r\n';
}

// เวลาไทยแบบ YYYY-MM-DD HH:mm (FoxPro แปลงเป็น DATETIME ได้ง่าย)
export function bangkokDateTime(d: Date): string {
  const p = Object.fromEntries(
    new Intl.DateTimeFormat('en-GB', {
      timeZone: 'Asia/Bangkok',
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
      hour: '2-digit',
      minute: '2-digit',
      hourCycle: 'h23',
    })
      .formatToParts(d)
      .map((x) => [x.type, x.value]),
  );
  return `${p.year}-${p.month}-${p.day} ${p.hour}:${p.minute}`;
}
