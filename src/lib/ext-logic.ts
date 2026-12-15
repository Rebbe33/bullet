// Logique pure des liens avec les autres applis (projet A) : testable sans serveur.

export const TZ = 'Europe/Paris';

/** Date YYYY-MM-DD (heure de Paris) d'un horodatage */
export function parisDate(ts: string | Date): string {
  const d = typeof ts === 'string' ? new Date(ts) : ts;
  return new Intl.DateTimeFormat('en-CA', {
    timeZone: TZ,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).format(d);
}

const parse = (s: string) => {
  const [y, m, d] = s.split('-').map(Number);
  return new Date(Date.UTC(y, m - 1, d));
};
const fmt = (d: Date) => d.toISOString().slice(0, 10);
export const addDaysISO = (s: string, n: number) => fmt(new Date(parse(s).getTime() + n * 86400000));
export const daysBetween = (a: string, b: string) => Math.round((parse(b).getTime() - parse(a).getTime()) / 86400000);

// ---------- Gîtes ----------

export interface Reservation {
  id: string;
  gite_id: string | null;
  nom_locataire: string;
  date_arrivee: string;
  date_depart: string;
  nb_personnes: number | null;
  statut: string | null;
  notes: string | null;
}

/**
 * Ménage validé = dans l'appli gîtes, un passage (ou une session d'heures) du même gîte
 * enregistré à partir du jour du départ, et au plus tard le jour de l'arrivée suivante.
 */
export function menageDone(
  r: Reservation,
  all: Reservation[],
  doneDates: Map<string, string[]> // gite_id -> dates (YYYY-MM-DD) des ménages enregistrés
): boolean {
  const next = all
    .filter((x) => x.gite_id === r.gite_id && x.id !== r.id && x.date_arrivee >= r.date_depart)
    .map((x) => x.date_arrivee)
    .sort()[0];
  return (doneDates.get(r.gite_id ?? '') ?? []).some((d) => d >= r.date_depart && (!next || d <= next));
}

export interface PassageRow {
  gite_id: string | null;
  numero: number;
  cloture: boolean | null;
  date_passage: string;
}

export interface MaterielTask {
  gite_id: string | null;
  freq: number;
  last_done_passage: number | null;
  materiel: string | null;
}

/**
 * Numéro du prochain ménage d'un gîte, comme dans l'appli gîtes :
 * dernier numéro + 1, sauf si un passage est déjà ouvert (non clôturé) : c'est lui le ménage en cours.
 */
export function nextPassage(passages: PassageRow[], giteId: string | null): { next: number; open: boolean } {
  const mine = passages.filter((p) => p.gite_id === giteId);
  const max = mine.reduce((m, p) => Math.max(m, p.numero), 0);
  const open = mine.some((p) => p.numero === max && max > 0 && !p.cloture);
  return { next: open ? max : max + 1, open };
}

/** Matériel à emporter : celui des tâches dues au passage `next` (même règle que l'appli gîtes), sans doublons */
export function materielAEmporter(tasks: MaterielTask[], giteId: string | null, next: number): string[] {
  const seen = new Set<string>();
  const out: string[] = [];
  for (const t of tasks) {
    if (t.gite_id !== giteId || !t.materiel?.trim()) continue;
    if (next - (t.last_done_passage ?? 0) < t.freq) continue;
    for (const m of t.materiel.split(',').map((x) => x.trim()).filter(Boolean)) {
      const k = m.toLowerCase();
      if (seen.has(k)) continue;
      seen.add(k);
      out.push(m);
    }
  }
  return out;
}

export const isCancelled = (r: Pick<Reservation, 'statut'>) => /annul/i.test(r.statut ?? '');

// ---------- Plantes (même règles que l'appli plantes) ----------

export const CARE_LABELS: Record<string, { label: string; emoji: string }> = {
  arrosage: { label: 'Arrosage', emoji: '💧' },
  brumisation: { label: 'Brumisation', emoji: '🌫️' },
  nettoyage: { label: 'Nettoyage des feuilles', emoji: '🧽' },
  engrais: { label: 'Engrais', emoji: '🌱' },
  rempotage: { label: 'Rempotage', emoji: '🪴' },
  bilan: { label: 'Bilan santé', emoji: '🩺' },
};

/** Hiver = novembre à mars */
export const isWinterISO = (iso: string) => {
  const m = Number(iso.slice(5, 7));
  return m >= 11 || m <= 3;
};

export interface PlantTask {
  plant_id: string;
  care_type: string;
  freq_summer: number;
  freq_winter: number | null;
  last_done: string | null;
}

/** Fréquence effective, ou null si le soin est en pause */
export function effectiveFreq(t: Pick<PlantTask, 'freq_summer' | 'freq_winter'>, today: string): number | null {
  const f = isWinterISO(today) && t.freq_winter !== null ? t.freq_winter : t.freq_summer;
  return f > 0 ? f : null;
}

/** Soins à faire aujourd'hui (ou en retard), regroupés par type de soin */
export function plantsDue(
  tasks: PlantTask[],
  plantNames: Map<string, string>, // seulement les plantes non archivées
  today: string
): { count: number; groups: { code: string; label: string; emoji: string; plants: string[] }[] } {
  const groups = new Map<string, string[]>();
  let count = 0;
  for (const t of tasks) {
    const name = plantNames.get(t.plant_id);
    if (!name) continue;
    const f = effectiveFreq(t, today);
    if (f === null) continue;
    const due = t.last_done ? addDaysISO(t.last_done, f) : today;
    if (due > today) continue;
    count++;
    groups.set(t.care_type, [...(groups.get(t.care_type) ?? []), name]);
  }
  return {
    count,
    groups: [...groups.entries()].map(([code, plants]) => ({
      code,
      label: CARE_LABELS[code]?.label ?? code,
      emoji: CARE_LABELS[code]?.emoji ?? '🌿',
      plants: plants.sort((a, b) => a.localeCompare(b, 'fr')),
    })),
  };
}

// ---------- Apprentissage (SkillForge) ----------

/** Un nœud de l'arborescence d'un cours : un groupe (avec des enfants) ou un pas à cocher */
export interface LearnNode {
  id: string;
  name: string;
  type: 'group' | 'step';
  done?: boolean;
  /** date (AAAA-MM-JJ) à laquelle SkillForge a vu le pas coché */
  doneAt?: string;
  children?: LearnNode[];
}

export interface LearnDomain {
  id: string;
  name: string;
  icon: string | null;
  tree: LearnNode[] | null;
  updated_at: string | null;
}

export interface LearnItem {
  domain: string;
  /** identifiants, pour ouvrir SkillForge directement au bon endroit */
  domainId: string;
  icon: string | null;
  /** nom du palier (le groupe qui contient le prochain pas) */
  palier: string;
  groupId: string;
  /** texte du prochain pas à faire */
  step: string;
  stepId: string;
  /** avancement dans ce palier */
  groupDone: number;
  groupTotal: number;
  /** avancement dans tout le cours */
  done: number;
  total: number;
  /** le cours a été travaillé aujourd'hui (dernière modification) */
  doneToday: boolean;
}

/** Premier pas non coché (dans l'ordre de l'arbre), avec son palier ; null si tout est fait */
export function nextStep(
  tree: LearnNode[] | null | undefined
): { palier: string; groupId: string; step: string; stepId: string; groupDone: number; groupTotal: number } | null {
  const walk = (nodes: LearnNode[], parent: string, parentId: string): ReturnType<typeof nextStep> => {
    const steps = nodes.filter((n) => n.type === 'step');
    const first = steps.find((n) => !n.done);
    if (first)
      return { palier: parent, groupId: parentId, step: first.name, stepId: first.id, groupDone: steps.filter((n) => n.done).length, groupTotal: steps.length };
    for (const g of nodes.filter((n) => n.type === 'group')) {
      const r = walk(g.children ?? [], g.name, g.id);
      if (r) return r;
    }
    return null;
  };
  return walk(tree ?? [], '', '');
}

export function countSteps(tree: LearnNode[] | null | undefined): { done: number; total: number } {
  let done = 0;
  let total = 0;
  const walk = (nodes: LearnNode[]) => {
    for (const n of nodes) {
      if (n.type === 'step') {
        total++;
        if (n.done) done++;
      } else walk(n.children ?? []);
    }
  };
  walk(tree ?? []);
  return { done, total };
}

/** Petit hash stable : le tirage au hasard reste le même toute la journée */
export function hashStr(s: string): number {
  let h = 2166136261;
  for (let i = 0; i < s.length; i++) {
    h ^= s.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return h >>> 0;
}

/** Nombre de pas cochés un jour donné dans un cours (grâce à `doneAt`) */
export function stepsDoneOn(tree: LearnNode[] | null | undefined, day: string): number {
  let n = 0;
  const walk = (nodes: LearnNode[]) => {
    for (const x of nodes) {
      if (x.type === 'step') {
        if (x.done && x.doneAt === day) n++;
      } else walk(x.children ?? []);
    }
  };
  walk(tree ?? []);
  return n;
}

const hasDoneAt = (tree: LearnNode[] | null | undefined): boolean => {
  for (const x of tree ?? []) {
    if (x.type === 'step' ? !!x.doneAt : hasDoneAt(x.children)) return true;
  }
  return false;
};

/** Activité par jour (tous cours confondus) + part du cours de fond ; `tracking` = SkillForge date déjà les pas */
export function learnActivity(
  domains: LearnDomain[],
  focusName = 'tatouage'
): { days: Record<string, { n: number; focus: number }>; tracking: boolean } {
  const days: Record<string, { n: number; focus: number }> = {};
  let tracking = false;
  for (const d of domains) {
    const isFocus = d.name.trim().toLowerCase() === focusName;
    const walk = (nodes: LearnNode[]) => {
      for (const x of nodes) {
        if (x.type === 'step') {
          if (x.done && x.doneAt) {
            tracking = true;
            const e = (days[x.doneAt] ??= { n: 0, focus: 0 });
            e.n++;
            if (isFocus) e.focus++;
          }
        } else walk(x.children ?? []);
      }
    };
    walk(d.tree ?? []);
  }
  return { days, tracking };
}

/** Série de jours consécutifs avec au moins un pas (jusqu'à aujourd'hui, ou hier si rien aujourd'hui) */
export function learnStreak(days: Record<string, { n: number }>, today: string): number {
  let d = days[today]?.n ? today : addDaysISO(today, -1);
  let n = 0;
  while (days[d]?.n) {
    n++;
    d = addDaysISO(d, -1);
  }
  return n;
}

/** Niveau d'intensité (0 = rien) selon le nombre de pas dans la journée */
export const learnLevel = (n: number) => (n <= 0 ? 0 : n === 1 ? 1 : n <= 3 ? 2 : n <= 6 ? 3 : 4);

export function learnItem(d: LearnDomain, today: string, tracking = false): LearnItem | null {
  const n = nextStep(d.tree);
  if (!n) return null;
  const { done, total } = countSteps(d.tree);
  return {
    domain: d.name,
    domainId: d.id,
    icon: d.icon,
    ...n,
    done,
    total,
    doneToday: tracking ? stepsDoneOn(d.tree, today) > 0 : !!d.updated_at && parisDate(d.updated_at) === today,
  };
}

/** Le cours de fond (par défaut « Tatouage ») + un autre cours tiré au hasard pour la journée */
export function learnPicks(
  domains: LearnDomain[],
  today: string,
  focusName = 'tatouage'
): { focus: LearnItem | null; decouverte: LearnItem | null } {
  const isFocus = (d: LearnDomain) => d.name.trim().toLowerCase() === focusName;
  const focus = domains.find(isFocus);
  const tracking = domains.some((d) => hasDoneAt(d.tree));
  const others = domains
    .filter((d) => !isFocus(d) && nextStep(d.tree))
    .sort((a, b) => a.id.localeCompare(b.id));
  const pick = others.length ? others[hashStr(today) % others.length] : null;
  return {
    focus: focus ? learnItem(focus, today, tracking) : null,
    decouverte: pick ? learnItem(pick, today, tracking) : null,
  };
}

// ---------- Lecture ----------

/** Niveau d'intensité (0 = rien) selon les pages lues dans la journée */
export const readingLevel = (pages: number) => (pages <= 0 ? 0 : pages < 15 ? 1 : pages < 30 ? 2 : pages < 60 ? 3 : 4);
