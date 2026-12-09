import type { BrandIdentity } from '@autonoma/brand-kit';

/** A value the owner types into the panel when the task is done (validated there). */
export interface TaskField {
  key: 'meta_page_id' | 'meta_pixel_id' | 'instagram_user_id';
  label: string;
  /** Regex source the value must match. */
  pattern: string;
  hint: string;
  required: boolean;
}

export interface BrandTask {
  kind: string;
  title: string;
  instructions_md: string;
  dedupe_key: string;
  fields: TaskField[];
}

const META_ID = '^[0-9]{5,25}$';

/**
 * Owner tasks for a new brand (§10.4.5–6: the API cannot create Facebook Pages; one pixel per
 * brand). The instructions name what to click and what to copy back; never a secret. DNS for
 * `<slug>.<house domain>` comes with the storefront (Etapa 6), when Vercel says which record.
 */
export function brandTasks(
  id: BrandIdentity,
  brandId: string,
  houseDomain: string | null,
): BrandTask[] {
  const site = houseDomain ? `https://${id.slug}.${houseDomain}` : '(la URL llega con la tienda)';
  const kit = 'el kit de la marca (panel → Marcas → «Descargar kit»)';
  return [
    {
      kind: 'brand_facebook_page',
      title: `Crear la Página de Facebook de «${id.name}»`,
      dedupe_key: `brand:${brandId}:facebook_page`,
      instructions_md: [
        `La API de Meta no permite crear Páginas: hace falta que la crees vos (5 minutos).`,
        '',
        `1. En Facebook, menú → **Páginas** → **Crear nueva Página**.`,
        `2. Nombre: **${id.name}**. Categoría: la más cercana a «Sitio web» o «Educación».`,
        `3. Descripción: «${id.tagline}».`,
        `4. Foto de perfil: \`redes/perfil-1080.png\` y portada: \`redes/portada-1920x1080.png\` de ${kit}. Si Facebook recorta la portada, el logo queda centrado.`,
        `5. Sitio web: ${site}.`,
        `6. En **business.facebook.com → Configuración → Cuentas → Páginas**, agregá la Página al Business y asignásela al usuario del sistema «autonoma-staging».`,
        `7. Copiá el **identificador de la Página** (número largo; está en esa misma lista o en la Página → Información → Transparencia) y pegalo abajo.`,
        '',
        'No publiques nada todavía: el sistema arma las publicaciones y los anuncios después.',
      ].join('\n'),
      fields: [
        {
          key: 'meta_page_id',
          label: 'ID de la Página de Facebook',
          pattern: META_ID,
          hint: 'sólo números',
          required: true,
        },
      ],
    },
    {
      kind: 'brand_meta_pixel',
      title: `Crear el píxel (conjunto de datos) de «${id.name}»`,
      dedupe_key: `brand:${brandId}:meta_pixel`,
      instructions_md: [
        'Un píxel por marca separa el aprendizaje y el riesgo de cada una (§10.4.6).',
        '',
        '1. En **business.facebook.com → Administrador de eventos** → **Conectar orígenes de datos** → **Web**.',
        `2. Nombre: **${id.name} — web**. Sitio: ${site}.`,
        '3. Elegí configurar «manualmente / más tarde»: el código lo instala el sistema en la tienda (no hace falta tocar nada en el sitio).',
        '4. En Configuración del negocio → **Orígenes de datos → Conjuntos de datos/píxeles**, asignalo al usuario del sistema «autonoma-staging» y a la cuenta publicitaria.',
        '5. Copiá el **ID del conjunto de datos** (número largo) y pegalo abajo.',
      ].join('\n'),
      fields: [
        {
          key: 'meta_pixel_id',
          label: 'ID del píxel / conjunto de datos',
          pattern: META_ID,
          hint: 'sólo números',
          required: true,
        },
      ],
    },
    {
      kind: 'brand_instagram',
      title: `(Opcional) Instagram profesional de «${id.name}»`,
      dedupe_key: `brand:${brandId}:instagram`,
      instructions_md: [
        'Opcional: Meta permite anunciar sólo con la Página. Si querés Instagram:',
        '',
        `1. Creá una cuenta de Instagram «${id.slug.replace(/-/g, '')}» (o similar) y pasala a **cuenta profesional**.`,
        `2. Foto de perfil: \`redes/perfil-1080.png\` de ${kit}. Biografía: «${id.tagline}».`,
        '3. Vinculala a la Página de Facebook de la marca (Configuración de la Página → Instagram).',
        '4. Si ves el identificador de la cuenta de Instagram en el Business (Cuentas → Cuentas de Instagram), pegalo abajo; si no, dejalo vacío y marcá la tarea como hecha.',
      ].join('\n'),
      fields: [
        {
          key: 'instagram_user_id',
          label: 'ID de la cuenta de Instagram (opcional)',
          pattern: META_ID,
          hint: 'sólo números; podés dejarlo vacío',
          required: false,
        },
      ],
    },
  ];
}
