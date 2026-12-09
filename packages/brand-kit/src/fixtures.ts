import type { BrandIdentity } from './identity.js';

/** A valid identity for tests and previews. */
export const SAMPLE_IDENTITY: BrandIdentity = {
  name: 'Cuentas Claras',
  slug: 'cuentas-claras',
  tagline: 'Ordená la plata de tu casa, mes a mes',
  palette: {
    primary: '#1f4e5f',
    secondary: '#e8f1f2',
    accent: '#c8553d',
    background: '#fbfaf7',
    text: '#1d2327',
    success: '#2e7d4f',
    warning: '#b26a00',
    danger: '#b3261e',
  },
  fonts: { heading: 'Montserrat', body: 'Inter' },
  radius_px: 10,
  mark: { shape: 'rounded-square', initials: 'CC' },
  photo_style: 'Fotos reales de mesas de cocina, cuadernos y tickets; luz natural, sin caras.',
  voice: {
    adjectives: ['clara', 'práctica', 'cercana'],
    forbidden_words: ['millonario', 'garantizado', 'secreto'],
    sample: 'Anotá los gastos fijos primero: después vemos cuánto queda para el resto.',
  },
  do: ['Ejemplos con precios en pesos', 'Pasos cortos y concretos'],
  dont: ['Prometer ahorros garantizados', 'Mostrar testimonios'],
};
