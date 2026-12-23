'use client';

import { useCallback, useEffect, useState } from 'react';
import { getSupabase } from '@/lib/supabase';

interface SousTache {
  id?: string;
  titre: string;
  detail?: string | null;
  priorite?: string;
}
interface Groupe {
  id: string;
  titre: string;
  type?: string;
  parcelle?: string | null;
  priorite: string;
  sous_taches?: SousTache[];
}
interface PotagerData {
  date?: string;
  meteo?: { gel_prevu?: unknown } | null;
  nb_groupes?: number;
  nb_sous_taches?: number;
  groupes?: Groupe[];
  reportees?: { titre: string; detail?: string | null }[];
  url?: string;
}

const RANK: Record<string, number> = { haute: 0, normale: 1, basse: 2 };

/** « gel prévu demain matin » : on s'adapte à ce que renvoie l'API (texte, nombre, objet ou simple oui) */
function gelLabel(v: unknown): string | null {
  if (v === null || v === undefined || v === false || v === '') return null;
  if (typeof v === 'string') return `gel prévu ${v}`.trim();
  if (typeof v === 'number') return `gel prévu (${Math.round(v)}°)`;
  if (typeof v === 'object') {
    const o = v as Record<string, unknown>;
    const when = [o.quand, o.moment, o.libelle, o.label, o.heure, o.date].find((x) => typeof x === 'string' && x);
    return when ? `gel prévu ${when as string}` : 'gel prévu';
  }
  return 'gel prévu';
}

/** Encart « Potager » en haut de l'agenda du jour : lecture seule, replié par défaut */
export function PotagerCard() {
  const [data, setData] = useState<PotagerData | null>(null);
  const [state, setState] = useState<'loading' | 'ok' | 'off' | 'hidden'>('loading');
  const [open, setOpen] = useState(false);

  const load = useCallback(async () => {
    try {
      const { data: sess } = await getSupabase().auth.getSession();
      const res = await fetch('/api/potager', {
        headers: { Authorization: `Bearer ${sess.session?.access_token ?? ''}` },
      });
      if (res.status === 503) return setState('hidden'); // pas configuré : on n'affiche rien
      if (!res.ok) return setState('off');
      setData((await res.json()) as PotagerData);
      setState('ok');
    } catch {
      setState('off'); // hors connexion : discret, sans casser l'agenda
    }
  }, []);

  useEffect(() => {
    void load();
    const onVisible = () => {
      if (document.visibilityState === 'visible') void load();
    };
    document.addEventListener('visibilitychange', onVisible);
    return () => document.removeEventListener('visibilitychange', onVisible);
  }, [load]);

  if (state === 'hidden' || state === 'loading') return null;
  if (state === 'off' && !data) return <p className="potager-off">🌱 Potager indisponible</p>;
  if (!data) return null;

  const groupes = [...(data.groupes ?? [])].sort((a, b) => (RANK[a.priorite] ?? 3) - (RANK[b.priorite] ?? 3));
  const n = data.nb_sous_taches ?? groupes.reduce((s, g) => s + (g.sous_taches?.length ?? 0), 0);
  const gel = gelLabel(data.meteo?.gel_prevu);

  if (groupes.length === 0 && n === 0) {
    return (
      <section className="potager potager-empty">
        <span>🌱 Potager · rien à faire aujourd’hui</span>
        {gel && <span className="potager-gel"> · {gel}</span>}
      </section>
    );
  }

  const summary = `🌱 Potager · ${n} tâche${n > 1 ? 's' : ''}${gel ? ` · ${gel}` : ''}`;
  const reportees = data.reportees ?? [];

  return (
    <section className={'potager' + (open ? ' is-open' : '')}>
      <button type="button" className="potager-head" aria-expanded={open} onClick={() => setOpen((o) => !o)}>
        <span className="potager-sum">{summary}</span>
        <span className="potager-caret" aria-hidden>
          {open ? '▴' : '▾'}
        </span>
      </button>

      {open && (
        <div className="potager-body">
          {groupes.map((g) => (
            <div key={g.id} className={`potager-group prio-${g.priorite}`}>
              <div className="potager-gtitle">
                <b>{g.titre}</b>
                {g.parcelle && <span className="potager-parcelle">{g.parcelle}</span>}
                {g.priorite === 'haute' && <span className="potager-flag">à faire en priorité</span>}
              </div>
              {(g.sous_taches ?? []).length > 0 && (
                <ul>
                  {(g.sous_taches ?? []).map((t, i) => (
                    <li key={t.id ?? i}>
                      <span>{t.titre}</span>
                      {t.detail && <span className="potager-detail">{t.detail}</span>}
                    </li>
                  ))}
                </ul>
              )}
            </div>
          ))}
          {reportees.length > 0 && (
            <p className="potager-reportees">Reportées (météo) : {reportees.map((r) => r.titre).join(' · ')}</p>
          )}
          {data.url && (
            <a className="potager-link" href={data.url} target="_blank" rel="noopener noreferrer">
              Ouvrir l’appli potager ↗
            </a>
          )}
        </div>
      )}
    </section>
  );
}
