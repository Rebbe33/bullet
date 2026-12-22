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
  /** rythme récent (pas par semaine) et semaines restantes à ce rythme ; null si pas assez de données */
  pacePerWeek: number | null;
  weeksLeft: number | null;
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

/**
 * Rythme des 4 dernières semaines (pas cochés / semaine) et durée restante à ce rythme.
 * Demande au moins 3 pas datés ; la fenêtre ne descend pas sous 7 jours pour ne pas
 * extrapoler un début en trombe.
 */
export function learnPace(
  tree: LearnNode[] | null | undefined,
  today: string
): { pacePerWeek: number; weeksLeft: number } | null {
  const { done, total } = countSteps(tree);
  const left = total - done;
  if (left <= 0) return null;
  const start = addDaysISO(today, -27);
  const dates: string[] = [];
  const walk = (nodes: LearnNode[]) => {
    for (const x of nodes) {
      if (x.type === 'step') {
        if (x.done && x.doneAt && x.doneAt >= start && x.doneAt <= today) dates.push(x.doneAt);
      } else walk(x.children ?? []);
    }
  };
  walk(tree ?? []);
  if (dates.length < 3) return null;
  dates.sort();
  const first = dates[0];
  let span = 1;
  for (let d = first; d < today; d = addDaysISO(d, 1)) span++;
  const days = Math.max(7, span);
  const pacePerWeek = (dates.length / days) * 7;
  return { pacePerWeek, weeksLeft: Math.max(1, Math.ceil(left / pacePerWeek)) };
}

/** « à ce rythme, tu finis dans ~6 semaines » */
export function paceLabel(it: { pacePerWeek: number | null; weeksLeft: number | null }): string | null {
  if (it.pacePerWeek == null || it.weeksLeft == null) return null;
  const w = it.weeksLeft;
  const rythme = it.pacePerWeek >= 10 ? Math.round(it.pacePerWeek) : Math.round(it.pacePerWeek * 10) / 10;
  const dans = w <= 1 ? 'moins d’une semaine' : w <= 16 ? `${w} semaines` : `~${Math.round(w / 4.345)} mois`;
  return `À ce rythme (${String(rythme).replace('.', ',')} pas/sem.), tu finis dans ${dans}`;
}

export function learnItem(d: LearnDomain, today: string, tracking = false): LearnItem | null {
  const n = nextStep(d.tree);
  if (!n) return null;
  const { done, total } = countSteps(d.tree);
  const pace = tracking ? learnPace(d.tree, today) : null;
  return {
    domain: d.name,
    domainId: d.id,
    icon: d.icon,
    ...n,
    done,
    total,
    doneToday: tracking ? stepsDoneOn(d.tree, today) > 0 : !!d.updated_at && parisDate(d.updated_at) === today,
    pacePerWeek: pace ? pace.pacePerWeek : null,
    weeksLeft: pace ? pace.weeksLeft : null,
  };
}

// ---------- Plan d'apprentissage (priorités + objectifs par jour) ----------

/** Un cours choisi dans Réglages : « fond » = tous les jours (objectif de pas), « decouverte » = un cours tiré par jour parmi la liste */
export interface PlanEntry {
  domain_id: string;
  role: 'fond' | 'decouverte';
  daily_goal: number;
  position: number;
}

export interface LearnLine extends LearnItem {
  role: 'fond' | 'decouverte';
  /** objectif de pas par jour */
  goal: number;
  /** pas faits aujourd'hui dans ce cours */
  doneCount: number;
}

export const normName = (s: string) =>
  s
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, ' ')
    .trim();

/** Sans plan enregistré : tatouage (3 pas/jour), dessin néo traditionnel (1), dessin (1) + une découverte au hasard */
const DEFAULT_FOND: { name: string; goal: number }[] = [
  { name: 'tatouage', goal: 3 },
  { name: 'dessin neo traditionnel', goal: 1 },
  { name: 'dessin', goal: 1 },
];

