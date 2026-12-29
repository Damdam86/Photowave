// Cadre de l'application : le menu et la page. Le menu se replie en une colonne d'icônes ; dans l'arbre il l'est d'office, pour laisser la place à la famille.
import React, { useState } from "react";
import { useLocation } from "react-router-dom";
import { AppSidebar } from "@/components/AppSidebar";

const read = (zone: string) => { try { return localStorage.getItem(`pw-menu-${zone}`); } catch { return null; } };

export function Shell({ children }: { children: React.ReactNode }) {
  const zone = useLocation().pathname.startsWith("/family") ? "famille" : "photos";
  const [choice, setChoice] = useState<Record<string, string | null>>(() => ({ famille: read("famille"), photos: read("photos") }));
  const collapsed = choice[zone] ? choice[zone] === "replie" : zone === "famille";
  const toggle = () => {
    const next = collapsed ? "ouvert" : "replie";
    setChoice((c) => ({ ...c, [zone]: next }));
    try { localStorage.setItem(`pw-menu-${zone}`, next); } catch { /* préférence non conservée */ }
  };
  return (
    <div className="flex min-h-screen w-full" style={{ "--menu-w": collapsed ? "56px" : "220px" } as React.CSSProperties}>
      <AppSidebar collapsed={collapsed} onToggle={toggle} />
      <main className="flex-1 min-w-0 overflow-auto min-h-screen" style={{ marginLeft: "var(--menu-w)" }}>{children}</main>
    </div>
  );
}
