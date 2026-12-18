'use client';

import { useMemo, useState } from 'react';
import { useExternal } from '@/lib/external';
import { paceLabel } from '@/lib/ext-logic';
import { learnLevel } from '@/lib/ext-logic';
import { dayLong, todayISO } from '@/lib/dates';

const pad = (n: number) => String(n).padStart(2, '0');
const daysIn = (y: number, m: number) => new Date(y, m, 0).getDate();
const SHADE = [0, 30, 50, 75, 100];

/** Année : un carré par jour, de plus en plus foncé selon le nombre de pas d'apprentissage cochés */
export function LearnTracker({ year }: { year: number }) {
  const { learnDays, learnStreak, learnFocus, loaded } = useExternal();
  const today = todayISO();
  const [sel, setSel] = useState<string | null>(null);

  const stats = useMemo(() => {
    let total = 0;
    let days = 0;
    let focus = 0;
    let best = 0;
    let run = 0;
    for (let m = 1; m <= 12; m++) {
      for (let d = 1; d <= daysIn(year, m); d++) {
        const e = learnDays[`${year}-${pad(m)}-${pad(d)}`];
        if (e?.n) {
          total += e.n;
          focus += e.focus;
          days++;
          run++;
          best = Math.max(best, run);
        } else run = 0;
      }
    }
    return { total, days, focus, best };
  }, [learnDays, year]);

  if (!loaded) return <p className="muted">Chargement…</p>;

  return (
    <>
      <section className="card-block reading-stats">
        <div className="stat">
          <b>{stats.total}</b>
          <span>pas faits</span>
        </div>
        <div className="stat">
          <b>{stats.days}</b>
          <span>jours d'apprentissage</span>
        </div>
        <div className="stat">
          <b>{learnStreak}</b>
          <span>jours de suite (en cours)</span>
        </div>
        <div className="stat">
          <b>{stats.best}</b>
          <span>meilleure série</span>
        </div>
      </section>

      {learnFocus && (
        <p className="muted">
          {learnFocus.icon || '📚'} {learnFocus.domain} : {learnFocus.done}/{learnFocus.total} pas
          {paceLabel(learnFocus) ? ` · ${paceLabel(learnFocus)}` : ''}
        </p>
      )}

      <div className="pixels" role="grid" aria-label={`Apprentissage ${year}`}>
        <div className="pixel-col pixel-days">
          <span className="pixel-head" />
          {Array.from({ length: 31 }, (_, i) => (
            <span key={i} className="pixel-num">
              {i + 1}
            </span>
          ))}
        </div>
        {Array.from({ length: 12 }, (_, m) => (
          <div key={m} className="pixel-col">
            <span className="pixel-head">
              {new Date(year, m, 1).toLocaleDateString('fr-FR', { month: 'narrow' }).toUpperCase()}
            </span>
            {Array.from({ length: 31 }, (_, d) => {
              if (d + 1 > daysIn(year, m + 1)) return <span key={d} className="pixel none" />;
              const iso = `${year}-${pad(m + 1)}-${pad(d + 1)}`;
              const n = learnDays[iso]?.n ?? 0;
              const lvl = learnLevel(n);
              return (
                <button
                  key={d}
                  className={'pixel' + (n ? ' on' : '') + (iso === today ? ' today' : '') + (iso === sel ? ' sel' : '')}
                  style={n ? { background: `color-mix(in srgb, #e8a0b8 ${SHADE[lvl]}%, var(--card))` } : undefined}
                  aria-label={`${dayLong(iso)} : ${n} pas`}
                  onClick={() => setSel(iso === sel ? null : iso)}
                />
              );
            })}
          </div>
        ))}
      </div>

      {sel && (
        <p className="muted">
          <span className="cap">{dayLong(sel)}</span> : {learnDays[sel]?.n ?? 0} pas
          {learnDays[sel]?.focus ? ` (dont ${learnDays[sel].focus} en tatouage)` : ''}
        </p>
      )}
      <p className="muted small">
        Chaque carré est un jour : plus il est foncé, plus tu as coché de pas dans SkillForge. Seuls les pas cochés
        après l'activation du suivi par date sont comptés.
      </p>
    </>
  );
}
