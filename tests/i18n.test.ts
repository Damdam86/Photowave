import { afterEach, describe, expect, it } from 'vitest';
import { createRequire } from 'node:module';
import fs from 'node:fs';
import path from 'node:path';
import ts from 'typescript';
import { PHOTO_DDL } from './helpers/schema';
import { fill as fillUi } from '../src/lib/i18n';

const require = createRequire(import.meta.url);
const i18n = require('../i18n.cjs');
const fuzzy = require('../fuzzyDate.cjs');
const en = JSON.parse(fs.readFileSync('locales/en.json', 'utf8')) as Record<string, string>;

const walk = (d: string): string[] => fs.readdirSync(d, { withFileTypes: true }).flatMap((e) => (e.isDirectory() ? walk(`${d}/${e.name}`) : /\.(tsx?|cjs)$/.test(e.name) ? [`${d}/${e.name}`] : []));
const files = [...walk('src'), ...['ai', 'faces', 'geneart'].flatMap(walk), ...fs.readdirSync('.').filter((f) => /\.cjs$/.test(f))];
const calls: { key: string | null; args: number; at: string }[] = [];
for (const f of files) {
  if (/i18n\.(ts|cjs)$/.test(f)) continue;
  const src = ts.createSourceFile(f, fs.readFileSync(f, 'utf8'), 99, true, f.endsWith('x') ? ts.ScriptKind.TSX : ts.ScriptKind.TS);
  const visit = (n: ts.Node) => {
    if (ts.isCallExpression(n) && n.expression.getText() === 'tr') {
      const a = n.arguments[0];
      if (ts.isStringLiteralLike(a)) calls.push({ key: a.text, args: n.arguments.length - 1, at: `${path.basename(f)}:${src.getLineAndCharacterOfPosition(n.getStart()).line + 1}` });
    }
    ts.forEachChild(n, visit);
  };
  visit(src);
}

afterEach(() => { i18n.setLang('fr'); });

describe('traduction anglaise', () => {
  it('chaque texte de l’application a sa traduction', () => {
    expect(calls.length).toBeGreaterThan(2000);
    expect(calls.filter((c) => c.key !== null && !(c.key in en)).map((c) => `${c.at} ${c.key}`)).toEqual([]);
  });
  it('les variables utilisées dans la traduction sont bien fournies', () => {
    const bad = calls.filter((c) => [...(en[c.key!] ?? '').matchAll(/\{(\d+)[|}]/g)].some((m) => Number(m[1]) >= c.args));
    expect(bad.map((c) => `${c.at} ${c.key}`)).toEqual([]);
  });
  it('aucune traduction n’est restée en français', () => {
    const FR = /[«»]|\b(le|la|les|des|une|du|et|ou|vous|votre|vos|pour|dans|sur|avec|aucune?|est|sont|personnes?|supprimer|ajouter)\b/i;
    expect(Object.entries(en).filter(([, v]) => FR.test(v.replace(/AD du Rhône|Saône-et-Loire/g, ''))).map(([k, v]) => `${k} → ${v}`)).toEqual([]);
  });
  it('singulier et pluriel, à l’identique dans les deux moitiés de l’application', () => {
    for (const fill of [i18n.fill, fillUi]) {
      expect(fill('{0} {0|photo|photos}', [1])).toBe('1 photo');
      expect(fill('{0} {0|photo|photos}', [0])).toBe('0 photos');
      expect(fill('{0} {0|photo|photos}', ['1 234'])).toBe('1 234 photos');
      expect(fill('{0|profile|profiles}', [''])).toBe('profile');
      expect(fill('{0|profile|profiles}', ['s'])).toBe('profiles');
      expect(fill('{date} {0}', [null])).toBe('{date} ');
    }
  });
  it('langue : choix enregistré, sinon celle de l’ordinateur', () => {
    expect(i18n.pickLang(null, 'fr-CA')).toBe('fr');
    expect(i18n.pickLang(null, 'de-DE')).toBe('en');
    expect(i18n.pickLang('fr', 'en-US')).toBe('fr');
    expect(i18n.pickLang('xx', undefined)).toBe('fr');
  });
});

