-- แผนกซ้อนหลายชั้นใต้บริษัท (ระบบผู้แทน — SRC-0100, ผู้ใช้เลือก 2026-12-20: ผู้แทนเห็นงานแผนกตัวเอง + แผนกย่อย)
ALTER TABLE "department" ADD COLUMN "parent_id" UUID;
ALTER TABLE "department" ADD CONSTRAINT "department_parent_id_fkey" FOREIGN KEY ("parent_id") REFERENCES "department"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
CREATE INDEX "department_parent_id_idx" ON "department"("parent_id");

-- แม่ต้องเป็นบริษัทเดียวกัน และห้ามวน
CREATE FUNCTION department_parent_guard() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE cur UUID; sup UUID; n INT := 0;
BEGIN
  IF NEW.parent_id IS NULL THEN RETURN NEW; END IF;
  IF NEW.parent_id = NEW.id THEN RAISE EXCEPTION 'แผนกแม่เป็นตัวเองไม่ได้'; END IF;
  SELECT supplier_id INTO sup FROM department WHERE id = NEW.parent_id;
  IF sup IS DISTINCT FROM NEW.supplier_id THEN RAISE EXCEPTION 'แผนกแม่ต้องอยู่บริษัทเดียวกัน'; END IF;
  cur := NEW.parent_id;
  WHILE cur IS NOT NULL LOOP
    IF cur = NEW.id THEN RAISE EXCEPTION 'ตั้งแผนกแม่แบบนี้แล้ววนกลับมาที่ตัวเอง'; END IF;
    n := n + 1; IF n > 50 THEN RAISE EXCEPTION 'แผนกซ้อนลึกเกิน 50 ชั้น'; END IF;
    SELECT parent_id INTO cur FROM department WHERE id = cur;
  END LOOP;
  RETURN NEW;
END $$;
CREATE TRIGGER department_parent_guard BEFORE INSERT OR UPDATE OF parent_id, supplier_id ON "department" FOR EACH ROW EXECUTE FUNCTION department_parent_guard();
