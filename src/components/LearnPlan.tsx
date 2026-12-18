'use client';

import { useCallback, useEffect, useMemo, useState } from 'react';
import { getSupabase } from '@/lib/supabase';
import { useAuth } from '@/components/AuthGate';

interface Course {
  id: string;
  name: string;
  icon: string | null;
  done: number;
  total: number;
}
interface Row {
  domain_id: string;
  role: 'fond' | 'decouverte';
  daily_goal: number;
}

/** Réglages : choisir les cours de SkillForge, les classer par priorité et fixer un objectif de pas par jour */
export function LearnPlan() {
  const { user } = useAuth();
  const [courses, setCourses] = useState<Course[] | null>(null);
  const [rows, setRows] = useState<Row[]>([]);
  const [saved, setSaved] = useState(true);
  const [msg, setMsg] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [addId, setAddId] = useState('');
  const [addRole, setAddRole] = useState<Row['role']>('fond');
  const [detail, setDetail] = useState(false);
  useEffect(() => {
    try {
      setDetail(localStorage.getItem('bullet_learn_detail') === '1');
    } catch {
      /* stockage indisponible */
    }
  }, []);

  const load = useCallback(async () => {
    const sb = getSupabase();
    const { data: sess } = await sb.auth.getSession();
    try {
      const res = await fetch('/api/ext/learn-courses', {
        headers: { Authorization: `Bearer ${sess.session?.access_token ?? ''}` },
      });
      const j = (await res.json()) as { courses?: Course[]; error?: string };
      if (!res.ok) throw new Error(j.error ?? 'Cours indisponibles');
      setCourses(j.courses ?? []);
    } catch (e) {
      setMsg(e instanceof Error ? e.message : String(e));
      setCourses([]);
    }
    const { data, error } = await sb
      .from('bullet_learn_plan')
      .select('domain_id,role,daily_goal,position')
      .order('position');
    if (error) setMsg("Plan indisponible (as-tu lancé le SQL migration-9 ?) : " + error.message);
    else setRows((data ?? []).map((r) => ({ domain_id: r.domain_id, role: r.role, daily_goal: r.daily_goal })));
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  const byId = useMemo(() => new Map((courses ?? []).map((c) => [c.id, c])), [courses]);
  const available = (courses ?? []).filter((c) => !rows.some((r) => r.domain_id === c.id));

  const edit = (next: Row[]) => {
    setRows(next);
    setSaved(false);
  };
  const move = (i: number, d: -1 | 1) => {
    const j = i + d;
    if (j < 0 || j >= rows.length) return;
    const next = [...rows];
    [next[i], next[j]] = [next[j], next[i]];
    edit(next);
  };

  const save = async () => {
    if (!user) return;
    setBusy(true);
    setMsg(null);
    try {
      const sb = getSupabase();
      const keep = rows.map((r) => r.domain_id);
      const del = sb.from('bullet_learn_plan').delete().eq('user_id', user.id);
      const { error: e1 } = keep.length ? await del.not('domain_id', 'in', `(${keep.map((k) => `"${k}"`).join(',')})`) : await del;
      if (e1) throw e1;
      if (rows.length) {
        const payload = rows.map((r, i) => ({
          user_id: user.id,
          domain_id: r.domain_id,
          domain_name: byId.get(r.domain_id)?.name ?? null,
          role: r.role,
          daily_goal: r.daily_goal,
          position: i,
        }));
        const { error: e2 } = await sb.from('bullet_learn_plan').upsert(payload, { onConflict: 'user_id,domain_id' });
        if (e2) throw e2;
      }
      setSaved(true);
      setMsg('Plan enregistré ✓ (visible dans l’agenda au prochain rafraîchissement)');
    } catch (e) {
      setMsg(e instanceof Error ? e.message : String(e));
    } finally {
      setBusy(false);
    }
  };

  const perDay = rows.filter((r) => r.role === 'fond').reduce((a, r) => a + r.daily_goal, 0);

  return (
    <section className="card-block">
      <h2>📚 Plan d’apprentissage</h2>
      <p className="muted">
        Classe tes cours SkillForge par priorité. <b>Cours de fond</b> : tous les jours, avec un objectif de pas.{' '}
        <b>Découverte</b> : un cours tiré chaque jour dans cette liste, le plus haut placé a le plus de chances.
        {rows.length === 0 && ' Sans plan, Bullet prend Tatouage (3 pas), Dessin néo traditionnel (1), Dessin (1) et une découverte au hasard.'}
      </p>

      {courses === null && <p className="muted">Chargement des cours…</p>}

      {rows.length > 0 && (
        <ul className="plan-list">
          {rows.map((r, i) => {
            const c = byId.get(r.domain_id);
            return (
              <li key={r.domain_id} className="plan-row">
                <button type="button" onClick={() => move(i, -1)} disabled={i === 0} aria-label="Monter">
                  ↑
                </button>
                <button type="button" onClick={() => move(i, 1)} disabled={i === rows.length - 1} aria-label="Descendre">
                  ↓
                </button>
                <span className="plan-name">
                  {c?.icon || '📚'} {c?.name ?? r.domain_id}
                  {c && (
                    <small>
                      {c.done}/{c.total} pas
                    </small>
                  )}
                </span>
                <select
                  value={r.role}
                  aria-label="Rôle"
                  onChange={(e) => edit(rows.map((x, k) => (k === i ? { ...x, role: e.target.value as Row['role'] } : x)))}
                >
                  <option value="fond">De fond</option>
                  <option value="decouverte">Découverte</option>
                </select>
                {r.role === 'fond' && (
                  <select
                    value={r.daily_goal}
                    aria-label="Pas par jour"
                    onChange={(e) => edit(rows.map((x, k) => (k === i ? { ...x, daily_goal: Number(e.target.value) } : x)))}
                  >
                    {[1, 2, 3, 4, 5, 6].map((n) => (
                      <option key={n} value={n}>
                        {n} pas/j
                      </option>
                    ))}
                  </select>
                )}
                <button type="button" aria-label="Retirer" onClick={() => edit(rows.filter((_, k) => k !== i))}>
                  ✕
                </button>
              </li>
            );
          })}
        </ul>
      )}

      {rows.length > 0 && (
        <p className="muted small">
          Total de fond : {perDay} pas par jour, soit environ {perDay * 10} à {perDay * 15} min (à 10–15 min le pas).
        </p>
      )}

      <div className="plan-add">
        <select value={addId} onChange={(e) => setAddId(e.target.value)} aria-label="Ajouter un cours">
          <option value="">+ Ajouter un cours…</option>
          {available.map((c) => (
            <option key={c.id} value={c.id}>
              {c.name} ({c.done}/{c.total})
            </option>
          ))}
        </select>
        <select value={addRole} onChange={(e) => setAddRole(e.target.value as Row['role'])} aria-label="Rôle du nouveau cours">
          <option value="fond">De fond</option>
          <option value="decouverte">Découverte</option>
        </select>
        <button
          type="button"
          disabled={!addId}
          onClick={() => {
            edit([...rows, { domain_id: addId, role: addRole, daily_goal: addRole === 'fond' ? 2 : 1 }]);
            setAddId('');
          }}
        >
          Ajouter
        </button>
      </div>

      <label className="check-line">
        <input
          type="checkbox"
          checked={detail}
          onChange={(e) => {
            setDetail(e.target.checked);
            try {
              localStorage.setItem('bullet_learn_detail', e.target.checked ? '1' : '0');
            } catch {
              /* idem */
            }
            window.dispatchEvent(new Event('bullet-learn-detail'));
          }}
        />{' '}
        Afficher les détails sous chaque cours dans l’agenda (palier, pas suivant, rythme)
      </label>

      <div className="row-actions">
        <button className="primary" onClick={() => void save()} disabled={busy || saved}>
          {saved ? 'Enregistré' : 'Enregistrer le plan'}
        </button>
      </div>
      {msg && <p className="muted">{msg}</p>}
    </section>
  );
}
