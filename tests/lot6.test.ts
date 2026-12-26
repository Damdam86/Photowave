import { describe, it, expect, beforeAll, afterAll } from "vitest";
import { createRequire } from "module";
import fs from "fs";
import os from "os";
import path from "path";

const require = createRequire(import.meta.url);

describe("lot 6 : les deux mondes ensemble", () => {
  let tmp: string, db: any, gen: any;
  const file = (n: number, date: Date | null, source: string | null = "exif") => db.upsertFile({
    album_id: 1, name: `f${n}.jpg`, path: `/x/f${n}.jpg`, size: 1, file_type: "jpg", width: 10, height: 10, modified_at: 5,
    taken_date: date ? date.getTime() : null, date_source: source, e_make: null, e_model: null, e_lens: null, location: null, gps_lat: null, gps_lon: null,
  });

  beforeAll(() => {
    tmp = fs.mkdtempSync(path.join(os.tmpdir(), "pw-l6-"));
    process.env.PHOTOBRIDGE_USER_DATA = tmp;
    delete require.cache[require.resolve("../db.cjs")];
    db = require("../db.cjs");
    gen = db.gen;
    db.addAlbum("/x", "x");
  });
  afterAll(() => {
  try { db.sqlite.close(); } catch { /* déjà fermée */ }   // Windows refuse de supprimer une base encore ouverte
  fs.rmSync(tmp, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 });
});

  it("âge à la date d'une photo : avant ou après l'anniversaire", () => {
    const p = gen.createPerson({ name: "Léa Test", birth_date: "12 juin 1990" });
    const row = db.sqlite.prepare("SELECT birth_from, birth_to FROM people WHERE id = ?").get(p.id);
    expect(gen.ageAt(row, new Date(2020, 5, 11).getTime())).toBe(29);
    expect(gen.ageAt(row, new Date(2020, 5, 12).getTime())).toBe(30);
    const approx = gen.createPerson({ name: "Vers Test", birth_date: "1950" });
    expect(gen.ageAt(db.sqlite.prepare("SELECT birth_from, birth_to FROM people WHERE id = ?").get(approx.id), new Date(1980, 0, 1).getTime())).toBe(30);
    expect(gen.ageAt({ birth_from: null, birth_to: null }, Date.now())).toBeNull();
  });

  it("personnes d'une photo : âge, et alerte seulement si la date est fiable", () => {
    const lea = gen.createPerson({ name: "Zoé Photo", birth_date: "1990" });
    const old = file(1, new Date(1985, 5, 1), "exif");
    const guessed = file(2, new Date(1985, 5, 1), "file");
    const ok = file(3, new Date(2000, 5, 1), "exif");
    for (const f of [old, guessed, ok]) gen.linkFile({ file_id: f, person_id: lea.id });
    const a = gen.peopleOnFile(old)[0], b = gen.peopleOnFile(guessed)[0], c = gen.peopleOnFile(ok)[0];
    expect(a.warning).toBe("before-birth");
    expect(a.age).toBeNull();
    expect(b.warning).toBeNull();            // date devinée : pas d'accusation
    expect(c).toMatchObject({ age: 10, warning: null, dateReliable: true });
    expect(gen.peopleOnFile(99999)).toEqual([]);
  });

  it("frise d'une personne : photos classées par date, avec l'âge", () => {
    const p = gen.createPerson({ name: "Marc Frise", birth_date: "1 janvier 1980" });
    const f = [file(10, new Date(1981, 0, 2)), file(11, new Date(1990, 0, 2)), file(12, new Date(2020, 0, 2))];
    f.forEach((id) => gen.linkFile({ file_id: id, person_id: p.id }));
    const t = gen.personPhotoTimeline(p.id);
    expect(t.person).toMatchObject({ name: "Marc Frise", birthYear: 1980 });
    expect(t.photos.map((x: any) => x.age)).toEqual([1, 10, 40]);
    expect(t.photos.map((x: any) => x.year)).toEqual([1981, 1990, 2020]);
    expect(gen.personPhotoTimeline("inconnu").person).toBeNull();
  });

  it("événements ↔ photos : rattacher, compter, filtrer, détacher", () => {
    const p = gen.createPerson({ name: "Noce Test" });
    const ev = gen.createEvent({ person_id: p.id, event_type: "marriage", event_date: "18 juin 1988", place_label: "Dijon" });
    const a = file(20, new Date(1988, 5, 18)), b = file(21, new Date(1988, 5, 18)), c = file(22, new Date(1999, 0, 1));
    expect(gen.linkEventFiles(ev.id, [a, b])).toBe(2);
    expect(gen.linkEventFiles(ev.id, [a, 99999])).toBe(0);          // déjà lié / photo inconnue : rien d'ajouté
    expect(gen.eventPhotoCounts(p.id)[ev.id]).toBe(2);
    expect(gen.eventInfo(ev.id)).toMatchObject({ person_name: "Noce Test", photo_count: 2, place_label: "Dijon" });
    const inEvent = db.listFiles(null, { limit: 100, filter: { eventId: ev.id } }).map((f: any) => f.id).sort();
    expect(inEvent).toEqual([a, b].sort());
    expect(inEvent).not.toContain(c);
    expect(gen.unlinkEventFile(ev.id, a)).toBe(true);
    expect(gen.eventPhotoCounts(p.id)[ev.id]).toBe(1);
    expect(() => gen.linkEventFiles("nope", [a])).toThrow();
    gen.deleteEvent(ev.id);                                           // supprimer l'événement n'efface aucune photo
    expect(db.listFiles(null, { limit: 100, filter: {} }).some((f: any) => f.id === b)).toBe(true);
  });

  it("accueil « à faire » : photos à identifier, à dater, anniversaires, « il y a N ans »", () => {
    const today = new Date(2026, 10, 7);
    gen.createPerson({ name: "Fête Test", birth_date: "10 novembre 1960" });
    file(30, new Date(2016, 10, 7), "exif");        // il y a 10 ans, jour pour jour
    file(31, new Date(2016, 10, 20), "exif");       // hors fenêtre
    file(32, new Date(2016, 10, 7), "file");        // date devinée : ne doit pas apparaître
    const t = db.homeTodo({ today });
    expect(t.people).toBeGreaterThan(0);
    expect(t.toIdentify).toBeGreaterThan(0);
    expect(t.undated).toBeGreaterThan(0);
    expect(t.birthdays.some((b: any) => b.name === "Fête Test" && b.inDays === 3 && b.age === 66)).toBe(true);
    const names = t.onThisDay.map((x: any) => x.name);
    expect(names).toContain("f30.jpg");
    expect(names).not.toContain("f31.jpg");
    expect(names).not.toContain("f32.jpg");
    expect(t.onThisDay.find((x: any) => x.name === "f30.jpg").yearsAgo).toBe(10);
  });
});
