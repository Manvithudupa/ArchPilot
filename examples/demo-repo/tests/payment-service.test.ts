import { describe, expect, it } from "vitest";
import { chargeCustomer } from "../src/services/payment-service";

describe("chargeCustomer", () => {
  it("returns a paid payment", async () => {
    const payment = await chargeCustomer("customer-1", 1200);
    expect(payment.status).toBe("paid");
    expect(payment.amountCents).toBe(1200);
  });
});
