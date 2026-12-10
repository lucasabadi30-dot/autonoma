import { randomInt } from 'node:crypto';
import type { Sql } from 'postgres';
import { newId } from '@autonoma/shared';
import { esc, page } from '../delivery/shopify-download.js';

/**
 * Botón de arrepentimiento (Res. SCI 424/2020): reachable from the store's home page, no
 * registration or prior step, and the identification code goes back "por el mismo medio"
 * within 24 h — here, on screen right away (and by email when the mailer is configured).
 */
export interface RegretDeps {
  sql: Sql;
  /** Best effort: confirmation to the consumer and a heads-up to the owner. */
  notify?: (r: RegretRecord) => Promise<void>;
}

export interface RegretRecord {
  trackingCode: string;
  email: string;
  orderCode: string | null;
  message: string | null;
}

const ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
export function trackingCode(): string {
  let s = '';
  for (let i = 0; i < 8; i++) s += ALPHABET[randomInt(ALPHABET.length)];
  return `ARR-${s.slice(0, 4)}-${s.slice(4)}`;
}

const EMAIL_RE = /^[^\s@<>]{1,64}@[^\s@<>]{1,190}\.[a-z]{2,24}$/i;

export function regretForm(error?: string, values: Record<string, string> = {}): string {
  const v = (k: string) => esc(values[k] ?? '');
  return page(
    'Botón de arrepentimiento',
    `<p>Si compraste en esta tienda podés arrepentirte de la compra dentro de los 10 días corridos desde que la hiciste o recibiste el producto, lo último que ocurra. No hace falta registrarse ni dar explicaciones.</p>
${error ? `<p role="alert" style="color:#a00"><strong>${esc(error)}</strong></p>` : ''}
<form method="post" action="/arrepentimiento">
<p><label>Email con el que compraste (obligatorio)<br><input type="email" name="email" required maxlength="254" value="${v('email')}" style="width:100%;padding:.5rem"></label></p>
<p><label>Número de pedido (si lo tenés, ej. #1001)<br><input name="order" maxlength="40" value="${v('order')}" style="width:100%;padding:.5rem"></label></p>
<p><label>Comentario (opcional)<br><textarea name="message" maxlength="2000" rows="4" style="width:100%;padding:.5rem">${v('message')}</textarea></label></p>
<p style="display:none"><label>No completar<input name="website" tabindex="-1" autocomplete="off"></label></p>
<p><button type="submit" style="padding:.8rem 1.2rem;background:#1f4e5f;color:#fff;border:0;border-radius:8px">Enviar solicitud de arrepentimiento</button></p>
</form>
<p><small>Te mostramos un código de seguimiento apenas envíes la solicitud. Te devolvemos el dinero por el mismo medio de pago.</small></p>`,
  );
}

export interface RegretResult {
  status: 200 | 400 | 500;
  html: string;
}

export async function submitRegret(
  deps: RegretDeps,
  form: Record<string, string | undefined>,
): Promise<RegretResult> {
  const email = (form.email ?? '').trim();
  const order = (form.order ?? '').trim().slice(0, 40) || null;
  const message = (form.message ?? '').trim().slice(0, 2000) || null;
  const values = { email, order: order ?? '', message: message ?? '' };
  if (form.website) return { status: 200, html: page('Solicitud recibida', '<p>Gracias.</p>') };
  if (!EMAIL_RE.test(email))
    return {
      status: 400,
      html: regretForm('Revisá el email: lo necesitamos para responderte.', values),
    };
  for (let attempt = 0; attempt < 3; attempt++) {
    const code = trackingCode();
    const rows = await deps.sql`
      insert into regret_requests (id, order_code, email, message, tracking_code)
      values (${newId()}, ${order}, ${email}, ${message}, ${code})
      on conflict (tracking_code) do nothing
      returning tracking_code`;
    if (rows.length !== 1) continue;
    if (deps.notify)
      await deps.notify({ trackingCode: code, email, orderCode: order, message }).catch(() => {});
    return {
      status: 200,
      html: page(
        'Recibimos tu solicitud',
        `<p>Tu código de arrepentimiento es:</p><p style="font-size:1.6rem;font-weight:700;letter-spacing:.05em">${esc(code)}</p>
<p>Guardalo: con este código podés consultar el estado de tu pedido de arrepentimiento. Vamos a escribirte a <strong>${esc(email)}</strong> para coordinar la devolución del dinero por el mismo medio de pago.</p>`,
      ),
    };
  }
  return {
    status: 500,
    html: regretForm('No pudimos registrar la solicitud. Probá de nuevo en un minuto.', values),
  };
}
