import { GENEART_READY } from "@/lib/geneart";
import { tr } from "@/lib/i18n";
import { NavLink } from "react-router-dom";
import {
  LayoutDashboard,
  Images,
  FolderOpen,
  TreePine,
  Clock,
  Map,
  Tags,
  Wrench,
  Settings,
  Camera,
  Link,
  Users,
  ScanFace,
  ScrollText,
  Printer, Coffee
} from "lucide-react";

const navGroups = [
  {
    label: tr("Accueil"),
    items: [
      { title: tr("Accueil"), url: "/", icon: LayoutDashboard, end: true },
    ],
  },
  {
    label: tr("Photos · ranger"),
    items: [
      { title: tr("Bibliothèque"), url: "/library", icon: Images },
      { title: tr("Albums"), url: "/collections", icon: FolderOpen },
      { title: tr("Mots-clés"), url: "/tags", icon: Tags },
      { title: tr("Qui est-ce ?"), url: "/faces", icon: ScanFace },
      { title: tr("Chronologie"), url: "/timeline", icon: Clock },
      { title: tr("Carte GPS"), url: "/map", icon: Map },
    ],
  },
  {
    label: tr("Famille · comprendre"),
    items: [
      { title: tr("Arbre et personnes"), url: "/family", icon: TreePine },
      { title: tr("Actes et documents"), url: "/acts", icon: ScrollText },
    ],
  },
  {
    label: tr("Créer · transmettre"),
    items: [
      { title: GENEART_READY ? tr("Affiches (GeneArt)") : tr("Affiches"), url: "/geneart", icon: Printer, soon: !GENEART_READY },
    ],
  },
  {
    label: tr("Outils"),
    items: [
      { title: tr("Outils"), url: "/tools", icon: Wrench },
    ],
  },
  {
    label: tr("Réglages"),
    items: [
      { title: tr("Préférences"), url: "/preferences", icon: Settings },
    ],
  },
];

export function AppSidebar() {
  return (
    <aside
      className="fixed left-0 top-0 h-screen flex flex-col z-40"
      style={{
        width: 220,
        background: "hsl(var(--sidebar-background))",
        borderRight: "1px solid hsl(var(--sidebar-border))",
      }}
    >
      {/* Logo */}
      <div className="flex items-center gap-3 px-4 py-5 border-b border-sidebar-border">
        <div
          className="flex items-center justify-center flex-shrink-0"
          style={{ width: 30, height: 30, background: "hsl(var(--sidebar-primary))", borderRadius: 2 }}
        >
          <Camera className="h-4 w-4" style={{ color: "hsl(var(--sidebar-primary-foreground))" }} />
        </div>
        <div className="min-w-0">
          <p className="text-sm font-bold leading-none" style={{ color: "hsl(var(--sidebar-accent-foreground))" }}>{tr("PhotoWave")}</p>
          <p className="text-xs leading-none mt-0.5" style={{ color: "hsl(var(--sidebar-foreground))" }}>{tr("Nexus")}</p>
        </div>
      </div>

      {/* Nav */}
      <nav className="flex-1 overflow-y-auto py-3 px-2 space-y-4">
        {navGroups.map((group) => (
          <div key={group.label}>
            <p className="px-2 mb-1 text-[10px] font-semibold uppercase tracking-widest" style={{ color: "hsl(var(--sidebar-foreground) / 0.7)" }}>
              {group.label}
            </p>
            <ul className="space-y-0.5">
              {group.items.map((item) => (
                <li key={item.url}>
                  <NavLink
                    to={item.url}
                    end={item.end}
                    className={({ isActive }) =>
                      [
                        "flex items-center gap-3 px-3 py-2 rounded-md text-sm font-medium transition-colors duration-150 group relative",
                        isActive
                          ? ""
                          : "text-sidebar-foreground hover:text-sidebar-accent-foreground hover:bg-sidebar-accent",
                      ].join(" ")
                    }
                    style={({ isActive }) =>
                      isActive
                        ? {
                            background: "hsl(var(--sidebar-accent))",
                            color: "hsl(var(--sidebar-accent-foreground))",
                            boxShadow: "inset 3px 0 0 hsl(var(--sidebar-primary))",
                          }
                        : {}
                    }
                  >
                    <item.icon className="h-4 w-4 flex-shrink-0" />
                    <span>{item.title}</span>
                    {"soon" in item && item.soon && <span className="ml-auto text-[10px] text-muted-foreground whitespace-nowrap">{tr("À venir")}</span>}
                  </NavLink>
                </li>
              ))}
            </ul>
          </div>
        ))}
      </nav>

      {/* Footer */}
      <div className="px-3 py-3 border-t border-sidebar-border space-y-2">
        {window.electronAPI && (
          <button type="button" onClick={() => window.electronAPI!.invoke("app:open-support")} title={tr("Ouvre la page des dons dans votre navigateur")}
                  className="flex w-full items-center gap-3 px-3 py-1.5 rounded-md text-xs font-medium text-sidebar-foreground hover:text-sidebar-accent-foreground hover:bg-sidebar-accent transition-colors duration-150">
            <Coffee className="h-4 w-4 flex-shrink-0" />{tr("Soutenir le projet")}
          </button>
        )}
        <p className="text-[10px] text-center" style={{ color: "hsl(var(--sidebar-foreground) / 0.6)" }}>{tr("PhotoWave Nexus v")}{__APP_VERSION__}</p>
      </div>
    </aside>
  );
}
