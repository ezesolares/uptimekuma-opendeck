/**
 * Genera una imagen SVG base64 para mostrar en el botón del Stream Deck / OpenDeck.
 *
 * Regla de nombre:
 *   - Si el nombre cabe en 1 línea con fuente ≥ MIN_FONT_SIZE → 1 línea
 *   - Si requeriría fuente < MIN_FONT_SIZE → dividir en 2 líneas
 *
 * @param text  Texto principal (valor de la métrica, ej: "23ms", "99.8%", "DOWN")
 * @param info  Etiqueta del texto principal (ej: "Avg Ping", "Uptime 24h")
 * @param backgroundColor Color de fondo en hexadecimal
 * @param name  Nombre del monitor (1 o 2 renglones según longitud)
 */
export function statusImage(
  text: string,
  info: string = '',
  backgroundColor: string = '#777777',
  name: string = ''
): string {

  // ── Helpers ──────────────────────────────────────────────────────────────

  const escapeXml = (s: string) =>
    s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');

  /** Calcula el fontSize para que `str` quepa en `maxWidth` px.
   *  Estimación: cada carácter ocupa ≈ fontSize × 0.60 px (Arial). */
  function fitFontSize(str: string, maxWidth: number, max: number, min: number): number {
    if (!str) return max;
    return Math.max(min, Math.min(max, Math.floor(maxWidth / (str.length * 0.62))));
  }

  /** Divide el nombre en 2 partes intentando cortar en espacios.
   *  Si no hay espacios, corta por la mitad. */
  function splitTwo(str: string): [string, string] {
    const words = str.split(/\s+/);
    if (words.length === 1) {
      const mid = Math.ceil(str.length / 2);
      return [str.substring(0, mid), str.substring(mid)];
    }
    // Greedy: primera línea ← palabras hasta la mitad del string
    let line1 = '';
    for (let i = 0; i < words.length; i++) {
      const candidate = (line1 ? line1 + ' ' : '') + words[i];
      if (candidate.length > str.length / 2 && line1) break;
      line1 = candidate;
    }
    const line2 = str.substring(line1.length).trim();
    return [line1, line2.substring(0, 20)];
  }

  // ── Lógica de división del nombre ─────────────────────────────────────────

  const MAX_USABLE_WIDTH = 90;   // px de ancho disponible en el botón
  const MIN_FONT_1LINE   = 10;   // tamaño mínimo aceptable en 1 sola línea
  const MAX_FONT_NAME    = 13;   // tamaño máximo del nombre

  let line1 = name;
  let line2 = '';
  let nameFontSize: number;
  let twoLines = false;

  if (name) {
    const fontIf1Line = fitFontSize(name, MAX_USABLE_WIDTH, MAX_FONT_NAME, 1);

    if (fontIf1Line >= MIN_FONT_1LINE) {
      // Cabe en 1 línea con tamaño legible
      nameFontSize = fontIf1Line;
    } else {
      // Necesita 2 líneas
      [line1, line2] = splitTwo(name);
      nameFontSize = fitFontSize(
        line1.length >= line2.length ? line1 : line2,
        MAX_USABLE_WIDTH, MAX_FONT_NAME, 8
      );
      twoLines = true;
    }
  } else {
    nameFontSize = MAX_FONT_NAME;
  }

  // ── Posiciones Y dependiendo de filas de nombre ───────────────────────────

  const hasName = !!name;
  const hasInfo = !!info;

  let sepY: number, textY: number, infoY: number;

  if (!hasName) {
    sepY  = 0;
    textY = hasInfo ? 52 : 52;
    infoY = hasInfo ? 80 : 0;
  } else if (twoLines) {
    sepY  = 33;
    textY = hasInfo ? 60 : 65;
    infoY = hasInfo ? 86 : 0;
  } else {
    sepY  = 23;
    textY = hasInfo ? 57 : 62;
    infoY = hasInfo ? 83 : 0;
  }

  // Valor central adaptativo (textos como "Reconectando..." también se ajustan)
  const safeText = escapeXml(text);
  const safeInfo = escapeXml(info);
  const availableHeight = twoLines ? 65 : 72; // px usables para el valor
  const valueFontSize   = fitFontSize(text, 88, twoLines ? 20 : 24, 10);

  const safeL1 = escapeXml(line1);
  const safeL2 = escapeXml(line2);

  // ── SVG ──────────────────────────────────────────────────────────────────

  const svgXml = `<svg width="100" height="100" viewBox="0 0 100 100" xmlns="http://www.w3.org/2000/svg">
  <rect width="100%" height="100%" fill="${backgroundColor}"/>
  ${hasName ? `
  <text dominant-baseline="middle" font-family="Arial,sans-serif"
    font-size="${nameFontSize}" font-weight="700" fill="#ffffffdd"
    text-anchor="middle" x="50%" y="${twoLines ? 11 : 14}">${safeL1}</text>
  ${twoLines ? `<text dominant-baseline="middle" font-family="Arial,sans-serif"
    font-size="${nameFontSize}" font-weight="700" fill="#ffffffdd"
    text-anchor="middle" x="50%" y="24">${safeL2}</text>` : ''}
  <line x1="6" y1="${sepY}" x2="94" y2="${sepY}" stroke="#ffffff22" stroke-width="0.5"/>` : ''}
  <text dominant-baseline="middle" stroke-width="1" stroke="#00000040"
    font-family="Arial,sans-serif" font-size="${valueFontSize}" font-weight="800"
    fill="white" text-anchor="middle" x="50%" y="${textY}">${safeText}</text>
  ${hasInfo ? `<text dominant-baseline="middle" font-family="Arial,sans-serif"
    font-size="11" font-weight="600" fill="#ffffffaa"
    text-anchor="middle" x="50%" y="${infoY}">${safeInfo}</text>` : ''}
</svg>`;

  const base64 = Buffer.from(svgXml, 'utf-8').toString('base64');
  return 'data:image/svg+xml;base64,' + base64;
}

/** Paleta de colores de estado */
export const STATUS_COLORS = {
  UP:      '#2bbc5e',
  DOWN:    '#e53e3e',
  PAUSED:  '#D97706',
  WAITING: '#555555',
  ERROR:   '#9b2226',
} as const;
