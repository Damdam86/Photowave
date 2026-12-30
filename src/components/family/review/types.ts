export interface Mini { id: string; name: string; gender: string | null; birth_date: string | null; death_date: string | null; born: number | null; died: number | null }
export interface PersonCard {
  id: string; name: string; gender: string | null; birth_date: string; birth_place: string; death_date: string; death_place: string; profession: string; notes: string; living: number | null;
  parents: Mini[]; siblings: Mini[]; children: Mini[]; unions: { id: string; partner: Mini | null; date: string; place: string }[]; photos: number; files: number[]; events: number; sources: number;
}
export const invoke = (channel: string, ...args: unknown[]) => window.electronAPI!.invoke(channel, ...args);
export const years = (m: { born: number | null; died: number | null }) => (m.born || m.died ? ` (${m.born ?? '?'}${m.died ? `–${m.died}` : '–'})` : '');
