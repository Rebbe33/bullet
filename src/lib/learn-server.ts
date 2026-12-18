import type { SupabaseClient } from '@supabase/supabase-js';
import { allStepIds, parisDate, stepsWithoutCards, type CatchupItem, type LearnDomain, type PlanEntry } from './ext-logic';

/** Cours de SkillForge (filtrés sur ton compte si A_BIBLIO_USER_ID est renseigné) */
export async function loadDomains(a: SupabaseClient): Promise<LearnDomain[]> {
  const uid = process.env.A_BIBLIO_USER_ID;
  const cols = 'id,name,icon,tree,updated_at';
  let q = uid ? await a.from('domains').select(cols).eq('user_id', uid) : await a.from('domains').select(cols);
  if (!q.error && uid && (q.data ?? []).length === 0) q = await a.from('domains').select(cols);
  if (q.error) throw q.error;
  return (q.data ?? []) as LearnDomain[];
}

/** Plan d'apprentissage de la personne ; null si la table n'existe pas encore ou est vide */
export async function loadPlan(sb: SupabaseClient, uid?: string): Promise<PlanEntry[] | null> {
  let q = sb.from('bullet_learn_plan').select('domain_id,role,daily_goal,position');
  if (uid) q = q.eq('user_id', uid);
  const { data, error } = await q;
  if (error || !data || data.length === 0) return null;
  return data as PlanEntry[];
}

export interface Catchup {
  goal: number;
  doneToday: number;
  remaining: number;
  next: CatchupItem[];
}

export const CATCHUP_PER_DAY = 2;

/**
 * Rattrapage : pas déjà faits dans tes cours du plan qui n'ont encore aucune carte dans SkillForge.
 * Renvoie null si les cartes ne se rattachent pas aux pas (identifiants différents) : mieux vaut ne rien afficher.
 */
export async function loadCatchup(
  a: SupabaseClient,
  domains: LearnDomain[],
  ordered: string[],
  today: string
): Promise<Catchup | null> {
  const keys = new Set<string>();
  const todayKeys = new Set<string>();
  for (let from = 0; from < 20000; from += 1000) {
    const { data, error } = await a
      .from('skill_reviews')
      .select('domain_id,step_id,created_at')
      .range(from, from + 999);
    if (error) throw error;
    for (const r of (data ?? []) as { domain_id: string | null; step_id: string | null; created_at: string | null }[]) {
      if (!r.domain_id || !r.step_id) continue;
      const k = `${r.domain_id}|${r.step_id}`;
      keys.add(k);
      if (r.created_at && parisDate(r.created_at) === today) todayKeys.add(k);
    }
    if (!data || data.length < 1000) break;
  }
  // garde-fou : si aucune carte ne correspond à un pas, les identifiants ne sont pas les mêmes → on s'abstient
  if (keys.size > 0) {
    const known = new Set<string>();
    for (const d of domains) for (const id of allStepIds(d.tree)) known.add(`${d.id}|${id}`);
    let match = false;
    for (const k of keys) if (known.has(k)) { match = true; break; }
    if (!match) return null;
  }
  const byId = new Map(domains.map((d) => [d.id, d]));
  const queue: CatchupItem[] = [];
  for (const id of ordered) {
    const d = byId.get(id);
    if (d) queue.push(...stepsWithoutCards(d, (stepId) => keys.has(`${d.id}|${stepId}`)));
  }
  const doneToday = todayKeys.size;
  return {
    goal: CATCHUP_PER_DAY,
    doneToday,
    remaining: queue.length,
    next: queue.slice(0, Math.max(0, CATCHUP_PER_DAY - doneToday)),
  };
}
