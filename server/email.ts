import nodemailer from "nodemailer";

function createTransport() {
  const host = process.env.SMTP_HOST;
  const user = process.env.SMTP_USER;
  const pass = process.env.SMTP_PASS;

  if (!host || !user || !pass) return null;

  return nodemailer.createTransport({
    host,
    port: Number(process.env.SMTP_PORT || 587),
    secure: process.env.SMTP_SECURE === "true",
    auth: { user, pass },
  });
}

export async function sendPasswordResetEmail(
  to: string,
  token: string,
  appUrl: string
): Promise<boolean> {
  const transport = createTransport();
  if (!transport) {
    // SMTP not configured — log for dev, return false so caller can handle
    console.warn(`[email] SMTP not configured. Reset token for ${to}: ${token}`);
    return false;
  }

  const from = process.env.SMTP_FROM || process.env.SMTP_USER;
  const resetUrl = `${appUrl}/#/reset/${token}`;

  await transport.sendMail({
    from: `"Deve App" <${from}>`,
    to,
    subject: "Сброс пароля — Deve",
    html: `
      <div style="font-family:sans-serif;max-width:480px;margin:0 auto">
        <h2 style="color:#f97316">Сброс пароля</h2>
        <p>Вы запросили сброс пароля для вашего аккаунта Deve.</p>
        <p>Нажмите кнопку ниже, чтобы установить новый пароль. Ссылка действует <strong>15 минут</strong>.</p>
        <a href="${resetUrl}"
           style="display:inline-block;margin:16px 0;padding:12px 28px;background:#f97316;color:#fff;border-radius:8px;text-decoration:none;font-weight:bold">
          Сбросить пароль
        </a>
        <p style="color:#888;font-size:12px">
          Если вы не запрашивали сброс пароля — просто проигнорируйте это письмо.<br>
          Ваш код сброса: <strong>${token}</strong>
        </p>
      </div>
    `,
  });

  return true;
}
