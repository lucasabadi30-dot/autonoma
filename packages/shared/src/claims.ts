/**
 * Detector of fabricated social proof and authority (§8.4 rule 1, §17): testimonials, invented
 * credentials or endorsements, sales/review figures, guaranteed results and income claims.
 * Deterministic and conservative: it looks for the system speaking about itself or its readers
 * ("soy nutricionista", "más de 5.000 personas ya lo usan", "— Laura, Rosario"), not for neutral
 * advice such as "consultá con un contador matriculado".
 */
export type ClaimKind =
  'testimonial' | 'credential' | 'endorsement' | 'social_proof' | 'guarantee' | 'income_claim';

export interface ClaimHit {
  kind: ClaimKind;
  /** The matched text, trimmed to 80 chars. */
  match: string;
  /** The sentence it appears in, trimmed to 240 chars (for reports and agent feedback). */
  sentence: string;
}

const PROFESSIONS =
  '(?:contador(?:a)?|nutricionista|m[eé]dic[oa]|psic[oó]log[oa]|abogad[oa]|licenciad[oa]|entrenador(?:a)?|coach|asesor(?:a)? financier[oa]|economista|terapeuta|kinesi[oó]log[oa]|especialista|expert[oa]s?|profesional(?:es)?)';
const READERS =
  '(?:personas|lectores|lectoras|clientes|clientas|familias|alumnos|alumnas|usuarios|usuarias|compradores|suscriptores|argentinos|mam[aá]s|emprendedores)';
const PATIENTS = READERS.replace('(?:', '(?:pacientes|');
const HYPOTHETICAL =
  /\b(?:supongamos|imagin[aá]|pensemos en|por ejemplo|ejemplo|hipot[eé]tic|ficticio|inventad[oa] para|caso tipo)/iu;
const OURS =
  '(?:este|esta|nuestro|nuestra|el|la)\\s+(?:libro|e-?book|gu[ií]a|m[eé]todo|planilla|programa|plan|sistema|curso|producto|calendario)';

interface Rule {
  kind: ClaimKind;
  re: RegExp;
  /** The hit is ignored when its sentence matches this (e.g. an example framed as hypothetical). */
  unless?: RegExp;
  /** Skip when a negation precedes the match in the same clause ("no promete …"). */
  negatable?: boolean;
}

