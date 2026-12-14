export interface Payment {
  id: string;
  customerId: string;
  amountCents: number;
  status: "paid" | "refunded" | "failed";
}
