export class FilterBillDetailDto {
  date?: string[];
  billId?: string;
  search?: string;
}

export class FilterBillCheckDetailDto {
  date?: string[];
  billId?: string;
  search?: string;
  pagination?: { take: string; skip: string };
}