describe('dates', () => {
  it('une date écrite dans une langue est relue à l’identique dans l’autre', () => {
    for (const d of ['12 juin 1987', '1er mars 1900', 'vers 1950', 'avant 1900', 'après 4 mai 1920', 'entre 1940 et 1945', 'juin 1890', '1870', 'été 1962']) {
      i18n.setLang('fr'); const a = fuzzy.parseDate(d);
      i18n.setLang('en'); const text = fuzzy.toText(d); const b = fuzzy.parseDate(text);
      expect([text, b.from, b.to]).toEqual([text, a.from, a.to]);
      expect(text).not.toMatch(/vers|avant|entre|juin|mai/);
    }
    expect(fuzzy.toText('vers juin 1950')).toBe('about June 1950');
  });
});

describe('arbre en anglais', () => {
  const setup = () => {
    const Database = require('better-sqlite3');
    const { migrate } = require('../migrations.cjs');
    const db = new Database(':memory:'); db.pragma('foreign_keys = ON'); db.exec(PHOTO_DDL); migrate(db);
    const gen = require('../genealogy.cjs')(db);
    return { db, gen };
  };
  it('biographie, fiche et parenté', () => {
    const { db, gen } = setup();
    const P = (name: string, x: object): string => gen.createPerson({ name, ...x }).id;
    const dad = P('Paul Moreau', { gender: 'M', birth_date: '1870' });
    const lea = P('Léa Moreau', { gender: 'F', birth_date: '12 juin 1900', birth_place: 'Mâcon', death_date: '3 mai 1980', profession: 'Institutrice' });
    const tom = P('Tom Moreau', { gender: 'M', birth_date: '1902' });
    const zoe = P('Zoé Moreau', { gender: 'F', birth_date: '1930' });
    gen.addParent(dad, lea); gen.addParent(dad, tom); gen.addParent(tom, zoe);
    i18n.setLang('en');
    const { createReports, renderHtml } = require('../reports.cjs');
    const r = createReports(gen, db);
    const bio = r.biography(lea).blocks[0].text;
    expect(bio).toContain('Léa Moreau was born on 12 June 1900 in Mâcon, daughter of Paul Moreau.');
    expect(bio).toContain('She had 1 brother: Tom Moreau.');
    expect(bio).toContain('She died on 3 May 1980, aged 79.');
    const html = renderHtml(r.personSheet(lea));
    expect(html).toContain('<html lang="en">');
    expect(html).not.toMatch(/Naissance|Décès|Sexe|Établi/);
    const tools = gen;
    expect(tools.kinship(lea, zoe).text).toBe('Léa Moreau is Zoé Moreau’s aunt.');
    expect(tools.kinship(zoe, dad).text).toBe('Zoé Moreau is Paul Moreau’s granddaughter.');
    db.close();
  });
  it('un rôle tapé en anglais est enregistré comme en français', () => {
    i18n.setLang('en');
    const { db, gen } = setup();
    const a = gen.createPerson({ name: 'Léa Moreau' }).id; const b = gen.createPerson({ name: 'Tom Moreau' }).id;
    const ev = gen.createEvent({ person_id: a, event_type: 'baptism' });
    expect(gen.addEventPerson(ev.id, b, 'Godfather')[0].role).toBe('parrain');
    expect(gen.addEventPerson(ev.id, b, 'neighbour')[0].role).toBe('neighbour');
    db.close();
  });
  it('un même mot français peut avoir deux traductions', () => {
    i18n.setLang('en');
    expect([i18n.tr('Annuler'), i18n.tr('Annuler##défaire')]).toEqual(['Cancel', 'Undo']);
    i18n.setLang('fr');
    expect(i18n.tr('Annuler##défaire')).toBe('Annuler');
  });
});
