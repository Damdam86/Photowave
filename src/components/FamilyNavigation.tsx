import React from 'react';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Badge } from '@/components/ui/badge';
import { 
  ArrowUp, 
  ArrowDown, 
  ArrowLeft, 
  ArrowRight, 
  Heart, 
  Users, 
  Home,
  ChevronLeft,
  ChevronRight,
  RotateCcw
} from 'lucide-react';

export interface FamilyNavigationProps {
  currentPerson: string;
  onNavigate: (person: string) => void;
  onGoToRoot: () => void;
  onPrevious: () => void;
  onNext: () => void;
  canGoBack: boolean;
  canGoForward: boolean;
  parents?: string[];
  children?: string[];
  spouse?: string;
  siblings?: string[];
  generation?: number;
}

export function FamilyNavigation({
  currentPerson,
  onNavigate,
  onGoToRoot,
  onPrevious,
  onNext,
  canGoBack,
  canGoForward,
  parents = [],
  children = [],
  spouse,
  siblings = [],
  generation = 0
}: FamilyNavigationProps) {
  return (
    <div className="space-y-4">
      {/* Barre de navigation historique */}
      <Card className="bg-glass backdrop-blur-xl border-glass-border">
        <CardHeader className="pb-3">
          <CardTitle className="text-sm font-medium">Navigation</CardTitle>
        </CardHeader>
        <CardContent>
          <div className="flex items-center gap-2">
            <Button
              variant="outline"
              size="sm"
              onClick={onPrevious}
              disabled={!canGoBack}
              className="h-8"
            >
              <ChevronLeft className="w-4 h-4" />
              Précédent
            </Button>
            
            <Button
              variant="outline"
              size="sm"
              onClick={onNext}
              disabled={!canGoForward}
              className="h-8"
            >
              Suivant
              <ChevronRight className="w-4 h-4 ml-1" />
            </Button>
            
            <div className="flex-1" />
            
            <Button
              variant="outline"
              size="sm"
              onClick={onGoToRoot}
              className="h-8"
            >
              <Home className="w-4 h-4 mr-2" />
              Origine
            </Button>
          </div>
        </CardContent>
      </Card>

      {/* Personne actuelle */}
      <Card className="bg-glass backdrop-blur-xl border-glass-border">
        <CardHeader className="pb-3">
          <CardTitle className="flex items-center gap-2">
            <Users className="w-5 h-5 text-brand" />
            Personne actuelle
          </CardTitle>
          <CardDescription>Génération {generation}</CardDescription>
        </CardHeader>
        <CardContent>
          <div className="text-center">
            <h3 className="text-xl font-bold text-brand">{currentPerson}</h3>
            <Badge variant="outline" className="mt-2">
              Génération {generation}
            </Badge>
          </div>
        </CardContent>
      </Card>

      {/* Boussole de navigation familiale */}
      <Card className="bg-glass backdrop-blur-xl border-glass-border">
        <CardHeader className="pb-3">
          <CardTitle className="text-sm font-medium">Boussole familiale</CardTitle>
        </CardHeader>
        <CardContent>
          <div className="grid grid-cols-3 gap-2 text-center">
            {/* Ligne des parents */}
            <div className="col-span-3">
              <div className="flex justify-center gap-2">
                {parents.length > 0 ? (
                  parents.map((parent, index) => (
                    <Button
                      key={parent}
                      variant="outline"
                      size="sm"
                      onClick={() => onNavigate(parent)}
                      className="text-xs h-8"
                    >
                      <ArrowUp className="w-3 h-3 mr-1" />
                      {parent}
                    </Button>
                  ))
                ) : (
                  <div className="text-xs text-muted-foreground py-2">
                    Pas de parents
                  </div>
                )}
              </div>
            </div>

            {/* Ligne du milieu : Frères/sœurs - Personne - Conjoint */}
            <div className="flex flex-col items-center">
              {siblings.length > 0 ? (
                <div className="space-y-1">
                  <div className="text-xs text-muted-foreground">Fratrie</div>
                  {siblings.slice(0, 2).map((sibling) => (
                    <Button
                      key={sibling}
                      variant="outline"
                      size="sm"
                      onClick={() => onNavigate(sibling)}
                      className="text-xs h-6 w-full"
                    >
                      <ArrowLeft className="w-3 h-3 mr-1" />
                      {sibling}
                    </Button>
                  ))}
                  {siblings.length > 2 && (
                    <div className="text-xs text-muted-foreground">
                      +{siblings.length - 2} autres
                    </div>
                  )}
                </div>
              ) : (
                <div className="text-xs text-muted-foreground py-4">
                  Pas de fratrie
                </div>
              )}
            </div>

            <div className="flex items-center justify-center">
              <div className="w-2 h-2 bg-brand rounded-full"></div>
            </div>

            <div className="flex flex-col items-center">
              {spouse ? (
                <div className="space-y-1">
                  <div className="text-xs text-muted-foreground">Conjoint</div>
                  <Button
                    variant="outline"
                    size="sm"
                    onClick={() => onNavigate(spouse)}
                    className="text-xs h-6"
                  >
                    <Heart className="w-3 h-3 mr-1" />
                    {spouse}
                  </Button>
                </div>
              ) : (
                <div className="text-xs text-muted-foreground py-4">
                  Pas de conjoint
                </div>
              )}
            </div>

            {/* Ligne des enfants */}
            <div className="col-span-3">
              <div className="flex justify-center gap-2 flex-wrap">
                {children.length > 0 ? (
                  children.map((child) => (
                    <Button
                      key={child}
                      variant="outline"
                      size="sm"
                      onClick={() => onNavigate(child)}
                      className="text-xs h-8"
                    >
                      <ArrowDown className="w-3 h-3 mr-1" />
                      {child}
                    </Button>
                  ))
                ) : (
                  <div className="text-xs text-muted-foreground py-2">
                    Pas d'enfants
                  </div>
                )}
              </div>
            </div>
          </div>
        </CardContent>
      </Card>

      {/* Navigation par génération */}
      <Card className="bg-glass backdrop-blur-xl border-glass-border">
        <CardHeader className="pb-3">
          <CardTitle className="text-sm font-medium">Lignée Sosa</CardTitle>
          <CardDescription>Navigation par lignée d'ascendance</CardDescription>
        </CardHeader>
        <CardContent>
          <div className="flex gap-2">
            <Button
              variant="outline"
              size="sm"
              onClick={() => {
                // Navigation vers l'ancêtre précédent dans la lignée
                if (parents.length > 0) {
                  onNavigate(parents[0]);
                }
              }}
              disabled={parents.length === 0}
              className="flex-1 h-8"
            >
              <ChevronLeft className="w-4 h-4 mr-1" />
              Ancêtre précédent
            </Button>
            
            <Button
              variant="outline"
              size="sm"
              onClick={() => {
                // Navigation vers l'ancêtre suivant dans la lignée
                if (children.length > 0) {
                  onNavigate(children[0]);
                }
              }}
              disabled={children.length === 0}
              className="flex-1 h-8"
            >
              Ancêtre suivant
              <ChevronRight className="w-4 h-4 ml-1" />
            </Button>
          </div>
        </CardContent>
      </Card>
    </div>
  );
}