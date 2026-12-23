import { NextResponse } from 'next/server';
import { requireUser } from '@/lib/server-ext';
import { parisDate } from '@/lib/ext-logic';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

// Potager : LECTURE SEULE. Le token reste côté serveur (variables POTAGER_URL et POTAGER_TOKEN) ;
// le navigateur ne voit que le résultat. Rien n'est écrit nulle part, le résultat est juste gardé ~10 min en mémoire.
const CACHE_MS = 10 * 60 * 1000;
const STALE_MS = 30 * 60 * 1000; // en cas de panne du potager, on ressert la dernière version jusqu'à 30 min
let cache: { at: number; day: string; data: Record<string, unknown> } | null = null;

export async function GET(req: Request) {
  if (!(await requireUser(req))) return NextResponse.json({ error: 'Non connectée' }, { status: 401 });

  const base = (process.env.POTAGER_URL ?? '').trim().replace(/\/+$/, '');
  const token = process.env.POTAGER_TOKEN ?? '';
  if (!base || !token) return NextResponse.json({ error: 'Potager non configuré' }, { status: 503 });

  const now = Date.now();
  const day = parisDate(new Date());
  if (cache && cache.day === day && now - cache.at < CACHE_MS) {
    return NextResponse.json({ ...cache.data, url: base });
  }

  try {
    const res = await fetch(`${base}/api/taches-du-jour?token=${encodeURIComponent(token)}`, {
      cache: 'no-store',
      signal: AbortSignal.timeout(8000),
    });
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    const data = (await res.json()) as Record<string, unknown>;
    cache = { at: now, day, data };
    return NextResponse.json({ ...data, url: base });
  } catch (e) {
    // jamais l'adresse complète (elle contient le token) dans la réponse ni dans les logs
    console.error('potager indisponible :', e instanceof Error ? e.name : 'erreur');
    if (cache && cache.day === day && now - cache.at < STALE_MS) {
      return NextResponse.json({ ...cache.data, url: base, stale: true });
    }
    return NextResponse.json({ error: 'Potager indisponible' }, { status: 502 });
  }
}
