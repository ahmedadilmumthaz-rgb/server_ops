export interface SendOtpResult {
  deliveredVia: "mailgun" | "dev-console";
  messageId?: string;
}

export async function sendOtpEmail(params: {
  to: string;
  name: string;
  code: string;
  ipAddress?: string | null;
}): Promise<SendOtpResult> {
  const apiKey = process.env.MAILGUN_API_KEY;
  const domain = process.env.MAILGUN_DOMAIN;
  const from =
    process.env.MAILGUN_FROM ||
    (domain ? `ServerOps <noreply@${domain}>` : "ServerOps <noreply@localhost>");
  const apiUrl = (process.env.MAILGUN_API_URL || "https://api.mailgun.net").replace(
    /\/+$/,
    ""
  );

  if (!apiKey || !domain) {
    if (process.env.NODE_ENV === "production") {
      throw new Error(
        "MAILGUN_API_KEY and MAILGUN_DOMAIN must be configured in production for 2FA."
      );
    }
    console.info(
      `\n[ServerOps DEV 2FA] OTP for ${params.to}: ${params.code} (valid 10 min)\n`
    );
    return { deliveredVia: "dev-console" };
  }

  const subject = `[ServerOps] Your 2FA verification code: ${params.code}`;
  const text = [
    `Hello ${params.name},`,
    "",
    `Your ServerOps one-time verification code is: ${params.code}`,
    "",
    "This code expires in 10 minutes and can only be used once.",
    params.ipAddress ? `Request IP: ${params.ipAddress}` : "",
    "",
    "If you did not attempt to sign in, change your password immediately.",
  ]
    .filter(Boolean)
    .join("\n");

  const html = `
    <div style="font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif; max-width: 480px; margin: 0 auto; padding: 24px; background: #0f172a; color: #e2e8f0; border-radius: 12px;">
      <h2 style="margin: 0 0 12px; font-size: 20px; color: #38bdf8;">ServerOps 2FA Verification</h2>
      <p style="margin: 0 0 16px; color: #cbd5e1;">Hello ${escapeHtml(params.name)},</p>
      <p style="margin: 0 0 16px; color: #cbd5e1;">Use the following 6-digit code to complete your sign-in:</p>
      <div style="background: #1e293b; border: 1px solid #334155; border-radius: 8px; padding: 16px; text-align: center; font-size: 32px; font-weight: 700; letter-spacing: 8px; color: #f8fafc; font-family: monospace;">
        ${escapeHtml(params.code)}
      </div>
      <p style="margin: 16px 0 0; font-size: 13px; color: #94a3b8;">
        Expires in 10 minutes.${params.ipAddress ? ` Request IP: ${escapeHtml(params.ipAddress)}` : ""}
      </p>
    </div>
  `;

  const body = new URLSearchParams();
  body.set("from", from);
  body.set("to", params.to);
  body.set("subject", subject);
  body.set("text", text);
  body.set("html", html);

  const authHeader = Buffer.from(`api:${apiKey}`).toString("base64");
  const res = await fetch(`${apiUrl}/v3/${domain}/messages`, {
    method: "POST",
    headers: {
      Authorization: `Basic ${authHeader}`,
      "Content-Type": "application/x-www-form-urlencoded",
    },
    body: body.toString(),
  });

  if (!res.ok) {
    const errText = await res.text().catch(() => "");
    throw new Error(`Mailgun API error (${res.status}): ${errText}`);
  }

  const data = (await res.json().catch(() => ({}))) as { id?: string };
  return { deliveredVia: "mailgun", messageId: data.id };
}

function escapeHtml(str: string): string {
  return str
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}
