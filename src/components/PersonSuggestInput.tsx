import React, { useState, useEffect } from "react";
import { Input } from "@/components/ui/input";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Command, CommandInput, CommandItem, CommandList } from "@/components/ui/command";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { X, ChevronDown } from "lucide-react";
import { cn } from "@/lib/utils";

interface PersonSuggestInputProps {
  value: string[];
  onChange: (value: string[]) => void;
  suggestions: string[];
  placeholder?: string;
  className?: string;
}

export default function PersonSuggestInput({
  value = [],
  onChange,
  suggestions = [],
  placeholder = "Ajouter une personne...",
  className,
}: PersonSuggestInputProps) {
  const [inputValue, setInputValue] = useState("");
  const [isOpen, setIsOpen] = useState(false);
  const [filteredSuggestions, setFilteredSuggestions] = useState<string[]>([]);

  useEffect(() => {
    if (inputValue.trim()) {
      const filtered = suggestions.filter(
        (suggestion) =>
          suggestion.toLowerCase().includes(inputValue.toLowerCase()) &&
          !value.includes(suggestion)
      );
      setFilteredSuggestions(filtered);
      setIsOpen(filtered.length > 0);
    } else {
      setFilteredSuggestions([]);
      setIsOpen(false);
    }
  }, [inputValue, suggestions, value]);

  const addPerson = (person: string) => {
    const trimmed = person.trim();
    if (!trimmed || value.includes(trimmed)) return;
    
    onChange([...value, trimmed]);
    setInputValue("");
    setIsOpen(false);
  };

  const removePerson = (person: string) => {
    onChange(value.filter((p) => p !== person));
  };

  const handleKeyDown = (e: React.KeyboardEvent<HTMLInputElement>) => {
    if (e.key === "Enter" || e.key === ",") {
      e.preventDefault();
      addPerson(inputValue);
    } else if (e.key === "Backspace" && inputValue.length === 0 && value.length > 0) {
      onChange(value.slice(0, -1));
    }
  };

  return (
    <div className={cn("space-y-3", className)}>
      {/* Existing people badges */}
      <div className="flex flex-wrap gap-2">
        {value.map((person) => (
          <Badge
            key={person}
            variant="secondary"
            className="bg-brand-boost/10 text-brand-boost border-brand-boost/20 hover:bg-brand-boost/20 cursor-pointer transition-colors"
            onClick={() => removePerson(person)}
          >
            {person}
            <button type="button" aria-label={`Retirer ${person}`} className="ml-1 inline-flex">
              <X className="h-3.5 w-3.5" />
            </button>
          </Badge>
        ))}
      </div>

      {/* Input with suggestions */}
      <div className="relative">
        <Popover open={isOpen} onOpenChange={setIsOpen}>
          <PopoverTrigger asChild>
            <div className="relative">
              <Input
                value={inputValue}
                onChange={(e) => setInputValue(e.target.value)}
                onKeyDown={handleKeyDown}
                onBlur={() => {
                  // Delay to allow clicking on suggestions
                  setTimeout(() => {
                    if (inputValue.trim()) {
                      addPerson(inputValue);
                    }
                  }, 200);
                }}
                placeholder={placeholder}
                className="flex-1"
              />
              {filteredSuggestions.length > 0 && (
                <ChevronDown className="absolute right-3 top-1/2 transform -translate-y-1/2 w-4 h-4 text-muted-foreground" />
              )}
            </div>
          </PopoverTrigger>
          
          {filteredSuggestions.length > 0 && (
            <PopoverContent className="w-full p-0 bg-background/95 backdrop-blur-sm border border-glass-border" align="start">
              <Command>
                <CommandList>
                  {filteredSuggestions.map((suggestion) => (
                    <CommandItem
                      key={suggestion}
                      onSelect={() => addPerson(suggestion)}
                      className="cursor-pointer hover:bg-brand/10"
                    >
                      {suggestion}
                    </CommandItem>
                  ))}
                </CommandList>
              </Command>
            </PopoverContent>
          )}
        </Popover>
      </div>
    </div>
  );
}
