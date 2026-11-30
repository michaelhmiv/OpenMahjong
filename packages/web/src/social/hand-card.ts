/**
 * Client-side SVG generator for shareable winning-hand summary cards (#118).
 *
 * Produces a self-contained, dark-theme vector card displaying:
 * - Variant badge (Riichi, HKOS, MCR, Taiwanese, American, British, Panama, Filipino)
 * - Winner name & seat wind
 * - Concealed tiles, open melds, and highlighted winning tile
 * - Yaku / Fan / American card line badges
 * - Final score / points summary
 */

export interface WinningHandCardData {
  variantLabel: string;
  winnerName: string;
  seatWind?: string;
  winType?: string;
  /** Concealed hand tile codes (e.g. `"1m"`, `"5p"`, `"7z"`). */
  concealedTiles: readonly string[];
  /** Open meld tile groups (e.g. `[["2s", "3s", "4s"]]`). */
  melds?: readonly (readonly string[])[];
  /** Winning tile code displayed with accent highlight. */
  winningTile: string;
  /** Yaku names, fan items, or American Mahjong card line description. */
  patterns: readonly string[];
  /** Primary score headline (e.g. `"12,000 pts · Haneman"` or `"25 pts · Consecutive Runs"`). */
  scoreHeadline: string;
  /** Optional subtitle (e.g. `"6 Han · 30 Fu"` or `"Self-drawn"`). */
  scoreDetail?: string;
  /** Optional footer text (defaults to `"OpenMahjong · openmahjong.app"`). */
  footer?: string;
}

