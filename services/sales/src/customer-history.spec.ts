import { shapeHistory } from './customer-history';

describe('ประวัติซื้อของลูกค้า (SRC-0121)', () => {
  it('จัดบรรทัดเข้าบิล + แปลงตัวเลข', () => {
    const r = shapeHistory(
      [{ id: 's1', doc_no: 'TV1', doc_kind: 'pos', status: 'paid', paid_at: new Date('2026-12-01'), total: '150.00', seller: 'u', delivery_method: null }, { id: 's2', doc_no: 'DO1', doc_kind: 'delivery', status: 'voided', paid_at: new Date('2026-11-01'), total: '20', seller: 'u', delivery_method: 'มารับเอง' }],
      [
        { sale_id: 's1', product_id: 'p1', product_code: 'A', name: 'ยา A', unit_id: 'u1', unit_name: 'กล่อง', factor_to_base: '10.0000', qty: '2.000', net: '70.00', line_total: '140.00', line_type: 'normal' },
        { sale_id: 's1', product_id: 'p2', product_code: 'B', name: 'แถม', unit_id: 'u2', unit_name: 'ชิ้น', factor_to_base: '1', qty: '1', net: '0', line_total: '0', line_type: 'free_gift' },
      ],
      [{ product_id: 'p1', product_code: 'A', name: 'ยา A', unit_id: 'u1', unit_name: 'กล่อง', factor_to_base: '10', qty: '2', net: '70.00', paid_at: new Date('2026-12-01'), doc_no: 'TV1', times: BigInt(3), qty_base: '60.000' }],
    );
    expect(r.bills[0].total).toBe(150);
    expect(r.bills[0].lines).toHaveLength(2);
    expect(r.bills[0].lines[1].free).toBe(true);
    expect(r.bills[1].lines).toEqual([]);
    expect(r.products[0]).toMatchObject({ productId: 'p1', lastPrice: 70, factor: 10, times: 3, qtyBase: 60 });
  });
});
