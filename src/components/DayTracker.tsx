'use client';

import { useEffect, useState } from 'react';
import { useTrack } from '@/lib/track';
import { MOODS } from '@/lib/moods';
import { addDays, lastOfMonth, parseISO, todayISO } from '@/lib/dates';
import { MoodPicker } from './MoodPicker';
import { useExternal } from '@/lib/external';

const KEY = 'bullet.daytracker.open';

/** Humeur, habitudes et bonne chose du jour : à remplir directement depuis l'agenda (replié par défaut) */
export function DayTracker({ day }: { day: string }) {
  const t = useTrack();
  const [open, setOpen] = useState(false);

  useEffect(() => {
    try {
      setOpen(localStorage.getItem(KEY) === '1');
    } catch {
      /* stockage indisponible : on reste replié */
    }
  }, []);
  const toggleOpen = () =>
    setOpen((o) => {
      try {
        localStorage.setItem(KEY, o ? '0' : '1');
      } catch {
        /* idem */
      }
      return !o;
    });

  if (t.loading) return null;

  const note = t.days.get(day);
  const mood = MOODS.find((m) => m.value === note?.mood);
  const doneN = t.habits.filter((h) => t.value(h.id, day) !== undefined).length;
  const summary = [
    mood ? `${mood.emoji} ${mood.label}` : '😶 humeur ?',
    t.habits.length > 0 ? `${doneN}/${t.habits.length} habitudes` : null,
    note?.gratitude ? '✨' : null,
  ]
    .filter(Boolean)
    .join(' · ');

  return (
    <section className="card day-tracker">
      <button className="dt-head" onClick={toggleOpen} aria-expanded={open}>
        <strong>🌸 Mon bullet du jour</strong>
        <span className="dt-summary">{summary}</span>
        <span className="dt-chevron">{open ? '▾' : '▸'}</span>
      </button>
      {open && (
        <div className="dt-body">
          {t.error && <p className="error">⚠️ {t.error}</p>}
          <MoodPicker value={note?.mood ?? null} onChange={(m) => void t.setMood(day, m)} />
          {t.habits.length > 0 && (
            <div className="habit-chips">
              {t.habits.map((h) => {
                const v = t.value(h.id, day);
                return h.kind === 'check' ? (
                  <button
                    key={h.id}
                    className={'habit-chip' + (v !== undefined ? ' on' : '')}
                    style={v !== undefined ? { background: h.color } : { borderColor: h.color }}
                    aria-pressed={v !== undefined}
                    onClick={() => void t.toggle(h.id, day)}
                  >
                    {h.emoji ?? '•'} {h.name}
                    {v !== undefined && ' ✓'}
                  </button>
                ) : (
                  <label key={h.id} className="habit-chip num" style={{ borderColor: h.color }}>
                    {h.emoji ?? '•'} {h.name}
                    <input
                      key={day + (v ?? '')}
                      type="number"
                      inputMode="decimal"
                      step="any"
                      min={0}
                      defaultValue={v ?? ''}
                      onBlur={(e) => {
                        const raw = e.target.value.trim();
                        const n = raw === '' ? null : Number(raw);
                        if (n !== null && Number.isNaN(n)) return;
                        if (n !== (v ?? null)) void t.setValue(h.id, day, n);
                      }}
                    />
                    {h.unit}
                  </label>
                );
              })}
            </div>
          )}
          <input
            key={day + (note?.gratitude ?? '')}
            className="gratitude"
            defaultValue={note?.gratitude ?? ''}
            placeholder="✨ Une petite chose qui t'a fait plaisir…"
            onBlur={(e) => {
              if ((e.target.value.trim() || null) !== (note?.gratitude ?? null)) void t.setGratitude(day, e.target.value);
            }}
          />
        </div>
      )}
    </section>
  );
}

