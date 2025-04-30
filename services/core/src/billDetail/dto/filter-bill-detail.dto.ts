export class FilterBillDetailDto {
  date?: string[];
  billId?: string;
  search?: string;
  status?: string;
}

export class FilterBillWithdrawDetailDto {
  date?: string[];
  billId?: string;
  search?: string;
  status?: string;
  pagination?: { take: string; skip: string };
}
