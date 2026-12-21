// ประกาศที่ผู้แทนเห็นตอนนี้: ยังเปิด, อยู่ในช่วงวัน, ถึงทุกบริษัท (supplierIds ว่าง) หรือบริษัทที่บัญชีผูก
export async function activeAnnouncements(prisma: any, supplierIds: string[], accountId: string) {
  const now = new Date();
  const rows: any[] = await prisma.announcement.findMany({
    where: { active: true, startsAt: { lte: now }, OR: [{ endsAt: null }, { endsAt: { gt: now } }] },
    orderBy: [{ pinned: 'desc' }, { startsAt: 'desc' }],
    take: 100,
    include: { reads: { where: { accountId }, select: { readAt: true } } },
  });
  return rows
    .filter((a) => {
      const ids: string[] = Array.isArray(a.supplierIds) ? a.supplierIds : [];
      return ids.length === 0 || ids.some((x) => supplierIds.includes(x));
    })
    .map((a) => ({ id: a.id, title: a.title, body: a.body, pinned: a.pinned, startsAt: a.startsAt, endsAt: a.endsAt, forAll: !(a.supplierIds as any[])?.length, read: a.reads.length > 0, readAt: a.reads[0]?.readAt || null }));
}
