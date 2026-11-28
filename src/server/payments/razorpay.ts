import { ApiError } from "../http";
import { optional } from "../env";
import { hmacHex, safeEqual } from "../auth/crypto";

const BASE = "https://api.razorpay.com/v1";
export interface GatewayOrder { id: string; amountPaise: number; currency: string }
export interface GatewayPayment { id: string; orderId: string | null; amountPaise: number; currency: string; status: string; method: string | null; errorDescription: string | null }
export interface GatewayRefund { id: string; paymentId: string; amountPaise: number; status: string }

export const keyId = () => optional("RAZORPAY_KEY_ID");
const keySecret = () => optional("RAZORPAY_KEY_SECRET");
export const isTestMode = () => keyId().startsWith("rzp_test_");
export const gatewayConfigured = () => Boolean(keyId() && keySecret());

/** Real Razorpay REST integration (Orders and Payments APIs). Works with test or live keys; no simulated success. */
async function call(action: string, method: "GET" | "POST", path: string, body?: unknown): Promise<Record<string, any>> {
  if (!gatewayConfigured()) throw new ApiError("PAYMENT_GATEWAY_NOT_CONFIGURED", "Online payments are not configured on this server yet");
  let res: Response;
  try {
    res = await fetch(BASE + path, {
      method,
      headers: {
        Authorization: "Basic " + Buffer.from(`${keyId()}:${keySecret()}`).toString("base64"),
        ...(body === undefined ? {} : { "Content-Type": "application/json" }),
      },
      body: body === undefined ? undefined : JSON.stringify(body),
      signal: AbortSignal.timeout(10_000),
      cache: "no-store",
    });
  } catch (e) {
    console.error(`Razorpay ${action} unreachable:`, (e as Error).message);
    throw new ApiError("PAYMENT_GATEWAY_ERROR", "Payment gateway is unreachable. Please try again.");
  }
  const text = await res.text();
  if (!res.ok) {
    console.error(`Razorpay ${action} failed: HTTP ${res.status} ${text.slice(0, 500)}`);
    throw new ApiError("PAYMENT_GATEWAY_ERROR", "Payment gateway rejected the request");
  }
  try { return JSON.parse(text); } catch { throw new ApiError("PAYMENT_GATEWAY_ERROR", "Empty response from payment gateway"); }
}

const str = (v: unknown): string | null => (v === undefined || v === null ? null : String(v));
const toPayment = (n: Record<string, any>): GatewayPayment => ({
  id: String(n.id), orderId: str(n.order_id), amountPaise: Number(n.amount), currency: String(n.currency),
  status: String(n.status), method: str(n.method), errorDescription: str(n.error_description),
});

export async function createOrder(amountPaise: number, currency: string, receipt: string, notes: Record<string, string>): Promise<GatewayOrder> {
  const n = await call("create order", "POST", "/orders", { amount: amountPaise, currency, receipt, notes });
  return { id: String(n.id), amountPaise: Number(n.amount), currency: String(n.currency) };
}
export const fetchPayment = async (paymentId: string) => toPayment(await call("fetch payment", "GET", `/payments/${encodeURIComponent(paymentId)}`));
export const capturePayment = async (paymentId: string, amountPaise: number, currency: string) =>
  toPayment(await call("capture payment", "POST", `/payments/${encodeURIComponent(paymentId)}/capture`, { amount: amountPaise, currency }));
export async function refundPayment(paymentId: string, amountPaise: number, notes: Record<string, string>): Promise<GatewayRefund> {
  const n = await call("refund payment", "POST", `/payments/${encodeURIComponent(paymentId)}/refund`, { amount: amountPaise, speed: "normal", notes });
  return { id: String(n.id), paymentId, amountPaise: Number(n.amount), status: String(n.status) };
}

// ---- signatures: HMAC-SHA256 exactly as documented by Razorpay, constant-time comparison ----

/** Checkout callback: signature = HMAC_SHA256(order_id + "|" + payment_id, key_secret). */
export function verifyPaymentSignature(orderId: string, paymentId: string, signature: string): boolean {
  const secret = keySecret();
  if (!secret || !orderId || !paymentId || !signature) return false;
  return safeEqual(hmacHex(secret, `${orderId}|${paymentId}`), signature);
}

/** Webhook: signature = HMAC_SHA256(raw request body, webhook_secret). */
export function verifyWebhookSignature(rawBody: Buffer, signature: string | null): boolean {
  const secret = optional("RAZORPAY_WEBHOOK_SECRET");
  if (!secret || !signature) return false;
  return safeEqual(hmacHex(secret, rawBody), signature);
}