/** Vue semaine : les habitudes de la semaine d'un coup d'œil (cases cochables) */
export function WeekHabits({ weekStart }: { weekStart: string }) {
  const t = useTrack();
  const { learnDays } = useExternal();
  if (t.loading || t.habits.length === 0) return null;
  const days = Array.from({ length: 7 }, (_, i) => addDays(weekStart, i));
  const today = todayISO();
  return (
    <section className="card">
      <h3>🌸 Habitudes de la semaine</h3>
      <table className="wh">
        <thead>
          <tr>
            <th />
            {days.map((d) => (
              <th key={d} className={d === today ? 'today' : ''}>
                {parseISO(d).toLocaleDateString('fr-FR', { weekday: 'narrow' }).toUpperCase()}
              </th>
            ))}
            <th />
          </tr>
        </thead>
        <tbody>
          <tr>
            <th className="wh-name">😊 Humeur</th>
            {days.map((d) => {
              const m = MOODS.find((x) => x.value === t.days.get(d)?.mood);
              return (
                <td key={d}>
                  <span className="wh-mood" title={m?.label}>
                    {m ? m.emoji : '·'}
                  </span>
                </td>
              );
            })}
            <td />
          </tr>
          {Object.keys(learnDays).length > 0 && (
            <tr>
              <th className="wh-name">📚 Apprendre</th>
              {days.map((d) => {
                const n = learnDays[d]?.n ?? 0;
                return (
                  <td key={d}>
                    <span className="wh-val" style={n ? { background: '#e8a0b8' } : undefined}>
                      {n || ''}
                    </span>
                  </td>
                );
              })}
              <td className="wh-goal">{days.reduce((a, d) => a + (learnDays[d]?.n ?? 0), 0)}</td>
            </tr>
          )}
          {t.habits.map((h) => {
            const n = days.filter((d) => t.value(h.id, d) !== undefined).length;
            return (
              <tr key={h.id}>
                <th className="wh-name">
                  {h.emoji ?? '•'} {h.name}
                </th>
                {days.map((d) => {
                  const v = t.value(h.id, d);
                  return (
                    <td key={d}>
                      {h.kind === 'check' ? (
                        <button
                          className={'wh-cell' + (v !== undefined ? ' on' : '')}
                          style={v !== undefined ? { background: h.color } : undefined}
                          aria-pressed={v !== undefined}
                          aria-label={`${h.name}, ${d}`}
                          onClick={() => void t.toggle(h.id, d)}
                        />
                      ) : (
                        <span className="wh-val" style={v !== undefined ? { background: h.color } : undefined}>
                          {v !== undefined ? v : ''}
                        </span>
                      )}
                    </td>
                  );
                })}
                <td className={'wh-goal' + (h.goal_per_week && n >= h.goal_per_week ? ' ok' : '')}>
                  {h.goal_per_week ? `${n}/${h.goal_per_week}` : n}
                </td>
              </tr>
            );
          })}
        </tbody>
      </table>
    </section>
  );
}

/** Vue mois : bilan des habitudes du mois */
export function MonthHabits({ monthStart }: { monthStart: string }) {
  const t = useTrack();
  if (t.loading || t.habits.length === 0) return null;
  const days: string[] = [];
  for (let d = monthStart; d <= lastOfMonth(monthStart); d = addDays(d, 1)) days.push(d);
  const today = todayISO();
  const elapsed = days.filter((d) => d <= today).length || days.length;
  const moods = days.filter((d) => t.days.get(d)?.mood).length;
  return (
    <section className="card">
      <h3>🌸 Habitudes du mois</h3>
      <ul className="mh">
        <li>
          <span>😊 Humeur notée</span>
          <span className="mh-bar">
            <i style={{ width: `${Math.min(100, (moods / elapsed) * 100)}%`, background: '#cdb9ea' }} />
          </span>
          <b>{moods} j</b>
        </li>
        {t.habits.map((h) => {
          const vals = days.map((d) => t.value(h.id, d)).filter((v): v is number => v !== undefined);
          return (
            <li key={h.id}>
              <span>
                {h.emoji ?? '•'} {h.name}
              </span>
              <span className="mh-bar">
                <i style={{ width: `${Math.min(100, (vals.length / elapsed) * 100)}%`, background: h.color }} />
              </span>
              <b>
                {h.kind === 'number' && vals.length
                  ? `moy. ${(vals.reduce((a, b) => a + b, 0) / vals.length).toFixed(1).replace('.0', '')}`
                  : `${vals.length} j`}
              </b>
            </li>
          );
        })}
      </ul>
    </section>
  );
}