/** Lignes d'apprentissage du jour : cours de fond (ordre de priorité) + une découverte tirée selon les priorités */
export function learnLines(
  domains: LearnDomain[],
  plan: PlanEntry[] | null | undefined,
  today: string
): { lines: LearnLine[]; tracking: boolean; ordered: string[] } {
  const tracking = domains.some((d) => hasDoneAt(d.tree));
  const byId = new Map(domains.map((d) => [d.id, d]));
  let fond: PlanEntry[] = [];
  let disc: PlanEntry[] = [];
  if (plan && plan.length) {
    const sorted = [...plan].sort((x, y) => x.position - y.position);
    fond = sorted.filter((e) => e.role === 'fond');
    disc = sorted.filter((e) => e.role === 'decouverte');
  } else {
    DEFAULT_FOND.forEach((f, i) => {
      const d = domains.find((x) => normName(x.name) === f.name);
      if (d) fond.push({ domain_id: d.id, role: 'fond', daily_goal: f.goal, position: i });
    });
    const used = new Set(fond.map((e) => e.domain_id));
    const others = domains
      .filter((d) => !used.has(d.id) && nextStep(d.tree))
      .sort((a, b) => a.id.localeCompare(b.id));
    const pick = others.length ? others[hashStr(today) % others.length] : null;
    if (pick) disc = [{ domain_id: pick.id, role: 'decouverte', daily_goal: 1, position: 99 }];
  }
  const mk = (e: PlanEntry): LearnLine | null => {
    const d = byId.get(e.domain_id);
    const it = d ? learnItem(d, today, tracking) : null;
    if (!d || !it) return null;
    const doneCount = tracking ? stepsDoneOn(d.tree, today) : it.doneToday ? 1 : 0;
    return { ...it, role: e.role, goal: Math.max(1, e.daily_goal || 1), doneCount };
  };
  const lines: LearnLine[] = [];
  for (const e of fond) {
    const l = mk(e);
    if (l) lines.push(l);
  }
  // découverte : tirage stable pour la journée, pondéré (le 1er de la liste a le plus de chances)
  const avail = disc.filter((e) => byId.get(e.domain_id) && nextStep(byId.get(e.domain_id)!.tree));
  if (avail.length) {
    const weights = avail.map((_, i) => avail.length - i);
    let r = hashStr(today) % weights.reduce((a, b) => a + b, 0);
    let idx = 0;
    while (r >= weights[idx]) {
      r -= weights[idx];
      idx++;
    }
    const l = mk(avail[idx]);
    if (l) lines.push(l);
  }
  return { lines, tracking, ordered: [...fond, ...disc].map((e) => e.domain_id) };
}

export interface CatchupItem {
  domain: string;
  domainId: string;
  icon: string | null;
  palier: string;
  groupId: string;
  step: string;
  stepId: string;
}

/** Pas déjà cochés (dans l'ordre du cours) pour lesquels aucune carte de révision n'existe encore */
export function stepsWithoutCards(d: LearnDomain, hasCards: (stepId: string) => boolean): CatchupItem[] {
  const out: CatchupItem[] = [];
  const walk = (nodes: LearnNode[], palier: string, groupId: string) => {
    for (const x of nodes) {
      if (x.type === 'step') {
        if (x.done && !hasCards(x.id))
          out.push({ domain: d.name, domainId: d.id, icon: d.icon, palier, groupId, step: x.name, stepId: x.id });
      } else walk(x.children ?? [], x.name, x.id);
    }
  };
  walk(d.tree ?? [], '', '');
  return out;
}

export function allStepIds(tree: LearnNode[] | null | undefined): string[] {
  const ids: string[] = [];
  const walk = (nodes: LearnNode[]) => {
    for (const x of nodes) {
      if (x.type === 'step') ids.push(x.id);
      else walk(x.children ?? []);
    }
  };
  walk(tree ?? []);
  return ids;
}

// ---------- Revente (Resale Tracker) ----------

/** Nombre de jours avant le rappel « vérifier / baisser le prix » (à partir de la mise en vente ou de la dernière baisse) */
export const RESALE_PRICE_DELAY_DAYS = 14;

