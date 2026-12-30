import { tr } from "@/lib/i18n";
import { useState, useEffect, useCallback, useRef } from 'react';
import { toast } from 'sonner';
import { assignGenerations, assignSosa, fatherMother } from '@/lib/generations';
import { loadSettings, saveSettings, type Settings, type FamilyRelationship, type FamilyPerson } from '@/lib/storage';

// ─── Source de vérité ────────────────────────────────────────────────────────
// Dans l'application de bureau, l'arbre vit dans la base SQLite (personnes à identifiant
// stable, homonymes possibles). L'interface continue de désigner les gens par un libellé
// unique (« Jean Martin », ou « Jean Martin (1930) » s'il y a des homonymes).
// Dans un navigateur simple (développement), on garde l'ancien stockage IndexedDB.
const hasElectron = () => typeof window !== 'undefined' && !!window.electronAPI;
const ipc = (channel: string, ...args: any[]) => window.electronAPI!.invoke(channel, ...args);

type TreeModel = {
  details: Record<string, { id: string; name: string } & Partial<FamilyPerson>>;
  idByLabel: Record<string, string>;
  relationships: FamilyRelationship[];
  rootPerson: string;
};

// Champs de l'interface -> colonnes de la base
const DETAIL_TO_COLUMN: Record<string, string> = {
  birthDate: 'birth_date', deathDate: 'death_date', birthPlace: 'birth_place', deathPlace: 'death_place',
  birthLat: 'birth_lat', birthLon: 'birth_lon', deathLat: 'death_lat', deathLon: 'death_lon',
  notes: 'notes', isAlive: 'living', profession: 'profession', researchDone: 'research_done', deadEnd: 'dead_end', private: 'private', privateFields: 'private_fields',
};

export interface NavigationHistory {
  person: string;
  timestamp: number;
}

