// Langue de l'interface : même principe que i18n.cjs (le français du code est la clé, locales/en.json contient l'anglais).
// Elle est connue dès le chargement et ne change qu'en relançant l'application : tr() s'utilise donc partout, même hors composant.
import en from "../../locales/en.json";

export type Lang = "fr" | "en";
export const LANG: Lang = (typeof window !== "undefined" && (window as { electronAPI?: { lang?: string } }).electronAPI?.lang) === "en" ? "en" : "fr";
export const LOCALE = LANG === "en" ? "en-GB" : "fr-FR";
const dict = (LANG === "en" ? en : {}) as Record<string, string>;

const isOne = (v: unknown) => v === "" || Number(String(v).replace(/[\s\u202f\u00a0,]/g, "")) === 1;
export const fill = (s: string, args: unknown[]) => s.replace(/\{(\d+)(?:\|([^|{}]*)\|([^|{}]*))?\}/g, (m, i, one, many) => {
  if (!(i in args)) return m;
  const v = args[i];
  if (many !== undefined) return isOne(v) ? one : many;
  return v === null || v === undefined || v === false || v === true ? "" : String(v);
});

/** Espace avant « : » et « ; » : il n'existe qu'en français. */
export const NBSP = LANG === "en" ? "" : " ";

// « Annuler##défaire » : ce qui suit ## distingue deux sens d'un même mot français et n'est jamais affiché.
export function tr(fr: string, ...args: unknown[]): string {
  const s = dict[fr] ?? fr.split("##")[0];
  return args.length ? fill(s, args) : s;
}
