import { Router } from "express";
import { chargeCustomer, refundPayment } from "../services/payment-service";

export const paymentRouter = Router();

paymentRouter.post("/payments", async (request, response) => {
  const { customerId, amountCents } = request.body as {
    customerId?: string;
    amountCents?: number;
  };
  if (!customerId || typeof amountCents !== "number") {
    response.status(400).json({ error: "customerId and amountCents are required" });
    return;
  }
  response.json(await chargeCustomer(customerId, amountCents));
});

paymentRouter.post("/payments/:paymentId/refund", async (request, response) => {
  response.json(await refundPayment(request.params.paymentId));
});
