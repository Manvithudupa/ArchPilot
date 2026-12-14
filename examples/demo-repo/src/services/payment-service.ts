import Stripe from "stripe";
import type { Payment } from "../models/payment";

const stripe = new Stripe(process.env.STRIPE_SECRET_KEY ?? "");

export async function chargeCustomer(customerId: string, amountCents: number): Promise<Payment> {
  const charge = await stripe.charges.create({ customer: customerId, amount: amountCents });
  return { id: charge.id, customerId, amountCents, status: "paid" };
}

export async function refundPayment(paymentId: string): Promise<Payment> {
  const refund = await stripe.refunds.create({ payment_intent: paymentId });
  return { id: paymentId, customerId: "unknown", amountCents: refund.amount, status: "refunded" };
}
