import { randomUUID } from "crypto";

export interface PaymentChargeResult {
  success: boolean;
  transactionId: string | null;
}

export interface PaymentService {
  charge(
    amountCents: number,
    opts?: { simulateFailure?: boolean },
  ): Promise<PaymentChargeResult>;
}

export class InMemoryPaymentService implements PaymentService {
  async charge(
    _amountCents: number,
    opts: { simulateFailure?: boolean } = {},
  ): Promise<PaymentChargeResult> {
    if (opts.simulateFailure) {
      return { success: false, transactionId: null };
    }
    return { success: true, transactionId: randomUUID() };
  }
}
