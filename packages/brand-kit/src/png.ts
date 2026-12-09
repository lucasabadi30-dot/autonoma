import { Resvg } from '@resvg/resvg-js';

/** Rasterize an SVG (outlines only: no fonts needed) to a PNG of the given width. */
export function svgToPng(svg: string, width: number, background?: string): Uint8Array {
  const r = new Resvg(svg, {
    fitTo: { mode: 'width', value: width },
    ...(background ? { background } : {}),
    font: { loadSystemFonts: false },
  });
  return new Uint8Array(r.render().asPng());
}
