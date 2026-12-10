import type { AdminBooking } from "@/types/admin";

/**
 * UX-level rule for the Cancel button. The backend is the authority and must re-check
 * (state machine + refund eligibility) before cancelling.
 */
export function cancelBlockReason(b: AdminBooking): string | null {
  if (b.status === "CANCELLED") return "Already cancelled";
  if (b.status === "COMPLETED") return "Completed bookings cannot be cancelled";
  if (b.status === "EXPIRED") return "Never paid and already lapsed";
  return null;
}

/**
 * UX-level rule for the Delete button. The server re-checks everything (payments, refunds, processing) and is the authority;
 * this only avoids offering a delete that can never succeed.
 */
export function deleteBlockReason(b: AdminBooking): string | null {
  if (b.status === "CONFIRMED" || b.status === "COMPLETED") return "Cancel the booking before deleting it";
  if (b.paymentStatus === "PAID") return "Captured payments must be preserved";
  if (b.paymentStatus === "REFUND_DUE") return "Resolve the refund before deleting";
  if (b.paymentStatus === "REFUNDED") return "Refunded payments are kept as history";
  return null;
}