const RULES: readonly Rule[] = [
  // "…" — Laura, de Rosario | "…" (Martín, 34 años)
  {
    kind: 'testimonial',
    re: /["“«][^"”»\n]{12,}["”»]\s*(?:[—–-]|\()\s*[A-ZÁÉÍÓÚÑ][a-záéíóúñ]+(?:\s+[A-ZÁÉÍÓÚÑ]\.?)?\s*(?:,|\(|\))/u,
  },
  // Laura, de Rosario (34 años), … / Martín, 41 años, cuenta que …
  {
    kind: 'testimonial',
    re: /\b[A-ZÁÉÍÓÚÑ][a-záéíóúñ]+,\s*(?:de\s+[A-ZÁÉÍÓÚÑ][\wáéíóúñ]+(?:\s+[A-ZÁÉÍÓÚÑ][\wáéíóúñ]+)?\s*,?\s*\(?\s*\d{2}\s*años|\d{2}\s*años,\s*(?:de\s+[A-ZÁÉÍÓÚÑ]|cuenta|dice|logr[oó]|nos))/u,
    unless: HYPOTHETICAL,
  },
  {
    kind: 'testimonial',
    re: /\b(?:testimonios?|casos? de [eé]xito|historias? de [eé]xito|caso real de una? (?:lector|client|alumn))/iu,
    // "No vas a encontrar testimonios acá": saying there are none is honest.
    unless: /\b(?:no|sin|ning[uú]n[oa]?|nunca|tampoco|ni)\b/iu,
  },
  {
    kind: 'testimonial',
    re: new RegExp(
      `\\b(?:mis|nuestr[oa]s)\\s+${PATIENTS}\\s+(?:ya\\s+)?(?:lograron|logran|bajaron|ahorraron|ganaron|consiguieron|cambiaron|duplicaron|transformaron|nos cuentan|dicen)`,
      'iu',
    ),
  },
  // First-person credentials: "soy nutricionista", "como contadora te recomiendo"
  {
    kind: 'credential',
    re: new RegExp(
      `\\b(?:soy|somos)\\s+(?:un[oa]?\\s+|un equipo de\\s+)?${PROFESSIONS}\\b|\\bcomo\\s+(?:tu\\s+|un[oa]?\\s+)?${PROFESSIONS}\\b[^.\\n]{0,60}\\b(?:te|les)\\s+(?:recomiendo|aconsejo|digo|sugiero|cuento|aseguro)\\b|\\ben mi (?:consultorio|pr[aá]ctica|estudio contable|experiencia (?:como|de) (?:a[nñ]os|profesional|${PROFESSIONS}))`,
      'iu',
    ),
  },
  {
    kind: 'credential',
    re: /\b(?:mis|nuestros|con m[aá]s de)\s+\d+\s+años de experiencia\b|\b(?:nuestro|un) equipo de (?:expert|especialist|profesional|nutricionist|contador|m[eé]dic)/iu,
  },
  // "Este método está avalado por …", "recomendado por nutricionistas"
  {
    kind: 'endorsement',
    re: new RegExp(
      `\\b${OURS}\\s+(?:est[aá]\\s+|fue\\s+|es\\s+)?(?:avalad|certificad|aprobad|respaldad|recomendad|validad|premiad)[oa]\\s+(?:por|en)\\b`,
      'iu',
    ),
  },
  {
    kind: 'endorsement',
    re: /\b(?:recomendad|avalad|aprobad|respaldad)[oa]s?\s+por\s+(?:m[eé]dicos|nutricionistas|expertos|especialistas|contadores|profesionales|la universidad|el ministerio)\b/iu,
  },
  // "más de 10.000 personas ya lo usan", "miles de familias confían"
  {
    kind: 'social_proof',
    re: new RegExp(
      `\\b(?:m[aá]s de\\s+[\\d.,]+(?:\\s*mil)?|\\+\\s?[\\d.,]+|miles de|cientos de|millones de)\\s+${READERS}(?:\\s+(?:felices|satisfech[oa]s|content[oa]s))?\\s+(?:ya\\s+)?(?:compraron|descargaron|usan|usaron|conf[ií]an|eligieron|lo (?:usan|eligieron|compraron)|la (?:usan|eligieron|compraron)|transformaron|lograron|aplicaron)`,
      'iu',
    ),
  },
  {
    kind: 'social_proof',
    re: /\b(?:best\s?-?seller|el m[aá]s vendido|la m[aá]s vendida|\d(?:[.,]\d)?\s*estrellas|★{3,}|\d{2,3}\s*%\s*de (?:nuestros|los) (?:lectores|clientes|usuarios|compradores)|reseñas (?:de|verificadas)|calificaci[oó]n promedio)/iu,
  },
  // Guaranteed results (a negated mention, "no promete resultados garantizados", is fine)
  {
    kind: 'guarantee',
    negatable: true,
    re: /\b(?:resultados?\s+garantizad[oa]s?|garantizamos|te garantizo|garantizad[oa]\s+(?:al|en|que)|100\s*%\s*(?:efectiv|garantizad|segur|comprobad)[oa]|sin\s+(?:falla|excepci[oó]n)\s+(?:vas|lo|la)|resultados? asegurad[oa]s?)/iu,
  },
  {
    kind: 'guarantee',
    re: /\bvas a\s+(?:bajar|perder|ganar|ahorrar|eliminar)\s+(?:hasta\s+|m[aá]s de\s+|al menos\s+)?[\d.,$]+\s*(?:kg|kilos|%|pesos|d[oó]lares|mil|usd|ars)?\s*(?:en|por|cada)\s+(?:\d+\s+)?(?:d[ií]as?|semanas?|mes(?:es)?)/iu,
  },
  // Income claims (§8.4 rule 3)
  {
    kind: 'income_claim',
    re: /\b(?:pod[eé]s|vas a|lleg[aá]s? a|empez[aá] a|logr[aá]|generar|ganar|facturar)\s+(?:ganar|generar|facturar|cobrar)?\s*(?:hasta\s+|m[aá]s de\s+)?(?:\$|usd\s?|u\$s\s?)\s?[\d.,]+(?:\s*mil)?\s*(?:por|al|cada|extra)\s*(?:mes|d[ií]a|semana)/iu,
  },
  {
    kind: 'income_claim',
    re: /\b(?:ingresos?\s+(?:pasivos?\s+)?(?:garantizad|asegurad)|libertad financiera en\s+\d+|hacete rico|ganar plata (?:f[aá]cil|r[aá]pido|desde tu casa))/iu,
  },
];

/** A negation shortly before the match, in the same clause: "no promete …", "sin …", "nunca …". */
const NEGATED = /(?:^|[^\p{L}])(?:no|sin|nunca|ni|tampoco|nadie)(?:[^\p{L}][^.,;:!?\n]{0,30})?$/iu;

function sentenceAt(text: string, start: number, end: number): string {
  const from = Math.max(text.lastIndexOf('.', start - 1), text.lastIndexOf('\n', start - 1)) + 1;
  const stops = ['.', '\n'].map((c) => text.indexOf(c, end)).filter((i) => i >= 0);
  return text.slice(from, stops.length ? Math.min(...stops) : text.length);
}

/** Every fabricated-claim pattern found in a text (at most one hit per rule). */
export function fabricatedClaims(text: string): ClaimHit[] {
  const plain = text.replace(/\[\[(?:CHECK|SRC)[^\]]*\]\]/g, '');
  const hits: ClaimHit[] = [];
  for (const { kind, re, unless, negatable } of RULES) {
    const g = new RegExp(re.source, re.flags.includes('g') ? re.flags : `${re.flags}g`);
    for (const m of plain.matchAll(g)) {
      const at = m.index;
      const sentence = sentenceAt(plain, at, at + m[0].length);
      if (unless?.test(sentence)) continue;
      if (negatable && NEGATED.test(plain.slice(Math.max(0, at - 40), at))) continue;
      hits.push({
        kind,
        match: m[0].trim().slice(0, 80),
        sentence: sentence.replace(/\s+/g, ' ').trim().slice(0, 240),
      });
      break;
    }
  }
  return hits;
}

/** Short Spanish explanation for an agent, naming what to do instead. */
export function describeClaims(hits: readonly ClaimHit[]): string {
  const what: Record<ClaimKind, string> = {
    testimonial:
      'testimonio o caso de un lector/cliente (no hay testimonios reales; si es un ejemplo, presentalo como hipotético: "Supongamos que…")',
    credential:
      'credencial del autor (el producto no tiene autor con títulos: recomendá consultar a un profesional)',
    endorsement: 'aval o recomendación de terceros al producto',
    social_proof: 'cifras de ventas, usuarios o reseñas del producto',
    guarantee: 'resultado garantizado o promesa concreta de resultado',
    income_claim: 'promesa de ingresos',
  };
  return hits.map((h) => `${what[h.kind]}: "${h.match}"`).join('; ');
}
