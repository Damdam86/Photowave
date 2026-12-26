import { tr } from "@/lib/i18n";
// Apparence : palette de couleurs, taille du texte, contraste, grandes zones à cliquer. Réglages gardés dans ce navigateur (localStorage),
// appliqués dès le démarrage de l'application (et plus seulement à l'ouverture des Préférences).

export type Palette = 'dark' | 'light' | 'foret' | 'cafe' | 'canard' | 'lavande' | 'vert';
export interface Appearance { palette: Palette; textSize: 100 | 115 | 130 | 150; contrast: 'normal' | 'high'; bigTargets: boolean }

export const PALETTES: { id: Palette; label: string; light: boolean; swatch: [string, string] }[] = [
  { id: 'dark', label: tr("Tirages sombre"), light: false, swatch: ['#161513', '#ff6a4d'] },
  { id: 'foret', label: tr("Sombre forêt"), light: false, swatch: ['#0f1812', '#3fcf7a'] },
  { id: 'canard', label: tr("Bleu canard"), light: false, swatch: ['#0c1a1d', '#22c4d6'] },
  { id: 'cafe', label: tr("Café"), light: false, swatch: ['#1a130e', '#e0963a'] },
  { id: 'light', label: tr("Tirages clair"), light: true, swatch: ['#efede8', '#c23b22'] },
  { id: 'vert', label: tr("Blanc et vert"), light: true, swatch: ['#fbfdfb', '#1f8f55'] },
  { id: 'lavande', label: tr("Lavande"), light: true, swatch: ['#f6f3fc', '#7c4fe0'] },
];
export const TEXT_SIZES: { value: Appearance['textSize']; label: string }[] = [
  { value: 100, label: tr("Normal") }, { value: 115, label: tr("Grand") }, { value: 130, label: tr("Très grand") }, { value: 150, label: tr("Énorme") },
];
export const DEFAULTS: Appearance = { palette: 'dark', textSize: 100, contrast: 'normal', bigTargets: false };

const KEY = 'pw-appearance';
export function loadAppearance(): Appearance {
  try {
    const raw = localStorage.getItem(KEY);
    if (raw) {
      const o = JSON.parse(raw);
      return {
        palette: PALETTES.some((p) => p.id === o.palette) ? o.palette : DEFAULTS.palette,
        textSize: [100, 115, 130, 150].includes(o.textSize) ? o.textSize : 100,
        contrast: o.contrast === 'high' ? 'high' : 'normal', bigTargets: o.bigTargets === true,
      };
    }
    const legacy = localStorage.getItem('pw-theme');          // anciennes versions : seulement sombre / clair
    if (legacy === 'light') return { ...DEFAULTS, palette: 'light' };
  } catch { /* stockage indisponible : réglages par défaut */ }
  return { ...DEFAULTS };
}

export function applyAppearance(a: Appearance, root: HTMLElement = document.documentElement) {
  const light = PALETTES.find((p) => p.id === a.palette)?.light ?? false;
  root.classList.toggle('light', light);
  root.style.colorScheme = light ? 'light' : 'dark';
  if (a.palette === 'dark' || a.palette === 'light') root.removeAttribute('data-palette'); else root.setAttribute('data-palette', a.palette);
  root.style.fontSize = a.textSize === 100 ? '' : `${a.textSize}%`;
  if (a.contrast === 'high') root.setAttribute('data-contrast', 'high'); else root.removeAttribute('data-contrast');
  if (a.bigTargets) root.setAttribute('data-targets', 'big'); else root.removeAttribute('data-targets');
}

export function saveAppearance(a: Appearance) {
  try { localStorage.setItem(KEY, JSON.stringify(a)); localStorage.setItem('pw-theme', PALETTES.find((p) => p.id === a.palette)?.light ? 'light' : 'dark'); } catch { /* ignoré */ }
}
