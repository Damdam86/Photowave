import { GENEART_READY } from "@/lib/geneart";
import { tr } from "@/lib/i18n";
import { useEffect, useState } from "react";
import { useNavigate } from "react-router-dom";
import { CalendarClock, Cake, ScanFace, AlertTriangle, History, Copy, CheckCircle2, X, Images, TreePine, Printer, ClipboardList } from "lucide-react";
import { api, HomeTodo as Todo } from "@/lib/api";
import { PhotoThumb } from "@/components/PhotoThumb";

const HELP_KEY = "pw-help-dismissed";
const readFlag = () => { try { return localStorage.getItem(HELP_KEY) === "1"; } catch { return false; } };

function Row({ icon: Icon, tone, children, onClick }: { icon: any; tone: string; children: React.ReactNode; onClick: () => void }) {
  return (
    <button type="button" onClick={onClick} className="w-full flex items-center gap-3 text-left rounded-lg px-3 py-2.5 hover:bg-muted/50 transition-colors">
      <span className="rounded-lg p-2 shrink-0" style={{ background: 'hsl(var(--muted))', color: tone }}><Icon className="h-4 w-4" /></span>
      <span className="text-sm text-foreground">{children}</span>
    </button>
  );
}

/** Accueil : ce qui mérite d'être fait aujourd'hui, et comment les « deux mondes » (photos, famille) s'articulent. */
export function HomeTodo() {
  const navigate = useNavigate();
  const [todo, setTodo] = useState<Todo | null>(null);
  const [helpDismissed, setHelpDismissed] = useState(readFlag);

  useEffect(() => { api.homeTodo().then((r) => r.success && setTodo(r.todo)).catch(() => {}); }, []);
  if (!todo) return null;

  const plural = (n: number, one: string, many: string) => `${n} ${n > 1 ? many : one}`;
  const rows: React.ReactNode[] = [];
  const today = todo.birthdays.filter((b) => b.inDays === 0);
  today.forEach((b) => rows.push(
    <Row key={`b0-${b.personId}`} icon={Cake} tone="hsl(var(--muted-foreground))" onClick={() => navigate(`/family?person=${b.personId}`)}>
      <strong>{tr("Aujourd'hui : anniversaire de {0}", b.name)}</strong> — {b.dead ? tr("aurait {0} ans", b.age) : tr("{0} ans", b.age)}
    </Row>));
  todo.birthdays.filter((b) => b.inDays > 0).slice(0, 2).forEach((b) => rows.push(
    <Row key={`b-${b.personId}`} icon={Cake} tone="hsl(var(--muted-foreground))" onClick={() => navigate(`/family?person=${b.personId}`)}>
      {tr("Anniversaire de")}{" "}<strong>{b.name}</strong> {b.inDays === 1 ? tr("demain") : tr("dans {0} jours", b.inDays)} ({b.dead ? tr("aurait {0} ans", b.age) : tr("{0} ans", b.age)})
    </Row>));
  if (todo.toIdentify > 0) rows.push(
    <Row key="id" icon={ScanFace} tone="hsl(var(--muted-foreground))" onClick={() => navigate("/library?noPeople=1")}>
      <strong>{plural(todo.toIdentify, tr("photo"), tr("photos"))}</strong>{" "}{tr("sans personne identifiée — dites qui est dessus pour les retrouver dans l'arbre")}
    </Row>);
  if (todo.undated > 0) rows.push(
    <Row key="dt" icon={CalendarClock} tone="hsl(var(--muted-foreground))" onClick={() => navigate("/library?undated=1")}>
      <strong>{plural(todo.undated, tr("photo"), tr("photos"))}</strong>{" "}{tr("à dater (scans, photos sans date de prise de vue)")}
    </Row>);
  if (todo.openResearch > 0) rows.push(
    <Row key="rs" icon={ClipboardList} tone="hsl(var(--muted-foreground))" onClick={() => navigate("/family")}>
      <strong>{plural(todo.openResearch, tr("recherche"), tr("recherches"))}</strong>{" "}{tr("en cours dans votre journal")}
    </Row>);
  if (todo.toResearch > 0) rows.push(
    <Row key="tr" icon={TreePine} tone="hsl(var(--muted-foreground))" onClick={() => navigate("/family/todo?tab=ancestors")}>
      <strong>{plural(todo.toResearch, tr("ancêtre"), tr("ancêtres"))}</strong>{" "}{tr("à rechercher (parents inconnus)")}
    </Row>);
  if (todo.issues > 0) rows.push(
    <Row key="is" icon={AlertTriangle} tone="hsl(var(--destructive))" onClick={() => navigate("/family/todo?tab=issues")}>
      <strong>{plural(todo.issues, tr("incohérence"), tr("incohérences"))}</strong>{" "}{tr("à vérifier dans l'arbre")}
    </Row>);
  if (todo.duplicates > 0) rows.push(
    <Row key="du" icon={Copy} tone="hsl(var(--muted-foreground))" onClick={() => navigate("/family/todo?tab=duplicates")}>
      <strong>{plural(todo.duplicates, tr("doublon possible"), tr("doublons possibles"))}</strong>{" "}{tr("entre fiches de personnes")}
    </Row>);

  return (
    <div className="space-y-4">
      <div className="card-dark rounded-xl p-5" aria-label={tr("À faire")}>
        <div className="flex items-center gap-2 mb-2">
          {rows.length === 0 ? <CheckCircle2 className="h-4 w-4 text-green-500" /> : <CalendarClock className="h-4 w-4 text-brand" />}
          <h2 className="text-sm font-semibold text-foreground">{rows.length === 0 ? tr("Tout est à jour") : tr("À faire")}</h2>
        </div>
        {rows.length === 0
          ? <p className="text-sm text-muted-foreground">{tr("Rien d'urgent : vos photos sont datées et identifiées, votre arbre est cohérent.")}</p>
          : <div className="-mx-1">{rows}</div>}

        {todo.onThisDay.length > 0 && (
          <div className="mt-4 pt-4 border-t border-border">
            <div className="flex items-center gap-2 mb-2"><History className="h-4 w-4 text-brand" /><h3 className="text-sm font-semibold">{tr("Il y a quelques années, ces jours-ci")}</h3></div>
            <div className="flex gap-2 overflow-x-auto pb-1">
              {todo.onThisDay.map((p) => (
                <button key={p.id} type="button" onClick={() => navigate("/library")} className="shrink-0 text-left" title={p.name}>
                  <div className="w-24 h-24 rounded-lg overflow-hidden bg-muted"><PhotoThumb fileId={p.id} alt={p.name} className="w-full h-full object-cover" /></div>
                  <div className="text-[11px] text-muted-foreground mt-1">{tr("il y a {0} an{1}", p.yearsAgo, p.yearsAgo > 1 ? "s" : "")}</div>
                </button>
              ))}
            </div>
          </div>
        )}
      </div>

      {!helpDismissed && (
        <div className="card-dark rounded-xl p-5 border border-brand/30 relative" data-testid="help">
          <button type="button" aria-label={tr("Masquer l'aide")} className="absolute top-3 right-3 text-muted-foreground hover:text-foreground"
            onClick={() => { try { localStorage.setItem(HELP_KEY, "1"); } catch { /* ignoré */ } setHelpDismissed(true); }}>
            <X className="h-4 w-4" />
          </button>
          <h2 className="text-sm font-semibold mb-1">{tr("Comment ça marche ?")}</h2>
          <p className="text-sm text-muted-foreground mb-3">{tr("PhotoWave réunit deux mondes qui se nourrissent l'un l'autre : vos")}{" "}<strong>{tr("photos")}</strong>{" "}{tr("et votre")}{" "}<strong>{tr("famille")}</strong>{tr(". Une même personne est à la fois sur vos photos et dans votre arbre.")}</p>
          <div className="grid gap-3 md:grid-cols-3 text-sm">
            <div className="flex gap-2"><Images className="h-4 w-4 mt-0.5 text-brand shrink-0" /><div><strong>{tr("1. Rangez vos photos.")}</strong><br /><span className="text-muted-foreground">{tr("Mots-clés (« montagne »), albums qui se remplissent seuls, dates.")}</span></div></div>
            <div className="flex gap-2"><TreePine className="h-4 w-4 mt-0.5 text-brand shrink-0" /><div><strong>{tr("2. Dites qui est dessus.")}</strong><br /><span className="text-muted-foreground">{tr("Ouvrez une photo et nommez les personnes : elles rejoignent l'arbre, avec leur âge sur chaque photo.")}</span></div></div>
            <div className="flex gap-2"><Printer className="h-4 w-4 mt-0.5 text-brand shrink-0" /><div><strong>{tr("3. Transmettez.")}</strong><br /><span className="text-muted-foreground">{GENEART_READY ? tr("Faites une affiche de votre arbre avec GeneArt (seule étape payante : l'impression).") : tr("Créez un livre de famille ou un arbre en PDF, à lire, à offrir ou à imprimer.")}</span></div></div>
          </div>
        </div>
      )}
    </div>
  );
}
