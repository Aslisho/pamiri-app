/**
 * Email service for Deve app.
 * Configure via environment variables:
 *   SMTP_HOST, SMTP_PORT, SMTP_USER, SMTP_PASS, SMTP_FROM
 *
 * If SMTP_HOST is not set, emails are logged to console (dev mode).
 */
import nodemailer from "nodemailer";
import { escapeHtml } from "./security";

// Users' email addresses and reset codes never go into the server logs in production
const logSecrets = process.env.NODE_ENV !== "production";

const configured =
  !!process.env.SMTP_HOST &&
  !!process.env.SMTP_USER &&
  !!process.env.SMTP_PASS;

const transporter = configured
  ? nodemailer.createTransport({
      host: process.env.SMTP_HOST,
      port: Number(process.env.SMTP_PORT ?? 587),
      secure: Number(process.env.SMTP_PORT ?? 587) === 465,
      auth: {
        user: process.env.SMTP_USER,
        pass: process.env.SMTP_PASS,
      },
    })
  : null;

const FROM = process.env.SMTP_FROM ?? "Deve <noreply@deve.app>";

export interface StreakReminderData {
  displayName: string;
  email: string;
  streak: number;
}

export async function sendStreakReminder(data: StreakReminderData): Promise<void> {
  const subject = `🔥 Не прерывай серию, ${data.displayName}!`;
  const html = `
    <div style="font-family: sans-serif; max-width: 480px; margin: 0 auto; padding: 24px;">
      <h1 style="color: #f97316; margin-bottom: 8px;">🏔️ Deve</h1>
      <h2 style="margin-bottom: 16px;">Не прерывай серию!</h2>
      <p>Привет, <strong>${escapeHtml(data.displayName)}</strong>!</p>
      <p>У тебя сейчас <strong>${data.streak} ${pluralDays(data.streak)}</strong> серия в изучении шугнанского. Не теряй прогресс — зайди сегодня и сохрани серию!</p>
      <a
        href="${process.env.APP_URL ?? "https://deve.app"}"
        style="display:inline-block;margin-top:16px;padding:12px 24px;background:#f97316;color:white;border-radius:12px;text-decoration:none;font-weight:bold;"
      >
        Продолжить учёбу
      </a>
      <p style="margin-top:24px;color:#888;font-size:12px;">
        Если не хочешь получать напоминания, зайди в профиль и удали email.
      </p>
    </div>
  `;

  if (!transporter) {
    if (logSecrets) {
      console.log(`[email] SMTP not configured — would send streak reminder to ${data.email}`);
      console.log(`[email] Subject: ${subject}`);
    }
    return;
  }

  await transporter.sendMail({ from: FROM, to: data.email, subject, html });
}

export async function sendPasswordResetEmail(
  email: string,
  token: string,
  appUrl: string
): Promise<boolean> {
  const subject = "🔑 Сброс пароля — Deve";
  const resetUrl = `${appUrl}/#/reset-password?token=${token}`;
  const html = `
    <div style="font-family: sans-serif; max-width: 480px; margin: 0 auto; padding: 24px;">
      <h1 style="color: #f97316; margin-bottom: 8px;">🏔️ Deve</h1>
      <h2 style="margin-bottom: 16px;">Сброс пароля</h2>
      <p>Ваш код для сброса пароля:</p>
      <div style="font-size: 32px; font-weight: bold; letter-spacing: 6px; color: #f97316; margin: 16px 0;">${token}</div>
      <p>Или перейдите по ссылке:</p>
      <a href="${resetUrl}" style="display:inline-block;margin-top:8px;padding:12px 24px;background:#f97316;color:white;border-radius:12px;text-decoration:none;font-weight:bold;">
        Сбросить пароль
      </a>
      <p style="margin-top:24px;color:#888;font-size:12px;">
        Ссылка действительна 15 минут. Если вы не запрашивали сброс — просто проигнорируйте это письмо.
      </p>
    </div>
  `;

  if (!transporter) {
    if (logSecrets) console.log(`[email] SMTP not configured — password reset token for ${email}: ${token}`);
    else console.warn("[email] SMTP not configured — password reset email not sent");
    return false;
  }

  await transporter.sendMail({ from: FROM, to: email, subject, html });
  return true;
}

/** Alert for the app owner (ALERT_EMAIL). Does nothing if email is not set up. */
export async function sendAlertEmail(subject: string, text: string): Promise<void> {
  const to = process.env.ALERT_EMAIL;
  if (!transporter || !to) return;
  await transporter.sendMail({ from: FROM, to, subject: subject.slice(0, 150), text });
}

function pluralDays(n: number): string {
  if (n % 10 === 1 && n % 100 !== 11) return "день";
  if ([2, 3, 4].includes(n % 10) && ![12, 13, 14].includes(n % 100)) return "дня";
  return "дней";
}
