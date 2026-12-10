import type { Mailer } from '@autonoma/integration-email';
import type { RegretRecord } from './regret.js';

/** Confirmation to the consumer (same code shown on screen) and a heads-up to the owner. */
export function regretNotifier(mailer: Mailer, contactEmail: string, ownerEmail?: string) {
  return async (r: RegretRecord): Promise<void> => {
    await mailer.send({
      to: r.email,
      replyTo: contactEmail,
      idempotencyKey: `regret-${r.trackingCode}-consumer`,
      subject: `Recibimos tu arrepentimiento — código ${r.trackingCode}`,
      text: `Hola. Recibimos tu solicitud de arrepentimiento${r.orderCode ? ` del pedido ${r.orderCode}` : ''}.\n\nTu código es: ${r.trackingCode}\n\nTe vamos a devolver el dinero por el mismo medio de pago. Si tenés dudas, respondé este correo.\n\nDumo`,
    });
    if (ownerEmail)
      await mailer.send({
        to: ownerEmail,
        idempotencyKey: `regret-${r.trackingCode}-owner`,
        subject: `[Dumo] Arrepentimiento ${r.trackingCode}${r.orderCode ? ` — pedido ${r.orderCode}` : ''}`,
        text: `Nueva solicitud de arrepentimiento.\n\nCódigo: ${r.trackingCode}\nPedido: ${r.orderCode ?? '(no indicado)'}\nComentario: ${r.message ?? '(sin comentario)'}\n\nEl email del cliente está en regret_requests. Reembolsá desde Shopify (Pedidos → Reembolsar) y marcá la solicitud como resuelta.`,
      });
  };
}
