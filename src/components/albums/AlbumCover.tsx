import { Images } from "lucide-react";
import { PhotoThumb } from "@/components/PhotoThumb";

/** Couverture : une grande photo et deux petites, comme des tirages posés côte à côte. */
export function AlbumCover({ ids, className = "" }: { ids: number[]; className?: string }) {
  const img = "h-full w-full object-cover";
  if (!ids.length) return <div className={`flex items-center justify-center bg-muted/40 ${className}`}><Images className="h-9 w-9 text-muted-foreground/60" aria-hidden /></div>;
  const [first, ...rest] = ids;
  return (
    <div className={`grid gap-0.5 overflow-hidden bg-background ${rest.length ? "grid-cols-[2fr_1fr]" : "grid-cols-1"} ${className}`} aria-hidden>
      <div className="min-h-0 bg-muted/40"><PhotoThumb fileId={first} alt="" className={img} /></div>
      {rest.length > 0 && <div className={`grid min-h-0 gap-0.5 ${rest.length > 1 ? "grid-rows-2" : ""}`}>
        {rest.slice(0, 2).map((id) => <div key={id} className="min-h-0 bg-muted/40"><PhotoThumb fileId={id} alt="" className={img} /></div>)}
      </div>}
    </div>
  );
}
