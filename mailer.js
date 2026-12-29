// Mail by SMTP. Without SMTP_HOST there is no sign-in to the family app; trips work as before.
import nodemailer from 'nodemailer';

const esc = s => String(s ?? '').replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
const page = inner => `<div style="font:16px/1.5 system-ui,Segoe UI,Roboto,sans-serif;color:#161d2f;max-width:30rem;margin:0 auto;padding:1.5rem">${inner}</div>`;
const button = (url, label) => `<p style="margin:1.5rem 0"><a href="${esc(url)}" style="background:#2a52c6;color:#fff;text-decoration:none;font-weight:700;padding:.8rem 1.4rem;border-radius:.8rem;display:inline-block">${esc(label)}</a></p>`;

export const MAILS = {
  code: ({ code }) => ({ subject: `${code} is your Trippy code`, text: `Your code: ${code}\n\nType it into the app within 15 minutes. If you did not ask for it, ignore this mail.`,
    html: page(`<p>Your code for Trippy:</p><p style="font-size:2.2rem;font-weight:800;letter-spacing:.3rem;margin:.5rem 0">${esc(code)}</p><p style="color:#5b6577">Type it into the app within 15 minutes. If you did not ask for it, ignore this mail.</p>`) }),
  family: ({ by, family, url }) => ({ subject: `${by} invites you to ${family} on Trippy`, text: `${by} added you to ${family}: one calendar, meals and lists for all of you.\n\nOpen this and sign in with this email address:\n${url}`,
    html: page(`<p><b>${esc(by)}</b> added you to <b>${esc(family)}</b>: one calendar, meals and lists for all of you.</p>${button(url, 'Open Trippy')}<p style="color:#5b6577">Sign in with this email address, you get a code by mail.</p>`) }),
  start: ({ by, url }) => ({ subject: `${by} invites your family to Trippy`, text: `${by} uses Trippy for the family: calendar, meals, lists and trips. You can now start your own family there.\n\nOpen this and sign in with this email address:\n${url}`,
    html: page(`<p><b>${esc(by)}</b> uses Trippy for the family: calendar, meals, lists and trips. You can now start your own family there.</p>${button(url, 'Start with your family')}<p style="color:#5b6577">Sign in with this email address, you get a code by mail.</p>`) }),
};

/** -> send(kind, to, data), or null when mail is not set up */
export function createMailer(env = process.env) {
  if (!env.SMTP_HOST) return null;
  const port = Number(env.SMTP_PORT || 587);
  const smtp = nodemailer.createTransport({ host: env.SMTP_HOST, port, secure: port === 465, requireTLS: port === 587, ...(env.SMTP_USER && { auth: { user: env.SMTP_USER, pass: env.SMTP_PASS || '' } }), connectionTimeout: 10000, greetingTimeout: 10000, socketTimeout: 20000, disableFileAccess: true, disableUrlAccess: true });
  return async (kind, to, data) => {
    try { await smtp.sendMail({ from: env.MAIL_FROM || env.SMTP_USER, to: { name: '', address: to }, ...MAILS[kind](data) }); }
    catch (e) { console.error(`mail to ${to.replace(/^(..).*@/, '$1…@')} failed: ${e.message}`); throw Object.assign(new Error('The mail could not be sent. Please try again in a few minutes'), { status: 503 }); }
  };
}
