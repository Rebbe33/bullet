import { NextResponse } from 'next/server';
import { clientA, userContext } from '@/lib/server-ext';
import { loadResale } from '@/lib/resale-server';
import { loadCatchup, loadDomains, loadPlan, type Catchup } from '@/lib/learn-server';
import { loadGites } from '@/lib/gites-server';
import { addDaysISO } from '@/lib/ext-logic';
import { learnActivity, learnLines, type ResaleData, learnStreak, parisDate, plantsDue, type LearnLine, type PlantTask } from '@/lib/ext-logic';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

// Lecture seule du projet A : réservations + ménages (gîtes) et soins du jour (plantes)
export async function GET(req: Request) {
  const user = await userContext(req);
  if (!user) return NextResponse.json({ error: 'Non connectée' }, { status: 401 });
  const a = clientA();
  if (!a) return NextResponse.json({ error: 'Projet A non configuré (variables A_SUPABASE_…)' }, { status: 503 });

  const today = parisDate(new Date());
  const out: {
    today: string;
    gites: unknown[];
    plantes: ReturnType<typeof plantsDue> | null;
    maison: { total: number; restantes: number } | null;
    apprendre:
      | ({
          lines: LearnLine[];
          focus: LearnLine | null;
          rattrapage: Catchup | null;
          days: Record<string, { n: number; focus: number }>;
          streak: number;
          tracking: boolean;
          revisions: { due: number; reviewedToday: number } | null;
        })
      | null;
    revente: ResaleData | null;
    errors: string[];
  } = { today, gites: [], plantes: null, maison: null, apprendre: null, revente: null, errors: [] };

  // ----- Gîtes -----
  try {
    out.gites = await loadGites(a, today);
  } catch (e) {
    out.errors.push('gîtes : ' + (e instanceof Error ? e.message : String(e)));
  }

  // ----- Plantes -----
  try {
    const [tasks, plants] = await Promise.all([
      a.from('plantes_tasks').select('plant_id,care_type,freq_summer,freq_winter,last_done').eq('active', true),
      a.from('plantes_plants').select('id,name').eq('archived', false),
    ]);
    if (tasks.error) throw tasks.error;
    if (plants.error) throw plants.error;
    const names = new Map((plants.data ?? []).map((p: { id: string; name: string }) => [p.id, p.name]));
    out.plantes = plantsDue((tasks.data ?? []) as PlantTask[], names, today);
  } catch (e) {
    out.errors.push('plantes : ' + (e instanceof Error ? e.message : String(e)));
  }

  // ----- Ménage maison : tâches prévues aujourd'hui (comme l'écran « Aujourd'hui » de l'appli) -----
  try {
    const { data, error } = await a.from('menage_planning').select('id,date_faite').eq('date_prevue', today);
    if (error) throw error;
    const rows = (data ?? []) as { id: string; date_faite: string | null }[];
    out.maison = { total: rows.length, restantes: rows.filter((r) => !r.date_faite).length };
  } catch (e) {
    out.errors.push('ménage : ' + (e instanceof Error ? e.message : String(e)));
  }

  // ----- Revente (Resale Tracker) : prochaine étape par article + rappels de prix, lecture seule -----
  try {
    out.revente = await loadResale(a, today);
  } catch (e) {
    out.errors.push('revente : ' + (e instanceof Error ? e.message : String(e)));
  }

  // ----- Apprentissage (SkillForge) : cours de fond + découverte du jour -----
  try {
    const domains = await loadDomains(a);
    const plan = await loadPlan(user.sb, user.id);
    const act = learnActivity(domains);
    const built = learnLines(domains, plan, today);
    out.apprendre = {
      lines: built.lines,
      focus: built.lines.find((l) => l.role === 'fond') ?? null,
      rattrapage: null,
      days: act.days,
      streak: learnStreak(act.days, today),
      tracking: act.tracking,
      revisions: null,
    };
    // rattrapage : pas déjà faits sans carte de révision
    try {
      out.apprendre.rattrapage = await loadCatchup(a, domains, built.ordered, today);
    } catch (e) {
      out.errors.push('rattrapage : ' + (e instanceof Error ? e.message : String(e)));
    }
    // révisions (cartes) : à faire aujourd'hui, et déjà faites aujourd'hui
    try {
      const [due, recent] = await Promise.all([
        a.from('skill_reviews').select('id', { count: 'exact', head: true }).lte('due_date', today),
        a
          .from('skill_reviews')
          .select('last_reviewed')
          .gte('last_reviewed', `${addDaysISO(today, -1)}T00:00:00Z`)
          .limit(2000),
      ]);
      if (due.error) throw due.error;
      out.apprendre.revisions = {
        due: due.count ?? 0,
        reviewedToday: (recent.data ?? []).filter(
          (r: { last_reviewed: string | null }) => r.last_reviewed && parisDate(r.last_reviewed) === today
        ).length,
      };
    } catch (e) {
      out.errors.push('révisions : ' + (e instanceof Error ? e.message : String(e)));
    }
  } catch (e) {
    out.errors.push('apprentissage : ' + (e instanceof Error ? e.message : String(e)));
  }

  return NextResponse.json(out);
}
