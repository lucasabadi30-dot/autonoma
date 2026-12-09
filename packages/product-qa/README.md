# @autonoma/product-qa

QA determinística de productos (PROMPT_MAESTRO §12.3 y §12.5, ADR-0010): inspección de PDF (pdfjs-dist + pdf-lib: texto por página, fuentes embebidas, páginas en blanco, enlaces), índice contra páginas reales, descargos presentes, páginas útiles, similitud 5-gramas contra extractos de fuentes, `[[CHECK]]` resueltos y citas válidas. La recalculación de XLSX está en `@autonoma/template-sheets` (`validateXlsx`, LibreOffice headless).