function escapeXml(value: string): string {
  return value
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

function tileGlyphAndColor(code: string): { top: string; bottom: string; accent: string } {
  const clean = code.trim().toLowerCase();
  const suited = /^([0-9])([mps])$/.exec(clean);
  if (suited) {
    const num = suited[1] === "0" ? "5★" : suited[1]!;
    const suit = suited[2]!;
    if (suit === "m") return { top: num, bottom: "萬", accent: "#c81e1e" };
    if (suit === "p") return { top: num, bottom: "筒", accent: "#1d4ed8" };
    return { top: num, bottom: "索", accent: "#15803d" };
  }
  const honors: Record<string, { top: string; bottom: string; accent: string }> = {
    "1z": { top: "東", bottom: "E", accent: "#1f2937" },
    "2z": { top: "南", bottom: "S", accent: "#1f2937" },
    "3z": { top: "西", bottom: "W", accent: "#1f2937" },
    "4z": { top: "北", bottom: "N", accent: "#1f2937" },
    "5z": { top: "白", bottom: "Wh", accent: "#374151" },
    "6z": { top: "發", bottom: "Gr", accent: "#15803d" },
    "7z": { top: "中", bottom: "Rd", accent: "#c81e1e" },
    flower: { top: "花", bottom: "Fl", accent: "#b45309" },
    joker: { top: "★", bottom: "JK", accent: "#7c3aed" },
  };
  return honors[clean] ?? { top: clean.slice(0, 2).toUpperCase(), bottom: "", accent: "#1f2937" };
}

function renderTileSvg(
  code: string,
  x: number,
  y: number,
  w: number,
  h: number,
  highlight: boolean,
): string {
  const { top, bottom, accent } = tileGlyphAndColor(code);
  const stroke = highlight ? "#f59e0b" : "#cbd5e1";
  const strokeWidth = highlight ? 2.5 : 1.2;
  return (
    `<g transform="translate(${x},${y})">` +
    `<rect width="${w}" height="${h}" rx="6" fill="#fafaf9" stroke="${stroke}" stroke-width="${strokeWidth}"/>` +
    `<text x="${w / 2}" y="${h * 0.48}" text-anchor="middle" font-family="system-ui, -apple-system, sans-serif" ` +
    `font-size="${Math.round(w * 0.44)}" font-weight="700" fill="${accent}">${escapeXml(top)}</text>` +
    (bottom
      ? `<text x="${w / 2}" y="${h * 0.8}" text-anchor="middle" font-family="system-ui, -apple-system, sans-serif" ` +
        `font-size="${Math.round(w * 0.27)}" font-weight="600" fill="#475569">${escapeXml(bottom)}</text>`
      : "") +
    `</g>`
  );
}

/** Renders a shareable 960×540 SVG winning-hand summary card. */
export function renderWinningHandCardSvg(data: WinningHandCardData): string {
  const width = 960;
  const height = 540;
  const tileW = 46;
  const tileH = 66;
  const gap = 5;
  const groupGap = 14;

  const tilesMarkup: string[] = [];
  let cursorX = 44;
  const tileY = 172;

  for (const t of data.concealedTiles) {
    tilesMarkup.push(renderTileSvg(t, cursorX, tileY, tileW, tileH, false));
    cursorX += tileW + gap;
  }

  // Highlighted winning tile slightly separated from concealed tiles.
  cursorX += groupGap - gap;
  tilesMarkup.push(renderTileSvg(data.winningTile, cursorX, tileY - 6, tileW, tileH, true));
  cursorX += tileW + groupGap;

  if (data.melds && data.melds.length > 0) {
    for (const meld of data.melds) {
      for (const t of meld) {
        if (cursorX + tileW > width - 40) break;
        tilesMarkup.push(renderTileSvg(t, cursorX, tileY, tileW, tileH, false));
        cursorX += tileW + gap;
      }
      cursorX += groupGap - gap;
    }
  }

  // Pattern pills (up to 6 visible, with "+N more" overflow pill).
  const shownPatterns = data.patterns.slice(0, 6);
  const overflow = data.patterns.length - shownPatterns.length;
  const pills = overflow > 0 ? [...shownPatterns, `+${overflow} more`] : shownPatterns;

  const pillMarkup: string[] = [];
  let pillX = 44;
  let pillY = 282;
  for (const label of pills) {
    const estWidth = Math.max(76, Math.min(280, label.length * 9.5 + 28));
    if (pillX + estWidth > width - 44) {
      pillX = 44;
      pillY += 42;
    }
    pillMarkup.push(
      `<g transform="translate(${pillX},${pillY})">` +
        `<rect width="${estWidth}" height="32" rx="16" fill="#1e293b" stroke="#334155" stroke-width="1"/>` +
        `<text x="${estWidth / 2}" y="21" text-anchor="middle" font-family="system-ui, -apple-system, sans-serif" ` +
        `font-size="14" font-weight="600" fill="#e2e8f0">${escapeXml(label)}</text>` +
        `</g>`,
    );
    pillX += estWidth + 10;
  }

  const subtitleParts = [data.seatWind, data.winType].filter(Boolean).join(" · ");
  const footer = data.footer ?? "OpenMahjong · openmahjong.app";

  return (
    `<svg xmlns="http://www.w3.org/2000/svg" role="img" aria-label="${escapeXml(`${data.winnerName} winning hand — ${data.scoreHeadline}`)}" ` +
    `width="${width}" height="${height}" viewBox="0 0 ${width} ${height}">` +
    `<defs>` +
    `<linearGradient id="om-bg" x1="0" y1="0" x2="1" y2="1">` +
    `<stop offset="0%" stop-color="#0f172a"/><stop offset="100%" stop-color="#132a24"/>` +
    `</linearGradient>` +
    `</defs>` +
    `<rect width="${width}" height="${height}" rx="20" fill="url(#om-bg)"/>` +
    `<rect x="16" y="16" width="${width - 32}" height="${height - 32}" rx="14" fill="none" stroke="#1e3a34" stroke-width="1.5"/>` +
    // Variant badge
    `<rect x="44" y="42" width="180" height="30" rx="15" fill="#065f46"/>` +
    `<text x="134" y="62" text-anchor="middle" font-family="system-ui, -apple-system, sans-serif" ` +
    `font-size="13" font-weight="700" letter-spacing="0.06em" fill="#d1fae5">${escapeXml(data.variantLabel.toUpperCase())}</text>` +
    // Winner headline
    `<text x="44" y="114" font-family="system-ui, -apple-system, sans-serif" font-size="30" font-weight="800" fill="#f8fafc">${escapeXml(data.winnerName)}</text>` +
    (subtitleParts
      ? `<text x="44" y="142" font-family="system-ui, -apple-system, sans-serif" font-size="16" font-weight="500" fill="#94a3b8">${escapeXml(subtitleParts)}</text>`
      : "") +
    // Tiles row
    tilesMarkup.join("") +
    // Patterns
    pillMarkup.join("") +
    // Score footer strip
    `<rect x="44" y="392" width="${width - 88}" height="84" rx="12" fill="#0b1324" stroke="#1e293b" stroke-width="1"/>` +
    `<text x="68" y="432" font-family="system-ui, -apple-system, sans-serif" font-size="26" font-weight="800" fill="#fbbf24">${escapeXml(data.scoreHeadline)}</text>` +
    (data.scoreDetail
      ? `<text x="68" y="458" font-family="system-ui, -apple-system, sans-serif" font-size="15" font-weight="500" fill="#cbd5e1">${escapeXml(data.scoreDetail)}</text>`
      : "") +
    `<text x="${width - 44}" y="508" text-anchor="end" font-family="system-ui, -apple-system, sans-serif" font-size="13" font-weight="600" fill="#64748b">${escapeXml(footer)}</text>` +
    `</svg>`
  );
}

/** Encodes the winning-hand card SVG as a UTF-8 data URL suitable for `<img>` or download links. */
export function renderWinningHandCardDataUrl(data: WinningHandCardData): string {
  return `data:image/svg+xml;charset=utf-8,${encodeURIComponent(renderWinningHandCardSvg(data))}`;
}
