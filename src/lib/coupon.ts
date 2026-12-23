/** The only coupon on PlayNora. 20% off the booking price; the platform fee is not discounted. */
export const COUPON_CODE = "CHRIS20";
export const isCoupon = (code: string) => code.trim().toUpperCase() === COUPON_CODE;
/** Discount in rupees, rounded to the paisa. */
export const couponDiscount = (price: number) => Math.round(price * 20) / 100;
