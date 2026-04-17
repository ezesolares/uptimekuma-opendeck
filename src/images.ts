/**
 * Genera una imagen SVG base64 para mostrar en el botón del Stream Deck / OpenDeck.
 * @param text  Texto principal (valor de la métrica, ej: "23ms", "99.8%", "DOWN")
 * @param info  Texto secundario (etiqueta de la métrica, ej: "Ping actual", "24 horas")
 * @param backgroundColor Color de fondo del botón en hexadecimal
 */
export function statusImage(
  text: string,
  info: string = '',
  backgroundColor: string = '#777777'
): string {
  // Escapar caracteres especiales para SVG
  const escapeXml = (str: string) =>
    str
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;');

  const safeText = escapeXml(text);
  const safeInfo = escapeXml(info);

  const svgXml = `<svg width="100" height="100" viewBox="0 0 100 100" xmlns="http://www.w3.org/2000/svg">
  <rect width="100%" height="100%" fill="${backgroundColor}"/>
  <text
    dominant-baseline="middle"
    stroke-width="1"
    stroke="#00000055"
    font-family="Arial, sans-serif"
    font-size="${safeInfo ? '22' : '26'}"
    font-weight="800"
    fill="white"
    text-anchor="middle"
    x="50%"
    y="${safeInfo ? '60' : '52'}">${safeText}</text>
  ${safeInfo ? `<text
    dominant-baseline="middle"
    stroke-width="0.5"
    stroke="#00000033"
    font-family="Arial, sans-serif"
    font-size="14"
    font-weight="600"
    fill="#ffffffcc"
    text-anchor="middle"
    x="50%"
    y="82">${safeInfo}</text>` : ''}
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
