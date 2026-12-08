-- ข้อมูลตั้งต้นของข้อมูลยา: ประเภทยาตามกฎหมาย, รูปแบบยา, วิธีบริหารยา
-- ⚠️ ชื่อ/การจัดกลุ่มให้เภสัชกรของร้านทวนก่อนขึ้น production — แก้ชื่อได้ที่หน้า ข้อมูลอ้างอิง (code ห้ามเปลี่ยน)
-- ON CONFLICT DO NOTHING: ถ้ามีคนเพิ่ม code เดียวกันไว้ก่อนแล้ว จะไม่ทับ

-- ประเภทยาตามกฎหมาย (พ.ร.บ.ยา 2510 + กฎหมายที่เกี่ยวข้อง)
INSERT INTO "legal_class" ("id", "code", "name_th") VALUES
  (gen_random_uuid(), 'HOUSEHOLD',              'ยาสามัญประจำบ้าน'),
  (gen_random_uuid(), 'PACKAGED_NON_DANGEROUS', 'ยาบรรจุเสร็จที่ไม่ใช่ยาอันตรายหรือยาควบคุมพิเศษ'),
  (gen_random_uuid(), 'DANGEROUS',              'ยาอันตราย'),
  (gen_random_uuid(), 'SPECIAL_CONTROLLED',     'ยาควบคุมพิเศษ'),
  (gen_random_uuid(), 'TRADITIONAL_HOUSEHOLD',  'ยาสามัญประจำบ้านแผนโบราณ'),
  (gen_random_uuid(), 'TRADITIONAL',            'ยาแผนโบราณ'),
  (gen_random_uuid(), 'HERBAL_PRODUCT',         'ผลิตภัณฑ์สมุนไพร (พ.ร.บ.ผลิตภัณฑ์สมุนไพร 2562)'),
  (gen_random_uuid(), 'PSYCHOTROPIC',           'วัตถุออกฤทธิ์ต่อจิตและประสาท'),
  (gen_random_uuid(), 'NARCOTIC',               'ยาเสพติดให้โทษ')
ON CONFLICT ("code") DO NOTHING;

-- รูปแบบยา
INSERT INTO "dosage_form" ("id", "code", "name_th", "name_en") VALUES
  (gen_random_uuid(), 'TAB',      'ยาเม็ด',              'Tablet'),
  (gen_random_uuid(), 'FC_TAB',   'ยาเม็ดเคลือบฟิล์ม',     'Film-coated tablet'),
  (gen_random_uuid(), 'CHEW_TAB', 'ยาเม็ดเคี้ยว',          'Chewable tablet'),
  (gen_random_uuid(), 'EFF_TAB',  'ยาเม็ดฟู่',            'Effervescent tablet'),
  (gen_random_uuid(), 'CAP',      'ยาแคปซูล',            'Capsule'),
  (gen_random_uuid(), 'SOFTGEL',  'ซอฟต์เจล',            'Soft gelatin capsule'),
  (gen_random_uuid(), 'SYR',      'ยาน้ำเชื่อม',           'Syrup'),
  (gen_random_uuid(), 'SUSP',     'ยาน้ำแขวนตะกอน',       'Suspension'),
  (gen_random_uuid(), 'DRY_SYR',  'ยาผงสำหรับผสมน้ำ',      'Dry syrup'),
  (gen_random_uuid(), 'SOL',      'ยาน้ำใส',             'Solution'),
  (gen_random_uuid(), 'DROP',     'ยาหยด',              'Drops'),
  (gen_random_uuid(), 'EYE_DROP', 'ยาหยอดตา',           'Eye drops'),
  (gen_random_uuid(), 'EAR_DROP', 'ยาหยอดหู',           'Ear drops'),
  (gen_random_uuid(), 'NASAL',    'ยาพ่นจมูก',           'Nasal spray'),
  (gen_random_uuid(), 'INHALER',  'ยาสูดพ่น',            'Inhaler'),
  (gen_random_uuid(), 'CREAM',    'ครีม',               'Cream'),
  (gen_random_uuid(), 'OINT',     'ขี้ผึ้ง',              'Ointment'),
  (gen_random_uuid(), 'GEL',      'เจล',                'Gel'),
  (gen_random_uuid(), 'LOTION',   'โลชั่น',              'Lotion'),
  (gen_random_uuid(), 'POWDER',   'ยาผง',               'Powder'),
  (gen_random_uuid(), 'SACHET',   'ยาผงซอง',            'Sachet'),
  (gen_random_uuid(), 'SUPP',     'ยาเหน็บ',             'Suppository'),
  (gen_random_uuid(), 'INJ',      'ยาฉีด',              'Injection'),
  (gen_random_uuid(), 'PATCH',    'แผ่นแปะ',             'Patch'),
  (gen_random_uuid(), 'LOZENGE',  'ยาอม',               'Lozenge'),
  (gen_random_uuid(), 'SPRAY',    'สเปรย์',              'Spray')
ON CONFLICT ("code") DO NOTHING;

-- วิธีบริหารยา
INSERT INTO "route" ("id", "code", "name_th", "name_en") VALUES
  (gen_random_uuid(), 'PO',     'รับประทาน',           'Oral'),
  (gen_random_uuid(), 'SL',     'อมใต้ลิ้น',           'Sublingual'),
  (gen_random_uuid(), 'TOP',    'ใช้ภายนอก/ทาผิว',      'Topical'),
  (gen_random_uuid(), 'OPH',    'หยอดตา',            'Ophthalmic'),
  (gen_random_uuid(), 'OTIC',   'หยอดหู',            'Otic'),
  (gen_random_uuid(), 'NASAL',  'พ่น/หยอดจมูก',       'Nasal'),
  (gen_random_uuid(), 'INH',    'สูดพ่น',             'Inhalation'),
  (gen_random_uuid(), 'RECTAL', 'เหน็บทวาร',          'Rectal'),
  (gen_random_uuid(), 'VAG',    'เหน็บช่องคลอด',       'Vaginal'),
  (gen_random_uuid(), 'TD',     'แปะผิวหนัง',         'Transdermal'),
  (gen_random_uuid(), 'IV',     'ฉีดเข้าหลอดเลือดดำ',   'Intravenous'),
  (gen_random_uuid(), 'IM',     'ฉีดเข้ากล้ามเนื้อ',     'Intramuscular'),
  (gen_random_uuid(), 'SC',     'ฉีดใต้ผิวหนัง',        'Subcutaneous')
ON CONFLICT ("code") DO NOTHING;
