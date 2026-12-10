import type { ShopifyClient, ShopPolicyType } from '@autonoma/integration-shopify';

/**
 * Store legal texts (ADR-0013). BORRADOR: drafted from Ley 24.240 art. 34, CCyC art. 1110,
 * Res. SCI 424/2020 and Ley 25.326; a lawyer must review them before scaling ad spend.
 */
export interface SellerInfo {
  storeName: string;
  contactEmail: string;
  address: string;
  regretWindowDays: number;
  /** Public URL of the regret form (ops-api /arrepentimiento). */
  regretUrl: string;
  /** From env (SELLER_LEGAL_NAME / SELLER_CUIT); never committed. */
  legalName?: string | undefined;
  cuit?: string | undefined;
}

const esc = (s: string) => s.replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);

export const REGRET_PAGE_HANDLE = 'boton-de-arrepentimiento';
export const REGRET_LINK_TITLE = 'Botón de arrepentimiento';

function sellerLines(s: SellerInfo): string {
  const rows = [
    s.legalName ? `Titular: ${esc(s.legalName)}` : null,
    s.cuit ? `CUIT: ${esc(s.cuit)}` : null,
    `Domicilio: ${esc(s.address)}`,
    `Email: <a href="mailto:${esc(s.contactEmail)}">${esc(s.contactEmail)}</a>`,
  ].filter(Boolean);
  return `<p>${rows.join('<br>')}</p>`;
}

