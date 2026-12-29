// FamilyStats — genealogy dashboard with KPIs and charts.

import { tr } from "@/lib/i18n";
import React, { useMemo } from 'react';
import {
  BarChart, Bar, XAxis, YAxis, Tooltip, ResponsiveContainer, Cell,
} from 'recharts';
import { Users, Heart, Camera, Clock } from 'lucide-react';
import { type FamilyPerson } from './utils';
import { type Gender } from './utils';
import { CompletenessStrip } from './CompletenessStrip';
import { yearOf, yearOfPerson } from '@/lib/fuzzyDate';

interface FamilyStatsProps {
  familyPeople: Record<string, FamilyPerson>;
  stats: Record<string, { photos?: number; gender?: Gender; completeness?: number; born?: number; died?: number }>;
  thumbnails: Record<string, string>;
}

const parseYear = (d?: string): number | null => yearOf(d);

export function FamilyStats({ familyPeople, stats, thumbnails }: FamilyStatsProps) {
  const people = useMemo(() => Object.values(familyPeople), [familyPeople]);

  const kpis = useMemo(() => {
    const males = people.filter((p) => stats[p.name]?.gender === 'M').length;
    const females = people.filter((p) => stats[p.name]?.gender === 'F').length;
    const gens = people.length > 0
      ? Math.max(...people.map((p) => p.generation)) - Math.min(...people.map((p) => p.generation)) + 1
      : 0;
    const withBothDates = people.filter((p) => p.birthDate && p.deathDate);
    const avgAge = withBothDates.length > 0
      ? Math.round(
          withBothDates.reduce((sum, p) => {
            const age = (yearOfPerson(p, 'death') ?? 0) - (yearOfPerson(p, 'birth') ?? 0);
            return sum + age;
          }, 0) / withBothDates.length,
        )
      : null;
    return { total: people.length, males, females, gens, avgAge };
  }, [people, stats]);

  // Birth by decade
  const birthByDecade = useMemo(() => {
    const map = new Map<number, number>();
    people.forEach((p) => {
      const y = yearOfPerson(p, 'birth');
      if (!y) return;
      const decade = Math.floor(y / 10) * 10;
      map.set(decade, (map.get(decade) ?? 0) + 1);
    });
    return [...map.entries()]
      .sort(([a], [b]) => a - b)
      .map(([decade, count]) => ({ decade: `${decade}s`, count }));
  }, [people]);

  // Top birth places
  const topPlaces = useMemo(() => {
    const map = new Map<string, number>();
    people.forEach((p) => {
      if (!p.birthPlace) return;
      const short = p.birthPlace.split(',')[0].trim();
      map.set(short, (map.get(short) ?? 0) + 1);
    });
    return [...map.entries()]
      .sort(([, a], [, b]) => b - a)
      .slice(0, 6)
      .map(([place, count]) => ({ place, count }));
  }, [people]);

  // Most photographed
  const mostPhotographed = useMemo(() => {
    return [...people]
      .filter((p) => (stats[p.name]?.photos ?? 0) > 0)
      .sort((a, b) => (stats[b.name]?.photos ?? 0) - (stats[a.name]?.photos ?? 0))
      .slice(0, 1)[0] ?? null;
  }, [people, stats]);

  const completenessValues = people.map((p) => stats[p.name]?.completeness ?? 0);

  const kpiCards = [
    { icon: <Users size={16} />, label: tr("Total"), value: kpis.total, sub: `${kpis.males}♂ · ${kpis.females}♀` },
    { icon: <Clock size={16} />, label: tr("Générations"), value: kpis.gens, sub: tr("niveaux") },
    { icon: <Heart size={16} />, label: tr("Âge moyen décès"), value: kpis.avgAge !== null ? tr("{0} ans##moyenne", kpis.avgAge) : '—', sub: tr("sur {0} pers.", people.filter((p) => p.birthDate && p.deathDate).length) },
    { icon: <Camera size={16} />, label: tr("Photos couvertes"), value: Object.values(stats).reduce((s, v) => s + (v.photos ?? 0), 0), sub: 'total' },
  ];

  const tooltipStyle = {
    background: 'hsl(var(--card))',
    border: '1px solid hsl(var(--border))',
    borderRadius: 8,
    fontSize: 11,
    color: 'hsl(var(--foreground))',
  };

  return (
    <div style={{ overflowY: 'auto', height: '100%', padding: '20px 24px' }}>
      <div className="flex flex-col gap-6">

        {/* KPI cards */}
        <div className="grid grid-cols-4 gap-3">
          {kpiCards.map((k) => (
            <div key={k.label}
              className="bg-muted/40 border border-border rounded-xl p-3 flex flex-col gap-1">
              <div className="flex items-center gap-1.5 text-muted-foreground">{k.icon}
                <span className="eyebrow">{k.label}</span>
              </div>
              <div className="text-2xl font-semibold tabular-nums">{k.value}</div>
              <div className="text-[10px] text-muted-foreground">{k.sub}</div>
            </div>
          ))}
        </div>

        {/* Charts row */}
        <div className="grid grid-cols-2 gap-4">
          {/* Birth by decade */}
          <div className="bg-muted/40 border border-border rounded-xl p-4">
            <div className="eyebrow mb-3">{tr("Naissances par décennie")}</div>
            {birthByDecade.length > 0 ? (
              <ResponsiveContainer width="100%" height={160}>
                <BarChart data={birthByDecade} margin={{ top: 0, right: 4, bottom: 0, left: -20 }}>
                  <XAxis dataKey="decade" tick={{ fontSize: 9, fill: 'hsl(var(--muted-foreground))' }} axisLine={false} tickLine={false} />
                  <YAxis tick={{ fontSize: 9, fill: 'hsl(var(--muted-foreground))' }} allowDecimals={false} axisLine={false} tickLine={false} />
                  <Tooltip contentStyle={tooltipStyle} cursor={{ fill: 'hsl(var(--muted) / 0.5)' }} />
                  <Bar dataKey="count" name={tr("Naissances")} radius={[3, 3, 0, 0]}>
                    {birthByDecade.map((_, i) => (
                      <Cell key={i} fill="hsl(var(--brand))" opacity={0.6 + (i / birthByDecade.length) * 0.4} />
                    ))}
                  </Bar>
                </BarChart>
              </ResponsiveContainer>
            ) : (
              <div className="text-xs text-muted-foreground italic h-[160px] flex items-center justify-center">
                {tr("Aucune date de naissance renseignée")}
              </div>
            )}
          </div>

          {/* Top places */}
          <div className="bg-muted/40 border border-border rounded-xl p-4">
            <div className="eyebrow mb-3">{tr("Lieux de naissance")}</div>
            {topPlaces.length > 0 ? (
              <ResponsiveContainer width="100%" height={160}>
                <BarChart data={topPlaces} layout="vertical" margin={{ top: 0, right: 8, bottom: 0, left: 0 }}>
                  <XAxis type="number" tick={{ fontSize: 9, fill: 'hsl(var(--muted-foreground))' }} allowDecimals={false} axisLine={false} tickLine={false} />
                  <YAxis dataKey="place" type="category" width={70} tick={{ fontSize: 9, fill: 'hsl(var(--muted-foreground))' }} axisLine={false} tickLine={false} />
                  <Tooltip contentStyle={tooltipStyle} cursor={{ fill: 'hsl(var(--muted) / 0.5)' }} />
                  <Bar dataKey="count" name={tr("Personnes")} fill="hsl(var(--brand-accent))" opacity={0.8} radius={[0, 3, 3, 0]} />
                </BarChart>
              </ResponsiveContainer>
            ) : (
              <div className="text-xs text-muted-foreground italic h-[160px] flex items-center justify-center">
                {tr("Aucun lieu de naissance renseigné")}
              </div>
            )}
          </div>
        </div>

        {/* Completeness + Most photographed */}
        <div className="grid grid-cols-[1fr_auto] gap-4 items-start">
          <CompletenessStrip completenessValues={completenessValues} />

          {mostPhotographed && (
            <div className="bg-muted/40 border border-border rounded-xl p-4 flex flex-col items-center gap-2 w-36">
              <div className="eyebrow text-center">{tr("+ photographié")}</div>
              <div className="rounded-full overflow-hidden w-14 h-14 bg-muted">
                {thumbnails[mostPhotographed.name] ? (
                  <img
                    src={`data:image/jpeg;base64,${thumbnails[mostPhotographed.name]}`}
                    alt={mostPhotographed.name}
                    className="w-full h-full object-cover"
                  />
                ) : (
                  <div className="w-full h-full flex items-center justify-center text-lg font-medium text-muted-foreground">
                    {mostPhotographed.name[0]}
                  </div>
                )}
              </div>
              <div className="text-xs font-medium text-center truncate w-full">{mostPhotographed.name.split(' ')[0]}</div>
              <div className="text-[10px] text-muted-foreground tabular-nums">
                {tr("{0} photos", stats[mostPhotographed.name]?.photos)}
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
