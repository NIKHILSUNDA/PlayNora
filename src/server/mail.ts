import { optional } from "./env";

/**
 * Sends mail through Resend's HTTPS API (works on serverless; no SMTP). Never throws to the caller's flow.
 * `html` is optional (used by Hosting for the "Pay now" button); the plain-text part is always sent as the fallback.
 */
export async function sendMail(to: string, subject: string, text: string, html?: string): Promise<boolean> {
  const key = optional("RESEND_API_KEY");
  const from = optional("FROM_EMAIL");
  if (!key || !from) {
    console.warn(`E-mail to ${to} was NOT sent: RESEND_API_KEY / FROM_EMAIL are not configured.`);
    return false;
  }
  try {
    const res = await fetch("https://api.resend.com/emails", {
      method: "POST",
      headers: { Authorization: `Bearer ${key}`, "Content-Type": "application/json" },
      body: JSON.stringify({ from, to: [to], subject, text, ...(html ? { html } : {}) }),
      signal: AbortSignal.timeout(8000),
    });
    if (!res.ok) {
      console.warn(`Resend rejected the e-mail (HTTP ${res.status}): ${(await res.text()).slice(0, 300)}`);
      return false;
    }
    return true;
  } catch (e) {
    console.warn("Could not send e-mail:", (e as Error).message);
    return false;
  }
}