export function useFamilyData() {
  const [settings, setSettings] = useState<Settings>({ size: 150, sort: "date" });
  const [familyPeople, setFamilyPeople] = useState<Record<string, FamilyPerson>>({});
  const [familyRelationships, setFamilyRelationships] = useState<FamilyRelationship[]>([]);
  const [currentPerson, setCurrentPerson] = useState<string>('');
  const [rootPerson, setRootPerson] = useState<string>('');
  const [navigationHistory, setNavigationHistory] = useState<NavigationHistory[]>([]);
  const [historyIndex, setHistoryIndex] = useState(-1);
  // Ref to preserve manually-edited person details across relationship-triggered re-generations
  const familyPeopleRef = useRef<Record<string, FamilyPerson>>({});
  const idByLabel = useRef<Record<string, string>>({});
  const labelById = useRef<Map<string, string>>(new Map());
  useEffect(() => { familyPeopleRef.current = familyPeople; }, [familyPeople]);
  const currentPersonRef = useRef<string | null>(null);
  useEffect(() => { currentPersonRef.current = currentPerson ?? null; }, [currentPerson]);

  // Chargement initial
  useEffect(() => {
    loadFamilyData();
  }, []);

  const loadFamilyData = async () => {
    console.log('🔄 Chargement des données familiales...');
    try {
      const savedSettings = await loadSettings();
      if (hasElectron()) {
        if (savedSettings) setSettings(savedSettings);
        await loadFromDatabase(savedSettings);
        return;
      }
      if (savedSettings) {
        setSettings(savedSettings);
        setFamilyRelationships(savedSettings.familyRelationships || []);
        setFamilyPeople(savedSettings.familyPeople || {});
        setRootPerson(savedSettings.rootPerson || '');
        
        // Définir la personne actuelle comme la racine ou la première personne
        if (savedSettings.rootPerson) {
          setCurrentPerson(savedSettings.rootPerson);
        } else if (savedSettings.familyPeople && Object.keys(savedSettings.familyPeople).length > 0) {
          const firstPerson = Object.keys(savedSettings.familyPeople)[0];
          setCurrentPerson(firstPerson);
        }
        
        console.log(`👨‍👩‍👧‍👦 Données familiales chargées: ${Object.keys(savedSettings.familyPeople || {}).length} personnes, ${(savedSettings.familyRelationships || []).length} relations`);
      }
    } catch (error) {
      console.error('❌ Erreur lors du chargement des données familiales:', error);
    }
  };

  const applyModel = (model: TreeModel) => {
    idByLabel.current = model.idByLabel;
    labelById.current = new Map(Object.entries(model.idByLabel).map(([label, id]) => [id, label]));
    setFamilyRelationships(model.relationships);
    const people: Record<string, FamilyPerson> = {};
    for (const [label, d] of Object.entries(model.details)) {
      const { id: _id, name: _name, ...rest } = d;
      people[label] = { name: label, generation: 0, parents: [], children: [], ...rest };
    }
    setFamilyPeople(people);
    setRootPerson(model.rootPerson);
  };

  const loadFromDatabase = async (legacy: Settings | null) => {
    const status = await ipc('genealogy:status');
    if (!status.imported) {
      // Première ouverture depuis la migration : on reprend l'ancien arbre (IndexedDB, conservé tel quel).
      const imported = await ipc('genealogy:import-legacy', legacy || {});
      if (!imported.success) throw new Error(imported.error || tr("Reprise de l'ancien arbre impossible"));
      const skipped = imported.report?.skipped?.length ?? 0;
      if (skipped) toast.warning(tr("{0} relation(s) de l'ancien arbre n'ont pas pu être reprises (incohérences).", skipped));
    }
    const res = await ipc('genealogy:load');
    if (!res.success) throw new Error(res.error || tr("Chargement de l'arbre impossible"));
    // Un rechargement (ajout d'un proche, fusion, modification d'une union…) ne doit pas faire sauter l'écran
    // vers la personne racine : on reste sur la même personne, retrouvée par son identifiant (son libellé peut changer
    // quand un homonyme apparaît).
    const prevLabel = currentPersonRef.current;
    const prevId = prevLabel ? idByLabel.current[prevLabel] : null;
    applyModel(res.model);
    const kept = prevId ? Object.entries(res.model.idByLabel as Record<string, string>).find(([, v]) => v === prevId)?.[0] : null;
    const first = kept || res.model.rootPerson || Object.keys(res.model.details)[0];
    if (first) setCurrentPerson(first);
  };

  /** Applique une commande IPC qui renvoie le nouvel arbre ; affiche l'erreur sinon. */
  const runTreeCommand = async (channel: string, payload: any): Promise<TreeModel | null> => {
    try {
      const res = await ipc(channel, payload);
      if (!res.success) { toast.error(res.error || tr("Action impossible")); return null; }
      applyModel(res.model);
      return res.model as TreeModel;
    } catch (error: any) {
      toast.error(error?.message || tr("Action impossible"));
      return null;
    }
  };

  const saveFamilyData = async () => {
    if (hasElectron()) return; // chaque modification est déjà enregistrée dans la base
    console.log('💾 Sauvegarde des données familiales...');
    try {
      const updatedSettings: Settings = {
        ...settings,
        familyRelationships,
        familyPeople,
        rootPerson
      };
      
      await saveSettings(updatedSettings);
      setSettings(updatedSettings);
      console.log(`✅ Données familiales sauvegardées: ${Object.keys(familyPeople).length} personnes, ${familyRelationships.length} relations`);
    } catch (error) {
      console.error('❌ Erreur lors de la sauvegarde des données familiales:', error);
    }
  };

  // Génération automatique des personnes à partir des relations
  const generateFamilyPeople = useCallback(() => {
    const people: Record<string, FamilyPerson> = {};
    
    // Créer les personnes de base
    familyRelationships.forEach(rel => {
      if (!people[rel.personA]) {
        people[rel.personA] = {
          name: rel.personA,
          generation: 0,
          parents: [],
          children: []
        };
      }
      if (!people[rel.personB]) {
        people[rel.personB] = {
          name: rel.personB,
          generation: 0,
          parents: [],
          children: []
        };
      }
    });

    // Merge manually-edited extra fields (birthDate, deathDate, etc.) from the ref
    const savedPeople = familyPeopleRef.current;

    // Construire les relations
    familyRelationships.forEach(rel => {
      const personA = people[rel.personA];
      const personB = people[rel.personB];
      
      switch (rel.relationshipType) {
        case 'parent':
          if (!personB.parents.includes(rel.personA)) {
            personB.parents.push(rel.personA);
          }
          if (!personA.children.includes(rel.personB)) {
            personA.children.push(rel.personB);
          }
          break;
        case 'child':
          if (!personA.parents.includes(rel.personB)) {
            personA.parents.push(rel.personB);
          }
          if (!personB.children.includes(rel.personA)) {
            personB.children.push(rel.personA);
          }
          break;
        case 'spouse':
          personA.spouse = rel.personB;
          personB.spouse = rel.personA;
          break;
      }
    });

    // Calculer les générations
    calculateGenerations(people);

    // Restore manually-edited fields from ref
    Object.values(people).forEach(p => {
      const saved = savedPeople[p.name];
      if (saved) {
        if (saved.gender !== undefined) p.gender = saved.gender;
        if (saved.unions !== undefined) p.unions = saved.unions;
        if (saved.deadEnd !== undefined) p.deadEnd = saved.deadEnd;
        if (saved.birthDate !== undefined) p.birthDate = saved.birthDate;
        if (saved.deathDate !== undefined) p.deathDate = saved.deathDate;
        if (saved.birthPlace !== undefined) p.birthPlace = saved.birthPlace;
        if (saved.deathPlace !== undefined) p.deathPlace = saved.deathPlace;
        if (saved.notes !== undefined) p.notes = saved.notes;
        if (saved.sosaTafel !== undefined) p.sosaTafel = saved.sosaTafel;
        if (saved.isAlive !== undefined) p.isAlive = saved.isAlive;
        if (saved.profession !== undefined) p.profession = saved.profession;
        if (saved.researchDone !== undefined) p.researchDone = saved.researchDone;
        if (saved.private !== undefined) p.private = saved.private;
        if (saved.privateFields !== undefined) p.privateFields = saved.privateFields;
        if (saved.birthLat !== undefined) p.birthLat = saved.birthLat;
        if (saved.birthLon !== undefined) p.birthLon = saved.birthLon;
        if (saved.deathLat !== undefined) p.deathLat = saved.deathLat;
        if (saved.deathLon !== undefined) p.deathLon = saved.deathLon;
      }
    });

    // Le père à gauche, la mère à droite, quel que soit l'ordre dans lequel les liens ont été enregistrés.
    for (const p of Object.values(people)) if (p.parents.length === 2) p.parents = fatherMother(p.parents, people).filter((n): n is string => !!n);
    calculateSosa(people, rootPerson);

    return people;
  }, [familyRelationships, rootPerson]);

  const calculateSosa = (people: Record<string, FamilyPerson>, root: string) => assignSosa(people, root);

  const calculateGenerations = (people: Record<string, FamilyPerson>) => assignGenerations(people, rootPerson || undefined);

  // Navigation
  const navigateTo = (person: string) => {
    if (person && person !== currentPerson) {
      // Ajouter à l'historique
      const newHistory = navigationHistory.slice(0, historyIndex + 1);
      newHistory.push({ person: currentPerson, timestamp: Date.now() });
      setNavigationHistory(newHistory);
      setHistoryIndex(newHistory.length - 1);
      
      setCurrentPerson(person);
      console.log(`🧭 Navigation vers: ${person}`);
    }
  };

  const goToPrevious = () => {
    if (historyIndex > 0) {
      setHistoryIndex(historyIndex - 1);
      setCurrentPerson(navigationHistory[historyIndex - 1].person);
    }
  };

  const goToNext = () => {
    if (historyIndex < navigationHistory.length - 1) {
      setHistoryIndex(historyIndex + 1);
      setCurrentPerson(navigationHistory[historyIndex + 1].person);
    }
  };

  const goToRoot = () => {
    if (rootPerson && rootPerson !== currentPerson) {
      navigateTo(rootPerson);
    }
  };

  const setAsRoot = (person: string) => {
    if (hasElectron()) ipc('genealogy:set-root', idByLabel.current[person] ?? null).catch(() => {});
    setRootPerson(person);
    setCurrentPerson(person);
    // Réinitialiser l'historique
    setNavigationHistory([]);
    setHistoryIndex(-1);
    console.log(`🏠 Nouvelle personne racine: ${person}`);
  };

  const renamePerson = async (oldName: string, newName: string) => {
    if (hasElectron()) {
      const id = idByLabel.current[oldName];
      if (!id) return;
      const model = await runTreeCommand('genealogy:rename-person', { id, name: newName });
      if (model && currentPerson === oldName) {
        const label = Object.entries(model.idByLabel).find(([, v]) => v === id)?.[0];
        if (label) setCurrentPerson(label);
      }
      return;
    }
    setFamilyRelationships(prev => prev.map(rel => ({
      ...rel,
      personA: rel.personA === oldName ? newName : rel.personA,
      personB: rel.personB === oldName ? newName : rel.personB,
    })));
    if (rootPerson === oldName) setRootPerson(newName);
    if (currentPerson === oldName) setCurrentPerson(newName);
  };

  const deletePersonFromTree = async (name: string) => {
    if (hasElectron()) {
      // Retire la personne de l'arbre ; sa fiche et ses photos sont conservées.
      const id = idByLabel.current[name];
      if (id) await runTreeCommand('genealogy:detach-person', id);
      if (currentPerson === name) setCurrentPerson('');
      return;
    }
    setFamilyRelationships(prev => prev.filter(rel => rel.personA !== name && rel.personB !== name));
    if (rootPerson === name) setRootPerson('');
    if (currentPerson === name) setCurrentPerson('');
  };

  /** Supprime la personne partout (fiche, relations, liens photo). Retourne false si l'action n'a pas pu être faite. */
  const deletePersonEverywhere = async (name: string): Promise<boolean> => {
    const id = idByLabel.current[name];
    if (!id) return false;
    const model = await runTreeCommand('genealogy:delete-person', id);
    if (model && currentPerson === name) setCurrentPerson('');
    return model !== null;
  };

  const setPersonGender = async (name: string, gender: 'M' | 'F' | null): Promise<boolean> => {
    const id = idByLabel.current[name];
    if (!id) return false;
    const res = await ipc('genealogy:update-person', { id, patch: { gender } });
    if (res.success) setFamilyPeople((all) => (all[name] ? { ...all, [name]: { ...all[name], gender } } : all));
    return !!res.success;
  };

  const updatePersonDetails = (name: string, details: {
    birthDate?: string; deathDate?: string;
    birthPlace?: string; deathPlace?: string;
    notes?: string; isAlive?: boolean;
    profession?: string; researchDone?: boolean; deadEnd?: boolean; private?: boolean; privateFields?: string[];
    birthLat?: number; birthLon?: number;
    deathLat?: number; deathLon?: number;
  }) => {
    if (hasElectron()) {
      const id = idByLabel.current[name];
      if (id) {
        const patch: Record<string, unknown> = {};
        for (const [key, value] of Object.entries(details)) {
          const column = DETAIL_TO_COLUMN[key];
          if (column) patch[column] = value === undefined ? null : value;
        }
        ipc('genealogy:update-person', { id, patch }).then((r) => {
          if (!r.success) toast.error(r.error || tr("Enregistrement impossible"));
          // Les années (tous calendriers) sont calculées par la base : on relit l'arbre après un changement de date.
          else if ('birthDate' in details || 'deathDate' in details) void loadFamilyData();
        }).catch(() => toast.error(tr("Enregistrement impossible")));
      }
    }
    setFamilyPeople(prev => {
      if (!prev[name]) return prev;
      return { ...prev, [name]: { ...prev[name], ...details } };
    });
  };

  // Ajout de relations
  const addRelationship = (personA: string, personB: string, relationshipType: FamilyRelationship['relationshipType']) => {
    if (hasElectron()) {
      const ref = (label: string) => (idByLabel.current[label] ? { id: idByLabel.current[label] } : { name: label });
      return runTreeCommand('genealogy:add-relationship', { a: ref(personA), b: ref(personB), type: relationshipType });
    }
    const newRelationship: FamilyRelationship = {
      id: `${Date.now()}-${Math.random().toString(36).substr(2, 9)}`,
      personA,
      personB,
      relationshipType,
      created: Date.now()
    };
    
    setFamilyRelationships(prev => [...prev, newRelationship]);
    console.log(`👨‍👩‍👧‍👦 Nouvelle relation ajoutée: ${personA} ${relationshipType} ${personB}`);
  };

  /** Retire ou inverse un lien existant (A et B désignés par leur libellé). Renvoie l'arbre mis à jour, ou null en cas d'échec (message affiché). */
  const changeRelationship = (action: 'remove' | 'reverse', personA: string, personB: string, relationshipType: 'parent' | 'child' | 'spouse' | 'sibling') => {
    const a = idByLabel.current[personA], b = idByLabel.current[personB];
    if (!hasElectron() || !a || !b) return Promise.resolve(null);
    return runTreeCommand(action === 'remove' ? 'genealogy:remove-relationship' : 'genealogy:reverse-relationship', { a: { id: a }, b: { id: b }, type: relationshipType });
  };

  // Mise à jour des personnes générées
  useEffect(() => {
    if (familyRelationships.length > 0) {
      const generatedPeople = generateFamilyPeople();
      setFamilyPeople(generatedPeople);
    }
  }, [familyRelationships, generateFamilyPeople]);

  // Sauvegarde automatique
  useEffect(() => {
    if (Object.keys(familyPeople).length > 0 || familyRelationships.length > 0) {
      saveFamilyData();
    }
  }, [familyPeople, familyRelationships, rootPerson]);

  const getCurrentPersonData = (): FamilyPerson | undefined => {
    return familyPeople[currentPerson];
  };

  /** Identifiant (UUID) de la personne désignée par ce libellé — application de bureau uniquement. */
  const getPersonId = (label: string): string | null => idByLabel.current[label] ?? null;
  const getLabelOf = (id: string): string | null => labelById.current.get(id) ?? null;

  const getSiblings = (person: string): string[] => {
    const personData = familyPeople[person];
    if (!personData || personData.parents.length === 0) return [];
    
    const siblings: string[] = [];
    personData.parents.forEach(parentName => {
      const parent = familyPeople[parentName];
      if (parent) {
        parent.children.forEach(childName => {
          if (childName !== person && !siblings.includes(childName)) {
            siblings.push(childName);
          }
        });
      }
    });
    
    return siblings;
  };

  return {
    // État
    familyPeople,
    familyRelationships,
    currentPerson,
    rootPerson,
    navigationHistory,
    historyIndex,
    
    // Données de la personne actuelle
    getCurrentPersonData,
    getSiblings,
    getPersonId,
    getLabelOf,
    
    // Navigation
    navigateTo,
    goToPrevious,
    goToNext,
    goToRoot,
    setAsRoot,
    canGoBack: historyIndex > 0,
    canGoForward: historyIndex < navigationHistory.length - 1,
    
    // Modification
    addRelationship,
    changeRelationship,
    renamePerson,
    deletePersonFromTree,
    deletePersonEverywhere,
    setPersonGender,
    updatePersonDetails,
    loadFamilyData,
    saveFamilyData
  };
}