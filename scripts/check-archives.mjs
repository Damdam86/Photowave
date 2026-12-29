// Vérifie que les sites d'archives embarqués (data/archives.json) répondent encore. À lancer avant une version : npm run archives:check
// Une requête par site, sans suivre autre chose que les redirections. Un refus (403, 429) n'est pas une panne : le site existe.
import { readFileSync } from 'node:fs';
const { sites } = JSON.parse(readFileSync(new URL('../data/archives.json', import.meta.url), 'utf8'));
const byUrl = new Map();
for (const [code, s] of Object.entries(sites)) byUrl.set(s.url, [...(byUrl.get(s.url) || []), code]);
async function check([url, codes]) {
  for (let turn = 0; ; turn++) {
    try {
      const r = await fetch(url, { redirect: 'follow', signal: AbortSignal.timeout(20000), headers: { 'user-agent': 'Mozilla/5.0 (verification de liens)' } });
      await r.body?.cancel();
      const moved = new URL(r.url).hostname !== new URL(url).hostname;
      return { codes, url, ok: r.status < 400 || r.status === 403 || r.status === 429, text: `${r.status}${moved ? ` → ${r.url}` : ''}`, moved };
    } catch (e) { if (turn) return { codes, url, ok: false, text: e.cause?.code || e.name }; }
  }
}
const queue = [...byUrl], results = [];
await Promise.all(Array.from({ length: 10 }, async () => { while (queue.length) results.push(await check(queue.shift())); }));
results.sort((a, b) => a.codes[0].localeCompare(b.codes[0]));
for (const r of results) if (!r.ok || r.moved) console.log(`${r.ok ? 'déplacé' : 'EN PANNE'}  ${r.codes.join(', ')}  ${r.url}  ${r.text}`);
const bad = results.filter((r) => !r.ok).length;
console.log(`${results.length} sites vérifiés, ${bad} en panne, ${results.filter((r) => r.ok && r.moved).length} déplacés`);
process.exit(bad ? 1 : 0);