export function legalDocs(s: SellerInfo): {
  policies: Record<
    Extract<
      ShopPolicyType,
      | 'TERMS_OF_SERVICE'
      | 'REFUND_POLICY'
      | 'PRIVACY_POLICY'
      | 'SHIPPING_POLICY'
      | 'CONTACT_INFORMATION'
    >,
    string
  >;
  regretPage: { handle: string; title: string; body: string };
} {
  const name = esc(s.storeName);
  const days = s.regretWindowDays;
  const regret = `<a href="${esc(s.regretUrl)}">${REGRET_LINK_TITLE}</a>`;
  const contact = `<a href="mailto:${esc(s.contactEmail)}">${esc(s.contactEmail)}</a>`;
  return {
    policies: {
      TERMS_OF_SERVICE: `<h2>Términos y condiciones</h2>
<p>Estos términos rigen las compras en la tienda ${name}. Al comprar, aceptás estas condiciones.</p>
<h3>Quién vende</h3>${sellerLines(s)}
<h3>Qué vendemos</h3>
<p>Productos digitales descargables (guías en PDF, planillas y materiales complementarios). No se envía nada físico. Cada publicación detalla qué incluye, para quién es y para quién no es.</p>
<h3>Precios y pago</h3>
<p>Los precios están expresados en pesos argentinos e incluyen todos los impuestos. El pago se procesa con los medios que ofrece el checkout; no guardamos datos de tarjetas.</p>
<h3>Entrega</h3>
<p>Una vez acreditado el pago, en el email de confirmación del pedido encontrás el enlace "Descargá tus archivos". Los enlaces de descarga se generan en el momento y vencen a los pocos minutos por seguridad: podés volver a abrir el enlace del email para generar otros nuevos.</p>
<h3>Uso de los materiales</h3>
<p>La compra te da una licencia personal e intransferible. No está permitido revender, redistribuir ni publicar los archivos. El contenido es informativo y educativo: no reemplaza el asesoramiento de un profesional (contable, financiero, legal, de salud u otro) para tu caso particular.</p>
<h3>Derecho de arrepentimiento</h3>
<p>Podés revocar la compra dentro de los ${days} días corridos desde la compra, sin dar motivos y sin costo, usando el ${regret}. Ver la política de reembolsos.</p>
<h3>Problemas con un archivo</h3>
<p>Si un archivo no abre o está incompleto, escribinos a ${contact} y te lo reemplazamos o te devolvemos el dinero.</p>
<h3>Ley aplicable</h3>
<p>Se aplica la Ley 24.240 de Defensa del Consumidor y el Código Civil y Comercial de la Nación. Podés reclamar también ante la autoridad de defensa del consumidor de tu jurisdicción o en la Ventanilla Única Federal de Defensa del Consumidor (argentina.gob.ar).</p>`,
      REFUND_POLICY: `<h2>Reembolsos y arrepentimiento</h2>
<p>Tenés derecho a arrepentirte de tu compra dentro de los <strong>${days} días corridos</strong> desde que la hiciste, sin explicar el motivo y sin ningún costo (Ley 24.240, art. 34; Código Civil y Comercial, art. 1110).</p>
<p><strong>Cómo hacerlo:</strong> entrá al ${regret} (está al pie de todas las páginas de la tienda), completá tu email y, si lo tenés, el número de pedido. No hace falta registrarse. En el momento te mostramos un código de seguimiento y también te lo enviamos por email.</p>
<p><strong>Devolución del dinero:</strong> te reintegramos el total por el mismo medio de pago que usaste. Los tiempos de acreditación dependen del medio de pago.</p>
<p>Además, si un archivo llega dañado o incompleto, escribinos a ${contact} y lo resolvemos con un reemplazo o el reembolso.</p>`,
      PRIVACY_POLICY: `<h2>Política de privacidad</h2>
<p>Responsable de la base de datos:</p>${sellerLines(s)}
<h3>Qué datos usamos</h3>
<p>Los que cargás al comprar (nombre, email, datos del pedido) y los datos técnicos de navegación de la tienda. Los pagos los procesa el proveedor de pagos; no vemos ni guardamos datos de tarjetas.</p>
<h3>Para qué</h3>
<p>Para procesar tu pedido, entregarte los archivos, atender consultas y arrepentimientos, cumplir obligaciones legales y, con herramientas de medición (como el píxel de Meta), medir y mejorar nuestros anuncios. No vendemos tus datos.</p>
<h3>Tus derechos</h3>
<p>Podés pedir acceso, rectificación, actualización o supresión de tus datos escribiendo a ${contact}.</p>
<p>El titular de los datos personales tiene la facultad de ejercer el derecho de acceso a los mismos en forma gratuita a intervalos no inferiores a seis meses, salvo que se acredite un interés legítimo al efecto conforme lo establecido en el artículo 14, inciso 3 de la Ley N° 25.326. La Agencia de Acceso a la Información Pública, en su carácter de Órgano de Control de la Ley N° 25.326, tiene la atribución de atender las denuncias y reclamos que interpongan quienes resulten afectados en sus derechos por incumplimiento de las normas vigentes en materia de protección de datos personales.</p>`,
      SHIPPING_POLICY: `<h2>Entrega</h2>
<p>Todos nuestros productos son digitales: no hay envío ni costo de envío. Apenas se acredita el pago recibís el email de confirmación con el enlace "Descargá tus archivos". Si no lo encontrás, revisá la carpeta de spam o escribinos a ${contact}.</p>`,
      CONTACT_INFORMATION: `<h2>Contacto</h2>${sellerLines(s)}<p>Respondemos por email en días hábiles.</p>`,
    },
    regretPage: {
      handle: REGRET_PAGE_HANDLE,
      title: REGRET_LINK_TITLE,
      body: `<p>Podés arrepentirte de tu compra dentro de los ${days} días corridos, sin dar motivos, sin costo y sin registrarte.</p>
<p><a href="${esc(s.regretUrl)}" style="display:inline-block;padding:14px 22px;background:#1f4e5f;color:#fff;border-radius:8px;text-decoration:none;font-weight:600">Quiero arrepentirme de mi compra</a></p>
<p>Al enviar la solicitud te mostramos un código de seguimiento y te reintegramos el dinero por el mismo medio de pago.</p>`,
    },
  };
}

/**
 * Pushes the policies, the regret page and the footer link (idempotent). The footer link goes
 * straight to the form: "link de acceso fácil y directo desde la página de inicio".
 */
export async function syncShopLegal(shopify: ShopifyClient, s: SellerInfo): Promise<void> {
  const docs = legalDocs(s);
  for (const [type, body] of Object.entries(docs.policies))
    await shopify.setPolicy(type as ShopPolicyType, body);
  await shopify.upsertPage(docs.regretPage.handle, docs.regretPage.title, docs.regretPage.body);
  await shopify.ensureMenuLink({ title: REGRET_LINK_TITLE, type: 'HTTP', url: s.regretUrl });
}
