import { tr } from "@/lib/i18n";
import { useState } from "react";
import { ExternalLink, ScrollText } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogTitle } from "@/components/ui/dialog";
import { DocumentViewer } from "@/components/DocumentViewer";
import { ActCard } from "@/components/ActCard";
import { ActDetails } from "@/components/ActDetails";

/** Document joint à une fiche, lu dans PhotoWave ; s'il est classé comme acte, les personnes citées sont à côté. */
export function DocumentDialog({ doc, onClose, onExternal, onChanged }: { doc: { id: string; label: string; actFileId: number | null }; onClose: () => void; onExternal: () => void; onChanged: () => void }) {
  const [editing, setEditing] = useState(false);
  const [version, setVersion] = useState(0);
  const act = doc.actFileId;
  if (editing && act) return <ActDetails fileIds={[act]} open onOpenChange={o => { if (!o) setEditing(false); }} onSaved={() => { setVersion(v => v + 1); onClose(); onChanged(); }} />;
  return (
    <Dialog open onOpenChange={o => { if (!o) onClose(); }}>
      <DialogContent className="flex h-[90vh] max-w-6xl flex-col gap-0 overflow-hidden p-0 md:flex-row">
        <DocumentViewer sources={[act ? { file: act } : { document: doc.id }]} className="min-h-0 flex-1" />
        <div className="flex w-full shrink-0 flex-col gap-2 overflow-y-auto border-l border-border p-6 md:w-80">
          <DialogTitle className="pr-6 text-lg">{doc.label}</DialogTitle>
          <DialogDescription className="sr-only">{tr("Document joint, avec zoom et pages")}</DialogDescription>
          {act && <ActCard fileId={act} version={version} heading={false} onLeave={onClose} />}
          <div className="mt-auto flex flex-col gap-2">
            {act && <Button variant="outline" size="sm" onClick={() => setEditing(true)}><ScrollText className="mr-2 h-4 w-4" />{tr("Modifier la description")}</Button>}
            <Button variant="outline" size="sm" onClick={onExternal}><ExternalLink className="mr-2 h-4 w-4" />{tr("Ouvrir dans un autre logiciel")}</Button>
          </div>
        </div>
      </DialogContent>
    </Dialog>
  );
}
