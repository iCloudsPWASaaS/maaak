export interface EmailContent {
  subject: string;
  html: string;
  text: string;
}

const BRAND = {
  bg: "#14110E",
  panel: "#1F1A16",
  gold: "#C59B5F",
  goldLight: "#DFBE8A",
  text: "#FAF6F0",
  muted: "#B8AFA3",
};

function escapeHtml(value: string): string {
  return value
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

function layout(opts: { heading: string; body: string; footer?: string }): string {
  return `<!doctype html>
<html>
  <body style="margin:0;padding:0;background:${BRAND.bg};">
    <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background:${BRAND.bg};padding:32px 16px;">
      <tr>
        <td align="center">
          <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="max-width:520px;background:${BRAND.panel};border:1px solid ${BRAND.gold};border-radius:16px;overflow:hidden;">
            <tr>
              <td style="padding:28px 32px 8px;">
                <div style="font-family:Georgia,'Times New Roman',serif;font-size:22px;font-weight:600;color:${BRAND.goldLight};">Ma'aak</div>
                <div style="font-family:Arial,sans-serif;font-size:11px;letter-spacing:1px;color:${BRAND.muted};text-transform:uppercase;margin-top:2px;">Premium Islamic Matrimony</div>
              </td>
            </tr>
            <tr>
              <td style="padding:8px 32px 4px;">
                <h1 style="margin:0 0 12px;font-family:Georgia,serif;font-size:20px;font-weight:600;color:${BRAND.text};">${opts.heading}</h1>
                <div style="font-family:Arial,sans-serif;font-size:14px;line-height:1.6;color:${BRAND.text};">${opts.body}</div>
              </td>
            </tr>
            <tr>
              <td style="padding:24px 32px 28px;">
                <hr style="border:none;border-top:1px solid rgba(197,155,95,0.25);margin:0 0 14px;" />
                <p style="margin:0;font-family:Arial,sans-serif;font-size:11px;line-height:1.5;color:${BRAND.muted};">
                  ${opts.footer ?? `Need help? Contact us at <a href="mailto:info@maaak.co.uk" style="color:${BRAND.gold};">info@maaak.co.uk</a>.`}
                </p>
              </td>
            </tr>
          </table>
          <p style="font-family:Arial,sans-serif;font-size:10px;color:${BRAND.muted};margin:14px 0 0;">© Ma'aak. If you didn't request this email, you can safely ignore it.</p>
        </td>
      </tr>
    </table>
  </body>
</html>`;
}

function codeBox(code: string): string {
  return `<div style="margin:20px 0;padding:18px;text-align:center;background:${BRAND.bg};border:1px dashed ${BRAND.gold};border-radius:12px;">
    <span style="font-family:'Courier New',monospace;font-size:30px;font-weight:700;letter-spacing:8px;color:${BRAND.goldLight};">${escapeHtml(code)}</span>
  </div>`;
}

export function verificationOtpEmail(code: string, name?: string): EmailContent {
  const hi = name ? `Assalamu alaikum ${escapeHtml(name)},` : "Assalamu alaikum,";
  return {
    subject: "Your Ma'aak verification code",
    html: layout({
      heading: "Verify your email address",
      body: `<p style="margin:0 0 4px;">${hi}</p>
             <p style="margin:0;">Use the code below to verify your email. It expires in <strong>30 minutes</strong>.</p>
             ${codeBox(code)}
             <p style="margin:0;">If you didn't create a Ma'aak account, please ignore this message.</p>`,
    }),
    text: `${hi}\n\nYour Ma'aak verification code is: ${code}\nIt expires in 30 minutes.\n\nIf you didn't request this, ignore this email.`,
  };
}

export function passwordResetEmail(code: string, name?: string): EmailContent {
  const hi = name ? `Assalamu alaikum ${escapeHtml(name)},` : "Assalamu alaikum,";
  return {
    subject: "Reset your Ma'aak password",
    html: layout({
      heading: "Reset your password",
      body: `<p style="margin:0 0 4px;">${hi}</p>
             <p style="margin:0;">We received a request to reset your password. Enter this code in the app. It expires in <strong>30 minutes</strong>.</p>
             ${codeBox(code)}
             <p style="margin:0;">If you didn't request a reset, your account is safe — ignore this email and your password won't change.</p>`,
    }),
    text: `${hi}\n\nYour Ma'aak password reset code is: ${code}\nIt expires in 30 minutes.\n\nIf you didn't request this, ignore this email.`,
  };
}

export function feedbackEmail(input: {
  name?: string;
  email: string;
  category: string;
  subject?: string;
  message: string;
  pageUrl?: string;
}): EmailContent {
  const row = (label: string, value: string) =>
    `<tr>
       <td style="padding:4px 0;font-size:13px;color:${BRAND.muted};width:90px;vertical-align:top;">${label}</td>
       <td style="padding:4px 0;font-size:13px;color:${BRAND.text};">${escapeHtml(value)}</td>
     </tr>`;

  const categoryLabel = input.category.replace(/_/g, " ");

  return {
    subject: `[Ma'aak Feedback] ${categoryLabel}${input.subject ? ` — ${input.subject}` : ""}`,
    html: layout({
      heading: "New feedback submission",
      body: `<table role="presentation" cellpadding="0" cellspacing="0" width="100%">
               ${row("Name", input.name || "—")}
               ${row("Email", input.email)}
               ${row("Category", categoryLabel)}
               ${row("Subject", input.subject || "—")}
               ${input.pageUrl ? row("Page", input.pageUrl) : ""}
             </table>
             <div style="margin-top:16px;padding:14px;background:${BRAND.bg};border-radius:10px;border:1px solid rgba(197,155,95,0.3);white-space:pre-wrap;font-size:14px;color:${BRAND.text};">${escapeHtml(input.message)}</div>`,
      footer: "Reply directly to this email to respond to the member.",
    }),
    text: `New feedback\nName: ${input.name || "—"}\nEmail: ${input.email}\nCategory: ${categoryLabel}\nSubject: ${input.subject || "—"}\n${input.pageUrl ? `Page: ${input.pageUrl}\n` : ""}\n${input.message}`,
  };
}
