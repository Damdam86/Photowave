import { tr } from "@/lib/i18n";
import { useState } from 'react';
import { Button } from '@/components/ui/button';
import { Badge } from '@/components/ui/badge';
import { Input } from '@/components/ui/input';
import { TagIcon, MapPinIcon, Star } from 'lucide-react';
import { SavedItem } from '@/lib/storage';
import { LocationAutocomplete } from './LocationAutocomplete';

interface QuickActionsProps {
  item: SavedItem;
  onUpdate: (updates: Partial<SavedItem>) => void;
  onApplyToSelected?: (updates: Partial<SavedItem>) => void;
  selectedCount?: number;
  availablePeople?: string[];
}

export function QuickActions({ item, onUpdate, onApplyToSelected, selectedCount = 0 }: QuickActionsProps) {
  const [newKeyword, setNewKeyword] = useState('');

  const addKeyword = () => {
    const kw = newKeyword.trim();
    if (!kw) return;
    onUpdate({ keywords: [...(item.keywords || []), kw] });
    setNewKeyword('');
  };

  const removeKeyword = (keyword: string) => {
    onUpdate({ keywords: (item.keywords || []).filter(k => k !== keyword) });
  };

  const RATINGS = [1, 2, 3, 4, 5];

  return (
    <div className="space-y-6 p-4 bg-gradient-subtle rounded-xl border border-glass-border shadow-glass">
      {/* Rating */}
      <div className="space-y-2">
        <div className="flex items-center gap-2">
          <Star className="w-4 h-4 text-brand" />
          <h4 className="text-sm font-medium">{tr("Note")}</h4>
        </div>
        <div className="flex gap-1">
          {RATINGS.map(r => (
            <button
              key={r}
              onClick={() => onUpdate({ rating: item.rating === r ? 0 : r })}
             
            >
              <Star
                className={`w-6 h-6 ${(item.rating || 0) >= r ? 'fill-brand text-brand' : 'text-muted-foreground'}`}
              />
            </button>
          ))}
        </div>
      </div>

      {/* Keywords */}
      <div className="space-y-2">
        <div className="flex items-center gap-2">
          <TagIcon className="w-4 h-4 text-brand" />
          <h4 className="text-sm font-medium">{tr("Mots-clés")}</h4>
        </div>
        <div className="flex flex-wrap gap-1.5">
          {(item.keywords || []).map((kw) => (
            <Badge
              key={kw}
              variant="secondary"
              className="bg-brand/10 text-brand border-brand/20 hover:bg-brand/20 cursor-pointer"
              onClick={() => removeKeyword(kw)}
            >
              {kw} ×
            </Badge>
          ))}
        </div>
        <div className="flex gap-2">
          <Input
            placeholder={tr("Ajouter un mot-clé…")}
            value={newKeyword}
            onChange={(e) => setNewKeyword(e.target.value)}
            onKeyDown={(e) => e.key === 'Enter' && addKeyword()}
            className="flex-1"
          />
          <Button size="sm" onClick={addKeyword} className="bg-gradient-primary hover:shadow-glow">
            +
          </Button>
        </div>
      </div>

      {/* Location */}
      <div className="space-y-2">
        <div className="flex items-center gap-2">
          <MapPinIcon className="w-4 h-4 text-brand-accent" />
          <h4 className="text-sm font-medium">{tr("Lieu")}</h4>
        </div>
        {item.location && (
          <Badge
            variant="secondary"
            className="bg-brand-accent/10 text-brand-accent border-brand-accent/20 hover:bg-brand-accent/20 cursor-pointer"
            onClick={() => onUpdate({ location: undefined })}
          >
            {item.location} ×
          </Badge>
        )}
        <LocationAutocomplete
          placeholder={tr("Rechercher un lieu…")}
          onSelect={(location, lat, lon) => onUpdate({ location, gps_lat: lat, gps_lon: lon } as any)}
        />
      </div>

      {selectedCount > 0 && onApplyToSelected && (
        <div className="pt-3 border-t border-glass-border">
          <Button
            onClick={() => onApplyToSelected({ keywords: item.keywords, location: item.location, rating: item.rating })}
            className="w-full bg-gradient-primary hover:shadow-glow"
          >
            {tr("Appliquer à {0} photos", selectedCount)}
          </Button>
        </div>
      )}
    </div>
  );
}
