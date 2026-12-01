// Emails a lead notification via Resend when the contact form is submitted.
// Public endpoint (verify_jwt = false in supabase/config.toml).
// Requires the RESEND_API_KEY secret (set in Lovable Cloud).

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers":
    "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};

const FROM = "Freedom House <leads@newleadrelay.com>";
const TO = ["freedomhouseliberty@gmail.com"];

function json(body: unknown, status = 200) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { ...corsHeaders, "Content-Type": "application/json" },
  });
}

function esc(value: unknown): string {
  return String(value ?? "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

function str(value: unknown): string {
  if (value === null || value === undefined) return "";
  if (typeof value === "object") return JSON.stringify(value);
  return String(value).trim();
}

function label(key: string): string {
  return key
    .replace(/[_-]+/g, " ")
    .replace(/([a-z])([A-Z])/g, "$1 $2")
    .replace(/\b\w/g, (c) => c.toUpperCase());
}

function buildHtml(fields: Record<string, string>): string {
  const name = fields.name || "Unknown";
  const email = fields.email;
  const phone = fields.phone;
  const telHref = phone.replace(/[^\d+]/g, "");

  const link =
    "display:inline-block;font-size:20px;line-height:1.4;color:#2D3790;" +
    "font-weight:700;text-decoration:underline;padding:6px 0;";

  const contact = `
    <div style="background:#F3EEE3;border:2px solid #2D3790;border-radius:8px;padding:20px 22px;margin:0 0 24px;">
      <div style="font-size:13px;font-weight:700;letter-spacing:0.08em;color:#2D3790;margin:0 0 10px;">CONTACT THIS LEAD</div>
      <div style="font-size:22px;font-weight:700;color:#111418;margin:0 0 8px;">${esc(name)}</div>
      ${email ? `<div><a href="mailto:${esc(email)}" style="${link}">${esc(email)}</a></div>` : ""}
      ${phone ? `<div><a href="tel:${esc(telHref)}" style="${link}">${esc(phone)}</a></div>` : ""}
    </div>`;

  const order = ["name", "email", "phone", "message"];
  const keys = [
    ...order.filter((k) => k in fields),
    ...Object.keys(fields).filter((k) => !order.includes(k)),
  ];
  const rows = keys
    .map((k, i) => {
      const bg = i % 2 ? "#FFFFFF" : "#F7F7F9";
      return `<tr style="background:${bg};">
        <td style="padding:10px 12px;border:1px solid #E1E3EA;font-weight:700;color:#2D3790;vertical-align:top;white-space:nowrap;width:140px;">${esc(label(k))}</td>
        <td style="padding:10px 12px;border:1px solid #E1E3EA;color:#111418;vertical-align:top;white-space:pre-wrap;word-break:break-word;">${esc(fields[k]) || "&mdash;"}</td>
      </tr>`;
    })
    .join("");

  return `<!DOCTYPE html><html><body style="margin:0;padding:0;background:#FFFFFF;">
  <div style="max-width:640px;margin:0 auto;padding:20px 16px;font-family:Arial,Helvetica,sans-serif;font-size:15px;color:#111418;">
    ${contact}
    <div style="font-size:16px;font-weight:700;color:#111418;margin:0 0 10px;">Form submission</div>
    <table role="presentation" cellpadding="0" cellspacing="0" style="width:100%;border-collapse:collapse;font-size:15px;">${rows}</table>
  </div></body></html>`;
}

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") {
    return new Response(null, { headers: corsHeaders });
  }
  if (req.method !== "POST") {
    return json({ success: false, error: "Method not allowed" }, 405);
  }

  try {
    const apiKey = Deno.env.get("RESEND_API_KEY");
    if (!apiKey) {
      console.error("RESEND_API_KEY is not set");
      return json({ success: false, error: "Email service not configured" }, 500);
    }

    let body: Record<string, unknown>;
    try {
      body = await req.json();
    } catch {
      return json({ success: false, error: "Invalid JSON body" }, 400);
    }
    if (!body || typeof body !== "object" || Array.isArray(body)) {
      return json({ success: false, error: "Expected a JSON object" }, 400);
    }

    const fields: Record<string, string> = {
      name: str(body.name),
      email: str(body.email),
      phone: str(body.phone),
      message: str(body.message),
    };
    for (const [k, v] of Object.entries(body)) {
      if (!(k in fields)) fields[k] = str(v);
    }

    const validEmail = /^\S+@\S+\.\S+$/.test(fields.email);
    const payload: Record<string, unknown> = {
      from: FROM,
      to: TO,
      subject: `New Lead - ${fields.name || "Unknown"}`.replace(/[\r\n]+/g, " "),
      html: buildHtml(fields),
    };
    if (validEmail) payload.reply_to = fields.email;

    const res = await fetch("https://api.resend.com/emails", {
      method: "POST",
      headers: {
        Authorization: `Bearer ${apiKey}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify(payload),
    });
    const result = await res.json().catch(() => ({}));

    if (!res.ok) {
      console.error("Resend error", res.status, result);
      return json({ success: false, error: "Failed to send email" }, 502);
    }
    return json({ success: true, id: (result as { id?: string }).id ?? null });
  } catch (err) {
    console.error("send-lead-notification failed", err);
    return json({ success: false, error: "Unexpected error" }, 500);
  }
});
