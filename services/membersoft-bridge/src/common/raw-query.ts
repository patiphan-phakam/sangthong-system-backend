// อ่าน query string จาก URL ดิบเอง แทน parser ของ Express
// เพราะ MemberSoft ส่งภาษาไทยในที่อยู่ (เช่น pi=ร89&pn=แก้วน้ำ) — ถ้า client ส่งเป็นไบต์ UTF-8 ตรง ๆ
// โดยไม่ percent-encode, Node จะอ่านแต่ละไบต์เป็น latin1 และค่าที่ได้จะเพี้ยน จึงต้องแปลงกลับก่อน

export type QueryEncoding = 'ascii' | 'percent-utf8' | 'raw-utf8';

export interface ParsedQuery {
  params: Array<[string, string]>; // คงลำดับและชื่อซ้ำไว้ตามที่ส่งมา
  encoding: QueryEncoding;
  invalid: string[]; // คู่ที่ decode ไม่ได้ (เช่น %E0%B8 ขาดไบต์)
}

const NON_ASCII = /[^\x00-\x7f]/;

function decodePart(part: string): string {
  return decodeURIComponent(part.replace(/\+/g, ' '));
}

export function parseRawQuery(url: string): ParsedQuery {
  const q = url.indexOf('?');
  let raw = q >= 0 ? url.slice(q + 1) : '';
  const hash = raw.indexOf('#');
  if (hash >= 0) raw = raw.slice(0, hash);

  let encoding: QueryEncoding = /%[0-9a-f]{2}/i.test(raw)
    ? 'percent-utf8'
    : 'ascii';
  if (NON_ASCII.test(raw)) {
    raw = Buffer.from(raw, 'latin1').toString('utf8');
    encoding = 'raw-utf8';
  }

  const params: Array<[string, string]> = [];
  const invalid: string[] = [];
  // MemberSoft ต่อท้ายตัวกัน cache ของ IE ด้วย ? ตัวที่สอง เช่น `…&xz=z?xt=16:38:12`
  // จึงถือ ? หลังตัวแรกเป็นตัวคั่นเหมือน & — ไม่งั้นค่าช่องสุดท้ายจะติด "?xt=…" ไปด้วย
  for (const pair of raw.split(/[&?]/)) {
    if (!pair) continue;
    const eq = pair.indexOf('=');
    const k = eq >= 0 ? pair.slice(0, eq) : pair;
    const v = eq >= 0 ? pair.slice(eq + 1) : '';
    try {
      params.push([decodePart(k), decodePart(v)]);
    } catch {
      invalid.push(pair);
    }
  }
  return { params, encoding, invalid };
}

// ใช้ตอนเขียน log: ซ่อนค่า key ในที่อยู่ ไม่ให้ความลับไปอยู่ใน log
export function maskKey(url: string): string {
  return url.replace(/([?&]key=)[^&#]*/gi, '$1***');
}

// ที่อยู่สำหรับแสดงใน log: ซ่อน key และแปลงไบต์ UTF-8 ดิบให้อ่านภาษาไทยออก
export function displayUrl(url: string): string {
  const text = NON_ASCII.test(url)
    ? Buffer.from(url, 'latin1').toString('utf8')
    : url;
  return maskKey(text);
}
