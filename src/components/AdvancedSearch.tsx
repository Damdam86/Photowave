import { tr } from "@/lib/i18n";
import { useState } from "react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { Calendar } from "@/components/ui/calendar";
import { Badge } from "@/components/ui/badge";
import { Separator } from "@/components/ui/separator";
import { Label } from "@/components/ui/label";
import { Slider } from "@/components/ui/slider";
import { format } from "date-fns";
import { 
  Search, 
  Filter, 
  X, 
  CalendarIcon, 
  Camera, 
  Users, 
  MapPin, 
  Star,
  Image as ImageIcon,
  Settings2,
  RotateCcw
} from "lucide-react";
import { cn } from "@/lib/utils";

export interface SearchFilters {
  query: string;
  dateRange: { from?: Date; to?: Date };
  camera: string;
  rating: number[];
  people: string[];
  tags: string[];
  location: string;
  fileType: string;
  orientation: string;
  hasGPS: boolean | null;
}

interface AdvancedSearchProps {
  placeholder?: string;
  filters: SearchFilters;
  onFiltersChange: (filters: SearchFilters) => void;
  availableCameras: string[];
  availablePeople: string[];
  availableLocations: string[];
}

export function AdvancedSearch({ 
  placeholder,
  filters, 
  onFiltersChange, 
  availableCameras, 
  availablePeople, 
  availableLocations 
}: AdvancedSearchProps) {
  const [isOpen, setIsOpen] = useState(false);

  const updateFilter = <K extends keyof SearchFilters>(key: K, value: SearchFilters[K]) => {
    onFiltersChange({ ...filters, [key]: value });
  };

  const clearFilters = () => {
    onFiltersChange({
      query: "",
      tags: [],
      dateRange: {},
      camera: "",
      rating: [0],
      people: [],
      location: "",
      fileType: "",
      orientation: "",
      hasGPS: null
    });
  };

  const activeFiltersCount = [
    filters.query,
    filters.dateRange.from || filters.dateRange.to,
    filters.camera,
    filters.rating[0] > 0,
    filters.people.length > 0,
    filters.location,
    filters.fileType,
    filters.orientation,
    filters.hasGPS !== null
  ].filter(Boolean).length;

  return (
    <div className="flex gap-2">
      {/* Quick Search */}
      <div className="relative flex-1">
        <Search className="absolute left-3 top-3 h-4 w-4 text-muted-foreground" />
        <Input
          placeholder={placeholder ?? tr("Rechercher une photo, un lieu, une légende…")}
          value={filters.query}
          onChange={(e) => updateFilter('query', e.target.value)}
          className="pl-9"
        />
      </div>

      {/* Advanced Filters */}
      <Popover open={isOpen} onOpenChange={setIsOpen}>
        <PopoverTrigger asChild>
          <Button variant="outline" className="relative">
            <Filter className="h-4 w-4 mr-2" />
            {tr("Filtres")}
            {activeFiltersCount > 0 && (
              <Badge 
                variant="secondary" 
                className="ml-2 h-5 w-5 rounded-full p-0 flex items-center justify-center text-xs"
              >
                {activeFiltersCount}
              </Badge>
            )}
          </Button>
        </PopoverTrigger>
        <PopoverContent className="w-96 p-0" align="end">
          <div className="p-4 space-y-4">
            <div className="flex items-center justify-between">
              <h4 className="font-medium flex items-center gap-2">
                <Settings2 className="h-4 w-4" />
                {tr("Filtres avancés")}
              </h4>
              <Button variant="ghost" size="sm" onClick={clearFilters}>
                <RotateCcw className="h-4 w-4 mr-1" />
                {tr("Réinitialiser")}
              </Button>
            </div>

            <Separator />

            {/* Date Range */}
            <div className="space-y-2">
              <Label className="flex items-center gap-2">
                <CalendarIcon className="h-4 w-4" />
                {tr("Période")}
              </Label>
              <div className="grid grid-cols-2 gap-2">
                <Popover>
                  <PopoverTrigger asChild>
                    <Button
                      variant="outline"
                      size="sm"
                      className={cn(
                        "justify-start text-left font-normal",
                        !filters.dateRange.from && "text-muted-foreground"
                      )}
                    >
                      {filters.dateRange.from ? format(filters.dateRange.from, "MMM dd") : tr("Du")}
                    </Button>
                  </PopoverTrigger>
                  <PopoverContent className="w-auto p-0" align="start">
                    <Calendar
                      mode="single"
                      selected={filters.dateRange.from}
                      onSelect={(date) => updateFilter('dateRange', { ...filters.dateRange, from: date })}
                      className="pointer-events-auto"
                    />
                  </PopoverContent>
                </Popover>
                <Popover>
                  <PopoverTrigger asChild>
                    <Button
                      variant="outline"
                      size="sm"
                      className={cn(
                        "justify-start text-left font-normal",
                        !filters.dateRange.to && "text-muted-foreground"
                      )}
                    >
                      {filters.dateRange.to ? format(filters.dateRange.to, "MMM dd") : tr("Au")}
                    </Button>
                  </PopoverTrigger>
                  <PopoverContent className="w-auto p-0" align="start">
                    <Calendar
                      mode="single"
                      selected={filters.dateRange.to}
                      onSelect={(date) => updateFilter('dateRange', { ...filters.dateRange, to: date })}
                      className="pointer-events-auto"
                    />
                  </PopoverContent>
                </Popover>
              </div>
            </div>

            {/* Camera */}
            <div className="space-y-2">
              <Label className="flex items-center gap-2">
                <Camera className="h-4 w-4" />
                {tr("Appareil")}
              </Label>
              <Select value={filters.camera || '_all'} onValueChange={(value) => updateFilter('camera', value === '_all' ? '' : value)}>
                <SelectTrigger>
                  <SelectValue placeholder={tr("Tout appareil")} />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="_all">{tr("Tout appareil")}</SelectItem>
                  {availableCameras.map(camera => (
                    <SelectItem key={camera} value={camera}>{camera}</SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>

            {/* Rating */}
            <div className="space-y-2">
              <Label className="flex items-center gap-2">
                <Star className="h-4 w-4" />
                {tr("Note minimale : {0} étoiles", filters.rating[0])}
              </Label>
              <Slider
                value={filters.rating}
                onValueChange={(value) => updateFilter('rating', value)}
                max={5}
                min={0}
                step={1}
                className="w-full"
              />
            </div>

            {/* People */}
            <div className="space-y-2">
              <Label className="flex items-center gap-2">
                <Users className="h-4 w-4" />
                {tr("Personnes")}
              </Label>
              <Select
                value={filters.people.length > 0 ? filters.people[0] : '_all'}
                onValueChange={(value) => updateFilter('people', value === '_all' ? [] : [value])}
              >
                <SelectTrigger>
                  <SelectValue placeholder={tr("Toute personne")} />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="_all">{tr("Toute personne")}</SelectItem>
                  {availablePeople.map(person => (
                    <SelectItem key={person} value={person}>{person}</SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>

            {/* Location */}
            <div className="space-y-2">
              <Label className="flex items-center gap-2">
                <MapPin className="h-4 w-4" />
                {tr("Lieu")}
              </Label>
              <Select value={filters.location || '_all'} onValueChange={(value) => updateFilter('location', value === '_all' ? '' : value)}>
                <SelectTrigger>
                  <SelectValue placeholder={tr("Tout lieu")} />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="_all">{tr("Tout lieu")}</SelectItem>
                  {availableLocations.map(location => (
                    <SelectItem key={location} value={location}>{location}</SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>

            {/* File Type */}
            <div className="space-y-2">
              <Label className="flex items-center gap-2">
                <ImageIcon className="h-4 w-4" />
                {tr("Type de fichier")}
              </Label>
              <Select value={filters.fileType || '_all'} onValueChange={(value) => updateFilter('fileType', value === '_all' ? '' : value)}>
                <SelectTrigger>
                  <SelectValue placeholder={tr("Tous types")} />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="_all">{tr("Tous types")}</SelectItem>
                  <SelectItem value="image">{tr("Images seulement")}</SelectItem>
                  <SelectItem value="raw">{tr("RAW seulement")}</SelectItem>
                </SelectContent>
              </Select>
            </div>

            {/* Orientation */}
            <div className="space-y-2">
              <Label>{tr("Orientation")}</Label>
              <Select value={filters.orientation || '_all'} onValueChange={(value) => updateFilter('orientation', value === '_all' ? '' : value)}>
                <SelectTrigger>
                  <SelectValue placeholder={tr("Toute orientation")} />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="_all">{tr("Toute orientation")}</SelectItem>
                  <SelectItem value="landscape">{tr("Paysage")}</SelectItem>
                  <SelectItem value="portrait">{tr("Portrait")}</SelectItem>
                  <SelectItem value="square">{tr("Carré")}</SelectItem>
                </SelectContent>
              </Select>
            </div>
          </div>
        </PopoverContent>
      </Popover>

      {/* Active Filters Display */}
      {activeFiltersCount > 0 && (
        <div className="flex flex-wrap gap-1">
          {filters.query && (
            <Badge variant="secondary" className="gap-1">
              "{filters.query}"
              <X 
                className="h-3 w-3 cursor-pointer" 
                onClick={() => updateFilter('query', "")}
              />
            </Badge>
          )}
          {filters.camera && (
            <Badge variant="secondary" className="gap-1">
              {filters.camera}
              <X 
                className="h-3 w-3 cursor-pointer" 
                onClick={() => updateFilter('camera', "")}
              />
            </Badge>
          )}
          {filters.rating[0] > 0 && (
            <Badge variant="secondary" className="gap-1">
              {tr("{0} étoiles et plus", filters.rating[0])}
              <X 
                className="h-3 w-3 cursor-pointer" 
                onClick={() => updateFilter('rating', [0])}
              />
            </Badge>
          )}
        </div>
      )}
    </div>
  );
}