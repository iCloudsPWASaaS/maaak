import nodemailer, { type Transporter } from "nodemailer";

export interface SendMailInput {
  to: string;
  subject: string;
  html: string;
  text?: string;
  replyTo?: string;
}

export interface SendMailResult {
  ok: boolean;
  messageId?: string;
  error?: string;
  skipped?: boolean;
}

let cachedTransporter: Transporter | null = null;
let cachedConfigKey = "";

function readSmtpConfig() {
  const host = process.env.SMTP_HOST || "";
  const port = Number(process.env.SMTP_PORT || 587);
  const user = process.env.SMTP_USER || "";
  const pass = process.env.SMTP_PASS || "";
  const from = process.env.SMTP_FROM || "MAAAK Matrimony <no-reply@maaak.co.uk>";
  const secureOverride = process.env.SMTP_SECURE;
  const secure =
    secureOverride != null
      ? secureOverride === "true"
      : port === 465 || port === 2465;
  const allowInsecureTls = process.env.SMTP_ALLOW_INSECURE_TLS === "true";

  return { host, port, user, pass, from, secure, allowInsecureTls };
}

function getTransporter(): Transporter | null {
  const config = readSmtpConfig();

  if (!config.host || !config.user || !config.pass) {
    return null;
  }

  const configKey = `${config.host}:${config.port}:${config.user}:${config.secure}:${config.allowInsecureTls}`;
  if (cachedTransporter && cachedConfigKey === configKey) {
    return cachedTransporter;
  }

  cachedTransporter = nodemailer.createTransport({
    host: config.host,
    port: config.port,
    secure: config.secure,
    auth: { user: config.user, pass: config.pass },
    ...(config.allowInsecureTls
      ? { tls: { rejectUnauthorized: false } }
      : {}),
  });
  cachedConfigKey = configKey;
  return cachedTransporter;
}

export async function sendMail(input: SendMailInput): Promise<SendMailResult> {
  const transporter = getTransporter();
  const { from } = readSmtpConfig();

  if (!transporter) {
    console.warn(
      "[mailer] SMTP is not configured (SMTP_HOST/SMTP_USER/SMTP_PASS missing). Email skipped.",
      { to: input.to, subject: input.subject },
    );
    return { ok: false, skipped: true, error: "SMTP is not configured." };
  }

  try {
    const info = await transporter.sendMail({
      from,
      to: input.to,
      subject: input.subject,
      html: input.html,
      text: input.text,
      replyTo: input.replyTo,
    });
    return { ok: true, messageId: info.messageId };
  } catch (err) {
    console.error("[mailer] Failed to send email:", {
      to: input.to,
      subject: input.subject,
      error: (err as Error).message,
    });
    return { ok: false, error: (err as Error).message };
  }
}
