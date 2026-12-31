// Fonts by the names that files give them.

/** "AvenirNext-DemiBold" is how a file names a font; "Avenir Next" is how a style sheet does. */
export function fontStack(name: string): string {
  const plain = name.replace(/["';\\<>&]/g, "").trim(), family = plain.replace(/-.*$/, "").replace(/(PS)?MT$|PS$/, "").replace(/([a-z])([A-Z])/g, "$1 $2").trim(), low = family.toLowerCase();
  const kind = /mono|courier|menlo|consol|monaco|code|andale/i.test(plain) ? "monospace" : /times|georgia|garamond|palatino|baskerville|serif|roman|caslon|didot|bodoni|cambria|hoefler|minion|charter|cochin|iowan|antiqua|century|literata|athelas|bookman|perpetua|constantia/i.test(plain) && !/sans|gothic/i.test(plain) ? "serif" : "sans-serif";
  return [...new Set([plain, family, STAND_INS[low] ?? ""])].filter(Boolean).map((f) => `'${f}'`).concat(kind).join(",");
}
/** Fonts that come with the app and take up the same room as the ones people have. */
const STAND_INS: Record<string, string> = { "times new roman": "Liberation Serif", times: "Liberation Serif", arial: "Liberation Sans", helvetica: "Liberation Sans", "helvetica neue": "Liberation Sans", courier: "Liberation Mono", "courier new": "Liberation Mono", calibri: "Carlito", "calibri light": "Carlito", aptos: "Carlito", "aptos display": "Carlito", "aptos light": "Carlito", candara: "Carlito", corbel: "Carlito", cambria: "Caladea", "cambria math": "Caladea" };
/** What a font's name says about its weight and slant. */
export const boldName = (name: string): string => (/(demi|semi)[- ]?bold/i.test(name) ? "600" : /bold|heavy|black/i.test(name) ? "700" : "");
export const slantName = (name: string): boolean => /italic|oblique/i.test(name);
