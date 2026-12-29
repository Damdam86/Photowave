// Vérifie que les sites d'archives embarqués (data/archives.json) répondent encore. À lancer avant une version : npm run archives:check
// Une requête par site, sans suivre autre chose que les redirections. Un refus (403, 418, 429) n'est pas une panne : le site existe.
// Un certificat incomplet non plus : les navigateurs le complètent, pas Node. Arguments facultatifs : d'autres adresses à essayer.
import { readFileSync } from 'node:fs';
const { sites } = JSON.parse(readFileSync(new URL('../data/archives.json', import.meta.url), 'utf8'));
const byUrl = new Map(process.argv.slice(2).flatMap((a) => a.split(/\s+/)).filter((u) => /^https?:/.test(u)).map((u) => [u, ['essai']]));
for (const [code, s] of Object.entries(sites)) byUrl.set(s.url, [...(byUrl.get(s.url) || []), code]);
async function check([url, codes]) {
  for (let turn = 0; ; turn++) {
    try {
      const r = await fetch(url, { redirect: 'follow', signal: AbortSignal.timeout(20000), headers: { 'user-agent': 'Mozilla/5.0 (verification de liens)' } });
      await r.body?.cancel();
      const moved = new URL(r.url).hostname !== new URL(url).hostname;
      return { codes, url, ok: r.status < 400 || [403, 418, 429].includes(r.status), text: `${r.status}${moved ? ` → ${r.url}` : ''}`, moved };
    } catch (e) { const text = e.cause?.code || e.name;
      if (text === 'UNABLE_TO_VERIFY_LEAF_SIGNATURE') return { codes, url, ok: true, text };
      if (turn) return { codes, url, ok: false, text }; }
  }
}
const queue = [...byUrl], results = [];
await Promise.all(Array.from({ length: 10 }, async () => { while (queue.length) results.push(await check(queue.shift())); }));
results.sort((a, b) => a.codes[0].localeCompare(b.codes[0]));
for (const r of results) if (!r.ok || r.moved || r.codes.includes('essai')) console.log(`${!r.ok ? 'EN PANNE' : r.moved ? 'déplacé' : 'répond'}  ${r.codes.join(', ')}  ${r.url}  ${r.text}`);
const bad = results.filter((r) => !r.ok && !r.codes.every((c) => c === 'essai')).length;
console.log(`${results.length} sites vérifiés, ${bad} en panne, ${results.filter((r) => r.ok && r.moved).length} déplacés`);
process.exit(bad ? 1 : 0);
