import { NextResponse } from 'next/server';
import { clientA, requireUser } from '@/lib/server-ext';
import { loadDomains } from '@/lib/learn-server';
import { countSteps } from '@/lib/ext-logic';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

// Liste des cours de SkillForge (lecture seule), pour choisir et classer ton plan dans les Réglages
export async function GET(req: Request) {
  if (!(await requireUser(req))) return NextResponse.json({ error: 'Non connectée' }, { status: 401 });
  const a = clientA();
  if (!a) return NextResponse.json({ error: 'Projet A non configuré' }, { status: 503 });
  try {
    const domains = await loadDomains(a);
    const courses = domains
      .map((d) => ({ id: d.id, name: d.name, icon: d.icon, ...countSteps(d.tree) }))
      .sort((x, y) => x.name.localeCompare(y.name, 'fr'));
    return NextResponse.json({ courses });
  } catch (e) {
    return NextResponse.json({ error: e instanceof Error ? e.message : String(e) }, { status: 500 });
  }
}
