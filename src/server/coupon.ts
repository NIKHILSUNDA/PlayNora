import { COUPON_CODE, couponDiscount, isCoupon } from "@/lib/coupon";
import { ApiError } from "./http";

/** Prices are always worked out here; the browser only sends the code. */
export function quote(price: number, code?: string) {
  if (!code?.trim()) return { code: null, discount: 0 };
  if (!isCoupon(code)) throw new ApiError("BAD_REQUEST", "That coupon code is not valid");
  return { code: COUPON_CODE, discount: couponDiscount(price) };
}
export const priceLocked = () => new ApiError("CONFLICT", "Payment was already started at a different price. Keep the coupon as it was, or make a new booking to change it.");