export interface ResaleItem {
  id: string;
  name: string;
  status: string;
  acquisition_date: string | null;
}
export interface ResaleTask {
  item_id: string;
  label: string;
  phase_position: number | null;
  position: number | null;
}
export interface ResaleListing {
  id: string;
  item_id: string;
  platform: string | null;
  listed_at: string | null;
  status: string;
}
export interface ResaleHistory {
  listing_id: string;
  changed_at: string | null;
}

/** Prochaine étape non cochée d'un article */
export interface ResaleStep {
  itemId: string;
  item: string;
  label: string;
}
/** Annonce dont le prix est à vérifier */
export interface ResalePrice {
  itemId: string;
  listingId: string;
  item: string;
  platform: string;
  /** date à partir de laquelle le rappel s'affiche */
  due: string;
  /** jours de retard (0 = c'est aujourd'hui) */
  late: number;
}
export interface ResaleData {
  prices: ResalePrice[];
  steps: ResaleStep[];
}

const day10 = (d: string | null | undefined) => (d ? String(d).slice(0, 10) : '');

/** Une ligne par article en stock / en vente : la première étape non cochée (phase_position, puis position) */
export function resaleNextSteps(items: ResaleItem[], undoneTasks: ResaleTask[]): ResaleStep[] {
  const best = new Map<string, ResaleTask>();
  for (const t of undoneTasks) {
    const cur = best.get(t.item_id);
    const a = [t.phase_position ?? 0, t.position ?? 0];
    const b = cur ? [cur.phase_position ?? 0, cur.position ?? 0] : null;
    if (!b || a[0] < b[0] || (a[0] === b[0] && a[1] < b[1])) best.set(t.item_id, t);
  }
  return items
    .filter((i) => (i.status === 'en_stock' || i.status === 'en_vente') && best.has(i.id))
    .sort(
      (x, y) =>
        (x.status === y.status ? 0 : x.status === 'en_vente' ? -1 : 1) ||
        day10(x.acquisition_date).localeCompare(day10(y.acquisition_date)) ||
        x.name.localeCompare(y.name, 'fr')
    )
    .map((i) => ({ itemId: i.id, item: i.name, label: best.get(i.id)!.label }));
}

/**
 * Rappels de prix : annonce « actif » sur un article « en_vente ». Date de référence = la plus récente entre
 * la mise en ligne et la dernière modification de prix ; le rappel s'affiche à partir de référence + délai.
 * Il disparaît tout seul quand le prix change (le compteur repart), que l'article est vendu ou l'annonce pausée/retirée.
 */
export function resalePriceReminders(
  items: ResaleItem[],
  listings: ResaleListing[],
  history: ResaleHistory[],
  today: string,
  delay = RESALE_PRICE_DELAY_DAYS
): ResalePrice[] {
  const sale = new Map(items.filter((i) => i.status === 'en_vente').map((i) => [i.id, i]));
  const lastChange = new Map<string, string>();
  for (const h of history) {
    const d = day10(h.changed_at);
    if (d && d > (lastChange.get(h.listing_id) ?? '')) lastChange.set(h.listing_id, d);
  }
  const out: ResalePrice[] = [];
  for (const l of listings) {
    const it = sale.get(l.item_id);
    if (!it || l.status !== 'actif') continue;
    const ref = [day10(l.listed_at), lastChange.get(l.id) ?? ''].sort().pop() || '';
    if (!ref) continue;
    const due = addDaysISO(ref, delay);
    if (due > today) continue;
    out.push({ itemId: it.id, listingId: l.id, item: it.name, platform: l.platform ?? '', due, late: daysBetween(due, today) });
  }
  return out.sort((a, b) => a.due.localeCompare(b.due) || a.item.localeCompare(b.item, 'fr'));
}

// ---------- Lecture ----------

/** Niveau d'intensité (0 = rien) selon les pages lues dans la journée */
export const readingLevel = (pages: number) => (pages <= 0 ? 0 : pages < 15 ? 1 : pages < 30 ? 2 : pages < 60 ? 3 : 4);
