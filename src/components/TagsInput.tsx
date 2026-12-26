import { tr } from "@/lib/i18n";
import React, { useState } from "react";
import { Input } from "@/components/ui/input";
import { Badge } from "@/components/ui/badge";
import { X } from "lucide-react";
import { cn } from "@/lib/utils";

export default function TagsInput({
  value,
  onChange,
  placeholder,
  className,
}: {
  value: string[];
  onChange: (v: string[]) => void;
  placeholder?: string;
  className?: string;
}) {
  const [draft, setDraft] = useState("");

  function addTag(tag: string) {
    const t = tag.trim();
    if (!t) return;
    if (value.includes(t)) return;
    onChange([...(value || []), t]);
    setDraft("");
  }
  function onKeyDown(e: React.KeyboardEvent<HTMLInputElement>) {
    if (e.key === "Enter" || e.key === ",") {
      e.preventDefault();
      addTag(draft);
    } else if (e.key === "Backspace" && draft.length === 0 && value.length > 0) {
      onChange(value.slice(0, -1));
    }
  }
  function removeTag(tag: string) {
    onChange(value.filter((t) => t !== tag));
  }

  return (
    <div className={cn("rounded-md border p-2", className)}>
      <div className="flex flex-wrap gap-2">
        {value?.map((t) => (
          <Badge key={t} variant="secondary" className="gap-1">
            {t}
            <button type="button" aria-label={tr("Retirer {0}", t)} onClick={() => removeTag(t)} className="ml-1 inline-flex">
              <X className="h-3.5 w-3.5" />
            </button>
          </Badge>
        ))}
        <Input
          value={draft}
          onChange={(e) => setDraft(e.target.value)}
          onKeyDown={onKeyDown}
          onBlur={() => draft && addTag(draft)}
          placeholder={placeholder || tr("Ajouter et Entrée")}
          className="flex-1 min-w-[120px] border-0 focus-visible:ring-0"
        />
      </div>
    </div>
  );
}
