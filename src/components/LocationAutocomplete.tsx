import { tr } from "@/lib/i18n";
import { useState, useEffect, useRef } from 'react';
import { Input } from '@/components/ui/input';
import { MapPinIcon } from 'lucide-react';
import { forwardGeocode, GeoSuggestion } from '@/lib/geoLocation';

interface LocationAutocompleteProps {
  value?: string;
  onSelect: (location: string, lat?: number, lon?: number) => void;
  placeholder?: string;
  className?: string;
}

export function LocationAutocomplete({ value, onSelect, placeholder = tr("Rechercher un lieu…"), className }: LocationAutocompleteProps) {
  const [query, setQuery] = useState(value || '');
  const [suggestions, setSuggestions] = useState<GeoSuggestion[]>([]);
  const [open, setOpen] = useState(false);
  const debounceRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const containerRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (value !== undefined) setQuery(value);
  }, [value]);

  const handleChange = (q: string) => {
    setQuery(q);
    if (debounceRef.current) clearTimeout(debounceRef.current);
    if (q.length < 2) { setSuggestions([]); setOpen(false); return; }
    debounceRef.current = setTimeout(async () => {
      const results = await forwardGeocode(q);
      setSuggestions(results);
      setOpen(results.length > 0);
    }, 400);
  };

  const handleSelect = (s: GeoSuggestion) => {
    setQuery(s.label);
    setSuggestions([]);
    setOpen(false);
    onSelect(s.label, s.lat, s.lon);
  };

  useEffect(() => {
    const handler = (e: MouseEvent) => {
      if (containerRef.current && !containerRef.current.contains(e.target as Node)) {
        setOpen(false);
      }
    };
    document.addEventListener('mousedown', handler);
    return () => document.removeEventListener('mousedown', handler);
  }, []);

  return (
    <div ref={containerRef} className={`relative ${className || ''}`}>
      <Input
        value={query}
        onChange={(e) => handleChange(e.target.value)}
        placeholder={placeholder}
      />
      {open && (
        <ul className="absolute z-50 mt-1 w-full bg-card border border-border rounded-lg shadow-lg overflow-hidden">
          {suggestions.map((s, i) => (
            <li
              key={i}
              onMouseDown={() => handleSelect(s)}
              className="flex items-center gap-2 px-3 py-2 text-sm cursor-pointer hover:bg-muted"
            >
              <MapPinIcon className="w-3.5 h-3.5 text-brand-accent shrink-0" />
              {s.label}
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
