"use client";
import { useEffect, useState } from "react";
import ConfirmDialog from "@/components/admin/ui/ConfirmDialog";
import Field from "@/components/admin/ui/Field";
import Modal from "@/components/admin/ui/Modal";
import { useToast } from "@/components/admin/ui/Toast";
import { inr } from "@/lib/format";
import { transactionsApi } from "@/services/admin";
import type { Transaction } from "@/types/admin";

type Target = "REFUND_REQUIRED" | "REFUNDED";

/** What the admin may switch this payment to (the server enforces the same rules). */
export function manualTargets(t: Transaction): Target[] {
  if (t.status === "REFUND_DUE") return ["REFUNDED"];
  if (t.status === "REFUNDED") return t.refundMode === "MANUAL" ? ["REFUND_REQUIRED"] : [];
  return [];
}

/**
 * Manual refund reconciliation. This records what an admin has verified; it does not send money and does not call Razorpay.
 * Marking REFUNDED needs a reason, an explicit "I verified the money was returned" tick, and a final confirmation.
 */
export default function PaymentStatusModal({ txn, onClose, onChanged }: { txn: Transaction | null; onClose: () => void; onChanged: (t: Transaction) => void }) {
  const toast = useToast();
  const targets = txn ? manualTargets(txn) : [];
  const [status, setStatus] = useState<Target>("REFUNDED");
  const [reason, setReason] = useState(""), [reference, setReference] = useState(""), [verified, setVerified] = useState(false);
  const [errors, setErrors] = useState<{ reason?: string; verified?: string }>({});
  const [confirm, setConfirm] = useState(false);
  useEffect(() => { if (txn) { setStatus(manualTargets(txn)[0] ?? "REFUNDED"); setReason(""); setReference(""); setVerified(false); setErrors({}); setConfirm(false); } }, [txn]);

  const review = () => {
    const e: typeof errors = {};
    if (reason.trim().length < 5) e.reason = "Give a reason (at least 5 characters)";
    if (status === "REFUNDED" && !verified) e.verified = "Confirm that you verified the money was returned";
    setErrors(e);
    if (!Object.keys(e).length) setConfirm(true);
  };
  const save = async () => {
    if (!txn) return;
    const r = await transactionsApi.setStatus(txn.id, { status, reason: reason.trim(), reference: reference.trim() || undefined, moneyVerified: status === "REFUNDED" ? verified : undefined });
    if (r.error || !r.data) { setConfirm(false); return toast.error(r.error ?? "The status could not be updated"); }
    toast.success(status === "REFUNDED" ? "Payment marked as refunded" : "Payment marked as refund due");
    setConfirm(false); onChanged(r.data);
  };
  const refunded = status === "REFUNDED";

  return (
    <>
      <Modal open={!!txn && targets.length > 0} title="Edit payment status" size="sm" onClose={onClose} footer={<><button className="adm-btn" onClick={onClose}>Cancel</button><button className="adm-btn-primary" onClick={review}>Review change</button></>}>
        {txn && <div className="space-y-4">
          <p className="text-sm text-white/70">{inr(txn.amount)} · {txn.bookingRef}. This only records the status; no money is moved and Razorpay is not contacted.</p>
          <Field label="New status"><select className="adm-input" value={status} onChange={(e) => setStatus(e.target.value as Target)}>{targets.map((t) => <option key={t} value={t}>{t === "REFUNDED" ? "Refunded" : "Refund due"}</option>)}</select></Field>
          {refunded && <Field label="Refund reference (optional)" hint="Bank reference / UTR or the refund id from the Razorpay dashboard."><input className="adm-input" maxLength={100} value={reference} onChange={(e) => setReference(e.target.value)} /></Field>}
          <Field label={refunded ? "Reason / how you verified the refund" : "Reason"} error={errors.reason}><textarea rows={3} maxLength={255} className="adm-input" value={reason} onChange={(e) => { setReason(e.target.value); setErrors((p) => ({ ...p, reason: undefined })); }} /></Field>
          {refunded && <div>
            <label className="flex items-start gap-2 text-sm text-white/80"><input type="checkbox" className="mt-1" checked={verified} onChange={(e) => { setVerified(e.target.checked); setErrors((p) => ({ ...p, verified: undefined })); }} />I have verified that {inr(txn.amount)} was actually returned to the customer.</label>
            {errors.verified && <p role="alert" className="mt-1 text-xs text-red-300">{errors.verified}</p>}
          </div>}
        </div>}
      </Modal>
      <ConfirmDialog open={confirm} danger={refunded} title={refunded ? "Mark as refunded?" : "Mark as refund due?"}
        message={refunded ? `This records ${txn ? inr(txn.amount) : ""} as refunded by you, outside the Razorpay refund flow. No gateway refund id will exist for it. Only continue if the money has really reached the customer.` : "This puts the payment back to Refund due so it can be refunded again. The change is recorded with your name and the time."}
        confirmLabel={refunded ? "Mark refunded" : "Mark refund due"} onConfirm={save} onClose={() => setConfirm(false)} />
    </>
  );
}
