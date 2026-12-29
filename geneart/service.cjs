// Orchestration « envoyer une affiche à GeneArt » : construire, joindre les portraits, déposer, téléverser.
// Les dépendances (client, fabrique de portraits) sont injectées : testable sans Electron ni réseau.
const { tr } = require('../i18n.cjs');
const crypto = require('crypto');
const { buildProject } = require('./projectBuilder.cjs');
const { validateProject } = require('./projectSpec.cjs');

const sha256 = (buf) => crypto.createHash('sha256').update(buf).digest('hex');
const label = (p) => [p.given, p.surname].filter(Boolean).join(' ').trim() || tr("(sans nom)");

/** @param source  rend { sqlite, gen } à chaque appel : la base sans ce qui est privé. */
function createService({ db, gen, source = () => ({ sqlite: db, gen }), client, makePortrait, appVersion = '0.3.0' }) {
  /** Ce qui serait envoyé, sans rien envoyer. */
  function preview(options) {
    const v = source(), r = buildProject(v.sqlite, v.gen, { ...options, appVersion });
    return {
      summary: r.summary,
      warnings: r.warnings,
      people: r.project.people.map((p) => ({ id: p.id, label: label(p), born: p.birth?.year ?? null, died: p.death?.year ?? null, living: !!p.living })),
      portraits: r.portraitPlan.map((x) => ({ person: x.person, dpi: x.quality.dpi, level: x.quality.level })),
    };
  }

  /**
   * @returns { projectId, editUrl, filled, uploaded, failed:[{mediaId,reason}], skippedPortraits:[{person,reason}] }
   * Les portraits qui n'ont pas pu être préparés ou téléversés n'empêchent pas l'envoi de l'arbre.
   */
  async function send(options, { onProgress = () => {} } = {}) {
    onProgress({ step: 'build' });
    const v = source(), built = buildProject(v.sqlite, v.gen, { ...options, appVersion });
    const project = built.project;

    const blobs = new Map(), skippedPortraits = [];
    let n = 0;
    for (const plan of built.portraitPlan) {
      onProgress({ step: 'portraits', done: n++, total: built.portraitPlan.length });
      try {
        const img = await makePortrait(plan.face);
        const entry = { id: plan.mediaId, kind: 'portrait', person: plan.person, mime: img.mime, bytes: img.bytes.length, sha256: sha256(img.bytes), width: img.width, height: img.height };
        (project.media ||= []).push(entry);
        project.people.find((p) => p.id === plan.person).portrait = plan.mediaId;
        blobs.set(plan.mediaId, img);
      } catch (err) {
        skippedPortraits.push({ person: plan.person, reason: err.message });
      }
    }

    const check = validateProject(project);
    if (!check.ok) throw new Error(tr("Projet invalide : {0} — {1}", check.errors[0].path, check.errors[0].message));

    onProgress({ step: 'create' });
    const created = await client.createProject(project);

    const failed = [];
    let uploaded = 0, done = 0;
    for (const m of project.media || []) {
      onProgress({ step: 'upload', done: done++, total: project.media.length });
      try { await client.uploadMedia(created.id, m.id, blobs.get(m.id).bytes, m.mime); uploaded++; }
      catch (err) { failed.push({ mediaId: m.id, reason: err.message }); }
    }
    onProgress({ step: 'done' });
    return { projectId: created.id, editUrl: created.editUrl, filled: created.filled, uploaded, failed, skippedPortraits, summary: built.summary };
  }

  return { preview, send };
}

module.exports = createService;
