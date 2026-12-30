import { del, get, set } from "idb-keyval";

export type SavedItem = {
  id: string;
  filePath?: string;
  name: string;
  ext: string;
  kind: "image" | "raw" | "other";
  width?: number;
  height?: number;
  exif?: { 
    Make?: string; 
    Model?: string;
    GPSLatitude?: number;
    GPSLongitude?: number;
    GPSLatitudeRef?: string;
    GPSLongitudeRef?: string;
    [key: string]: any;
  };
  rating?: number;
  keywords?: string[];
  dateTaken?: number; // epoch ms
  people?: string[];
  location?: string;
  gpsCoordinates?: { latitude: number; longitude: number };
};

export type FamilyRelationshipType = 'parent' | 'child' | 'spouse' | 'sibling';

export type FamilyRelationship = {
  id: string;
  personA: string; // Nom de la première personne
  personB: string; // Nom de la seconde personne  
  relationshipType: FamilyRelationshipType;
  created: number; // timestamp
};

export type FamilyPerson = {
  gender?: string | null;
  deadEnd?: boolean;
  name: string;
  generation: number;
  parents: string[];
  spouse?: string;
  children: string[];
  /** Unions, de la plus ancienne à la plus récente. */
  unions?: { with: string; date?: string; place?: string }[];
  sosaTafel?: number;
  birthDate?: string;
  /** Année grégorienne calculée par la base (dates républicaines, juliennes, hébraïques comprises). */
  birthYear?: number;
  deathYear?: number;
  deathDate?: string;
  birthPlace?: string;
  deathPlace?: string;
  notes?: string;
  isAlive?: boolean;
  profession?: string;
  researchDone?: boolean;
  private?: boolean;
  privateFields?: string[];
  birthLat?: number;
  birthLon?: number;
  deathLat?: number;
  deathLon?: number;
};

export type Settings = {
  size: number;
  sort: string;
  familyRelationships?: FamilyRelationship[];
  familyPeople?: Record<string, FamilyPerson>;
  rootPerson?: string; // Personne racine pour la navigation Sosa
};

const LIBRARY_KEY = "photobridge:library";
const SETTINGS_KEY = "photobridge:settings";

export async function saveLibrary(items: SavedItem[]) {
  await set(LIBRARY_KEY, items);
}
export async function loadLibrary(): Promise<SavedItem[] | null> {
  return (await get<SavedItem[] | null>(LIBRARY_KEY)) || null;
}
export async function clearLibrary() {
  await del(LIBRARY_KEY);
}

export async function saveSettings(settings: Settings) {
  await set(SETTINGS_KEY, settings);
}
export async function loadSettings(): Promise<Settings | null> {
  return (await get<Settings | null>(SETTINGS_KEY)) || null;
}
