// The front door: an email address and a 6-digit code. No passwords, and no links in the mail that a mail
// program could open (and use up) before the person does.
import { email, newKey } from './family.js';

const fail = (message, status = 400) => { throw Object.assign(new Error(message), { status }); };
const MINUTE = 60_000, CODE_MINUTES = 15;
const digits = () => String(crypto.getRandomValues(new Uint32Array(1))[0] % 1_000_000).padStart(6, '0');

export class Door {
  constructor(family, now = () => Date.now()) { this.f = family; this.now = now; this.codes = new Map(); this.sent = new Map(); this.tickets = new Map(); }
  tidy() { const t = this.now(); for (const m of [this.codes, this.tickets]) for (const [k, v] of m) if (v.until < t) m.delete(k); for (const [k, v] of this.sent) if (!v.some(x => t - x < 60 * MINUTE)) this.sent.delete(k); }
  /** A new code for this address, for one purpose; null if one was sent just now. Five mails an hour at most. */
  code(to, purpose = 'in') {
    this.tidy();
    const t = this.now(), old = this.codes.get(`${purpose} ${to}`);
    if (old && !old.tries && t - old.at < 20_000) return null; // tapped twice: that code is still on its way
    const mails = (this.sent.get(to) || []).filter(x => t - x < 60 * MINUTE);
    if (mails.length >= 5) fail('That were many codes. Please try again in an hour', 429);
    this.sent.set(to, [...mails, t]);
    const code = digits(); this.codes.set(`${purpose} ${to}`, { code, tries: 0, at: t, until: t + CODE_MINUTES * MINUTE });
    return code;
  }
  check(to, code, purpose = 'in') {
    this.tidy();
    const k = `${purpose} ${to}`, x = this.codes.get(k);
    if (!x) fail('This code has run out. Send a new one');
    if (++x.tries > 5) { this.codes.delete(k); fail('Too many tries. Send a new code'); }
    if (x.code !== String(code ?? '').replace(/\D/g, '')) fail('That is not the code from the mail');
    this.codes.delete(k);
  }
  invite(code) { if (!code) return null; try { return this.f.invited(code); } catch { return null; } }

  /** Step 1. -> { to, code } for the mail */
  ask(body) {
    const to = email(body?.email); if (!to) fail('Please check the email address');
    if (!this.f.byEmail(to) && !this.invite(body.invite) && !this.f.mayStart(to)) fail('This email is not invited yet. Ask your family admin, or the person who told you about the app', 403);
    return { to, code: this.code(to) };
  }
  /** Step 2. Known people are in; new ones get a ticket for step 3, their name. */
  enter(body) {
    const to = email(body?.email); if (!to) fail('Please check the email address');
    this.check(to, body.code);
    const p = this.f.byEmail(to); if (p) return { key: this.f.arrived(p) };
    const family = this.invite(body.invite), kind = family ? 'join' : this.f.mayStart(to) ? 'start' : null;
    if (!kind) fail('This invitation is no longer valid. Ask for a new one', 403);
    const ticket = newKey(); this.tickets.set(ticket, { email: to, until: this.now() + 60 * MINUTE });
    return { ticket, kind, ...(family && { family: family.name }) };
  }
  /** Step 3 */
  finish(body, invite = null) {
    this.tidy();
    const t = this.tickets.get(body?.ticket); if (!t) fail('That took a while. Please start again with your email', 403);
    if (!invite && !this.f.mayStart(t.email)) fail('This email is not invited yet', 403);
    const r = invite ? this.f.join(invite, { ...body, email: t.email }) : this.f.signup({ ...body, email: t.email });
    this.tickets.delete(body.ticket);
    return r;
  }
}
