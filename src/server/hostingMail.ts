// E-mail bodies for the Hosting flow. Every value that comes from a user is HTML-escaped.
export const esc = (s: string) => s.replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]!);

export interface MailContent { subject: string; text: string; html: string }

/** Table-based, inline-styled layout (works in Gmail/Outlook). `rows` are label/value pairs, `button` an optional call to action. */
export function mail(subject: string, heading: string, intro: string, rows: [string, string][], button?: { label: string; url: string }, outro?: string): MailContent {
  const text = [heading, "", intro, "", ...rows.map(([k, v]) => `${k}: ${v}`), ...(button ? ["", `${button.label}: ${button.url}`] : []), ...(outro ? ["", outro] : []), "", "— PlayNora"].join("\n");
  const html = `<!doctype html><html><body style="margin:0;background:#f4f1fa;font-family:Arial,Helvetica,sans-serif;color:#1a0b2e">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0"><tr><td align="center" style="padding:24px 12px">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="max-width:520px;background:#ffffff;border-radius:14px;overflow:hidden">
<tr><td style="background:#1a0b2e;padding:18px 24px;color:#fbbf12;font-size:20px;font-weight:800">PlayNora</td></tr>
<tr><td style="padding:24px">
<h1 style="margin:0 0 10px;font-size:20px">${esc(heading)}</h1>
<p style="margin:0 0 16px;line-height:1.55;font-size:15px">${esc(intro)}</p>
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="font-size:14px;border-top:1px solid #e8e2f3">${rows.map(([k, v]) => `<tr><td style="padding:8px 0;color:#6b6478;border-bottom:1px solid #e8e2f3;width:38%">${esc(k)}</td><td style="padding:8px 0;border-bottom:1px solid #e8e2f3;font-weight:600">${esc(v)}</td></tr>`).join("")}</table>
${button ? `<p style="margin:22px 0 6px"><a href="${esc(button.url)}" style="display:inline-block;background:#8b3dff;color:#ffffff;text-decoration:none;font-weight:700;padding:13px 26px;border-radius:8px;font-size:15px">${esc(button.label)}</a></p><p style="margin:6px 0 0;font-size:12px;color:#6b6478;word-break:break-all">Button not working? Open: ${esc(button.url)}</p>` : ""}
${outro ? `<p style="margin:18px 0 0;line-height:1.5;font-size:13px;color:#6b6478">${esc(outro)}</p>` : ""}
</td></tr></table></td></tr></table></body></html>`;
  return { subject, text, html };
}
