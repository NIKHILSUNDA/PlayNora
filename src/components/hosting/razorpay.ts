"use client";
import type { HostedPaymentOrder } from "@/types/hosting";

interface RazorpayResponse { razorpay_payment_id: string; razorpay_order_id: string; razorpay_signature: string }
interface RazorpayFailure { error?: { description?: string } }
interface RazorpayInstance { open: () => void; on: (event: string, cb: (r: RazorpayFailure) => void) => void }
type RazorpayCtor = new (options: Record<string, unknown>) => RazorpayInstance;
// Read through a cast (not a global Window declaration) so it can never clash with the declaration in Checkout.tsx.
const gw = (): RazorpayCtor | undefined => (window as unknown as { Razorpay?: RazorpayCtor }).Razorpay;

const loadScript = () => new Promise<boolean>((resolve) => {
  if (gw()) return resolve(true);
  const s = document.createElement("script");
  s.src = "https://checkout.razorpay.com/v1/checkout.js";
  s.onload = () => resolve(true);
  s.onerror = () => resolve(false);
  document.body.appendChild(s);
});

export type CheckoutResult =
  | { ok: true; response: { razorpayOrderId: string; razorpayPaymentId: string; razorpaySignature: string } }
  | { ok: false; error: string };

/** Opens Razorpay Checkout for an order created by the server and resolves with the signed response, or why it did not complete. */
export async function openCheckout(o: HostedPaymentOrder): Promise<CheckoutResult> {
  const Razorpay = (await loadScript()) ? gw() : undefined;
  if (!Razorpay) return { ok: false, error: "Could not load the payment window. Check your connection and try again." };
  return new Promise<CheckoutResult>((resolve) => {
    const rzp = new Razorpay({
      key: o.keyId, amount: o.amount, currency: o.currency, order_id: o.orderId, name: "PlayNora", description: o.description,
      prefill: { name: o.customerName, email: o.customerEmail }, theme: { color: "#8b3dff" },
      modal: { ondismiss: () => resolve({ ok: false, error: "Payment not completed. Your seats are held for a few minutes, so you can try again." }) },
      handler: (r: RazorpayResponse) => resolve({ ok: true, response: { razorpayOrderId: r.razorpay_order_id, razorpayPaymentId: r.razorpay_payment_id, razorpaySignature: r.razorpay_signature } }),
    });
    rzp.on("payment.failed", (r) => resolve({ ok: false, error: r.error?.description ?? "Payment failed. You can try again." }));
    rzp.open();
  });
}
