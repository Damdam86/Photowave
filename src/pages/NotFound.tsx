import { tr } from "@/lib/i18n";
import { useLocation, NavLink } from "react-router-dom";
import { useEffect } from "react";
import { Button } from "@/components/ui/button";
import { Home, Search, AlertTriangle } from "lucide-react";

const NotFound = () => {
  const location = useLocation();

  useEffect(() => {
    console.error(
      "404 Error: User attempted to access non-existent route:",
      location.pathname
    );
  }, [location.pathname]);

  return (
    <div className="min-h-screen flex items-center justify-center bg-gradient-subtle">
      <div className="text-center max-w-md mx-auto px-6">
        <div className="mb-8 animate-fade-in">
          <div className="w-24 h-24 mx-auto mb-6 bg-glass backdrop-blur-xl border-glass-border shadow-float rounded-full flex items-center justify-center">
            <AlertTriangle className="w-12 h-12 text-brand-accent" />
          </div>
          
          <h1 className="text-6xl font-bold text-foreground mb-4">
            404
          </h1>
          
          <h2 className="text-2xl font-semibold text-foreground mb-2">
            {tr("Page introuvable")}
          </h2>
          
          <p className="text-muted-foreground mb-8">
            {tr("Cette page n'existe pas ou a été déplacée.")}
          </p>
        </div>

        <div className="space-y-4 animate-fade-in [animation-delay:200ms]">
          <NavLink to="/">
            <Button className="w-full bg-gradient-primary hover:shadow-glow transition-[color,background-color,border-color,box-shadow,opacity,transform]">
              <Home className="w-4 h-4 mr-2" />
              {tr("Retour à l'accueil")}
            </Button>
          </NavLink>
          
          <NavLink to="/library">
            <Button variant="outline" className="w-full border-brand/20 hover:bg-brand/5">
              <Search className="w-4 h-4 mr-2" />
              {tr("Ouvrir la bibliothèque")}
            </Button>
          </NavLink>
        </div>

        <p className="text-xs text-muted-foreground mt-8">
          {tr("Adresse demandée :")}{" "}<code className="bg-muted px-2 py-1 rounded text-xs">{location.pathname}</code>
        </p>
      </div>
    </div>
  );
};

export default NotFound;
