'use client';

import { createContext, useCallback, useContext, useEffect, useMemo, useState, type ReactNode } from 'react';
import { getSupabase } from './supabase';
import { addDaysISO, daysBetween, paceLabel, type CatchupItem, type LearnLine, type ResaleData } from './ext-logic';
import { todayISO } from './dates';

export interface ExtEntry {
  key: string;
  kind: 'gite' | 'menage' | 'plantes' | 'maison' | 'learn' | 'chien' | 'revente';
  icon: string;
  title: string;
  detail?: string[];
  /** ménage validé dans l'appli gîtes */
  done?: boolean;
  /** libellé de retard, ex. « en retard de 2 j » */
  late?: string;
  url?: string;
  /** petit bouton d'action (ex. jour léger) au lieu d'un lien */
  onClick?: () => void;
}

interface GiteRes {
  id: string;
  gite: string;
  locataire: string;
  arrivee: string;
  depart: string;
  personnes: number | null;
  notes: string | null;
  menageDone: boolean;
  materiel?: string[];
  enCours?: boolean;
  suivante?: { arrivee: string; personnes: number | null; locataire: string } | null;
}
export interface LearnData {
  lines: LearnLine[];
  focus: LearnLine | null;
  rattrapage: { goal: number; doneToday: number; remaining: number; next: CatchupItem[] } | null;
  days: Record<string, { n: number; focus: number }>;
  streak: number;
  tracking: boolean;
  revisions: { due: number; reviewedToday: number } | null;
}
interface Plantes {
  count: number;
  groups: { code: string; label: string; emoji: string; plants: string[] }[];
}
interface DogReminder {
  id: string;
  type: string;
  date_prochain_rappel: string;
}

interface Ext {
  loaded: boolean;
  errors: string[];
  /** pas d'apprentissage cochés par jour (SkillForge) */
  learnDays: Record<string, { n: number; focus: number }>;
  learnStreak: number;
  /** cours de fond (rythme, avancement) */
  learnFocus?: LearnLine | null;
  entriesOn: (iso: string) => ExtEntry[];
}

const Ctx = createContext<Ext>({ loaded: false, errors: [], learnDays: {}, learnStreak: 0, entriesOn: () => [] });

const URLS = {
  gite: process.env.NEXT_PUBLIC_URL_GITES,
  plantes: process.env.NEXT_PUBLIC_URL_PLANTES,
  maison: process.env.NEXT_PUBLIC_URL_MENAGE,
  learn: process.env.NEXT_PUBLIC_URL_APPRENTISSAGE,
  chien: process.env.NEXT_PUBLIC_URL_VANYA,
  revente: process.env.NEXT_PUBLIC_RESALE_APP_URL,
};

/** Fiche d'un article dans l'appli revente (tolère un « / » en trop à la fin de l'adresse) */
const resaleUrl = (id?: string) => {
  const base = URLS.revente?.trim().replace(/\/+$/, '');
  if (!base) return undefined;
  return id ? `${base}/objet/${id}` : base;
};

/** Combien de lignes de revente dans l'agenda avant « + N autres » */
const RESALE_MAX_LINES = 5;
const RESALE_CACHE_KEY = 'bullet_ext_revente';

/** Adresse de SkillForge avec des paramètres (ouvre directement le bon cours / écran) */
function withParams(base: string | undefined, params: Record<string, string>): string | undefined {
  if (!base) return undefined;
  try {
    const u = new URL(base);
    for (const [k, v] of Object.entries(params)) if (v) u.searchParams.set(k, v);
    return u.toString();
  } catch {
    return base;
  }
}

/** Garde en mémoire ce que les autres applis affichent (lecture seule), et le recharge au retour sur l'appli */
export function ExternalProvider({ children }: { children: ReactNode }) {
  const [gites, setGites] = useState<GiteRes[]>([]);
  const [plantes, setPlantes] = useState<Plantes | null>(null);
  const [learn, setLearn] = useState<LearnData | null>(null);
  const [revente, setRevente] = useState<ResaleData | null>(null);
  const [maison, setMaison] = useState<{ total: number; restantes: number } | null>(null);
  const [dogs, setDogs] = useState<DogReminder[]>([]);
  const [errors, setErrors] = useState<string[]>([]);
  const [loaded, setLoaded] = useState(false);
  // « jour léger » : 1 pas par cours au lieu de l'objectif complet, mémorisé pour la journée sur cet appareil
  const [lightDay, setLightDay] = useState<string | null>(null);
  useEffect(() => {
    // revente : on affiche tout de suite la dernière version connue, puis elle se met à jour
    try {
      const c = localStorage.getItem(RESALE_CACHE_KEY);
      if (c) setRevente(JSON.parse(c) as ResaleData);
    } catch {
      /* cache illisible : on ignore */
    }
    try {
      setLightDay(localStorage.getItem('bullet_learn_light'));
    } catch {
      /* stockage indisponible */
    }
  }, []);
  // détails sous chaque ligne d'apprentissage (palier, pas suivant, rythme) : masqués par défaut pour garder l'agenda compact
  const [showDetail, setShowDetail] = useState(false);
  useEffect(() => {
    const read = () => {
      try {
        setShowDetail(localStorage.getItem('bullet_learn_detail') === '1');
      } catch {
        /* idem */
      }
    };
    read();
    window.addEventListener('bullet-learn-detail', read);
    return () => window.removeEventListener('bullet-learn-detail', read);
  }, []);
  const toggleLight = useCallback(() => {
    const t = todayISO();
    setLightDay((cur) => {
      const next = cur === t ? null : t;
      try {
        if (next) localStorage.setItem('bullet_learn_light', next);
        else localStorage.removeItem('bullet_learn_light');
      } catch {
        /* idem */
      }
      return next;
    });
  }, []);

  const reload = useCallback(async () => {
    const errs: string[] = [];
    const sb = getSupabase();
    try {
      const { data } = await sb.auth.getSession();
      const res = await fetch('/api/ext/agenda', {
        headers: { Authorization: `Bearer ${data.session?.access_token ?? ''}` },
      });
      const j = (await res.json()) as { gites?: GiteRes[]; plantes?: Plantes | null; maison?: { total: number; restantes: number } | null; apprendre?: LearnData | null; revente?: ResaleData | null; errors?: string[]; error?: string };
      if (!res.ok) {
        // 503 = pas encore configuré : on reste discret
        if (res.status !== 503) errs.push(j.error ?? 'liaison projet A');
      } else {
        setGites(j.gites ?? []);
        setPlantes(j.plantes ?? null);
        setMaison(j.maison ?? null);
        setLearn(j.apprendre ?? null);
        if (j.revente) {
          setRevente(j.revente);
          try {
            localStorage.setItem(RESALE_CACHE_KEY, JSON.stringify(j.revente));
          } catch {
            /* idem */
          }
        }
        errs.push(...(j.errors ?? []));
      }
    } catch {
      /* hors connexion : on garde ce qu'on avait */
    }
    try {
      // rappels de santé de Vanya : même projet que Bullet, lecture directe
      const { data, error } = await sb
        .from('dog_health_reminders')
        .select('id,type,date_prochain_rappel')
        .eq('actif', true)
        .not('date_prochain_rappel', 'is', null);
      if (error) errs.push('chien : ' + error.message);
      else setDogs((data ?? []) as DogReminder[]);
    } catch {
      /* idem */
    }
    setErrors(errs);
    setLoaded(true);
  }, []);

  useEffect(() => {
    void reload();
    const onVisible = () => {
      if (document.visibilityState === 'visible') void reload();
    };
    document.addEventListener('visibilitychange', onVisible);
    return () => document.removeEventListener('visibilitychange', onVisible);
  }, [reload]);

  const entriesOn = useCallback(
    (iso: string): ExtEntry[] => {
      const today = todayISO();
      const out: ExtEntry[] = [];

      for (const r of gites) {
        const who = [r.locataire, r.personnes ? `${r.personnes} pers.` : null].filter(Boolean).join(' · ');
        const detail = [who, r.notes ?? ''].filter(Boolean);
        if (r.arrivee === iso)
          out.push({ key: `arr-${r.id}`, kind: 'gite', icon: '🏡', title: `Arrivée · ${r.gite}`, detail, url: URLS.gite });
        if (r.depart === iso)
          out.push({ key: `dep-${r.id}`, kind: 'gite', icon: '🏡', title: `Départ · ${r.gite}`, detail: [who], url: URLS.gite });

        // ménage : le jour du départ ; s'il n'est pas validé, il reste affiché jusqu'à 3 jours après
        const emporter = !r.menageDone && !r.enCours && r.materiel?.length ? `🧳 À emporter : ${r.materiel.join(', ')}` : null;
        const prochaine = r.suivante
          ? `👥 Prochaine arrivée : ${r.suivante.personnes ? `${r.suivante.personnes} pers.` : 'nb de personnes non renseigné'} (le ${r.suivante.arrivee.slice(8, 10)}/${r.suivante.arrivee.slice(5, 7)})`
          : 'Pas de réservation ensuite';
        const late = daysBetween(r.depart, today);
        const showLate = iso === today && !r.menageDone && late > 0 && late <= 3;
        if (r.depart === iso || showLate) {
          out.push({
            key: `men-${r.id}`,
            kind: 'menage',
            icon: '🧹',
            title: `Ménage · ${r.gite}`,
            detail: r.menageDone ? undefined : [emporter, prochaine, 'À valider dans l\'appli gîtes'].filter((x): x is string => !!x),
            done: r.menageDone,
            late: showLate && r.depart !== iso ? `départ il y a ${late} j` : undefined,
            url: URLS.gite,
          });
        }
      }

      // la veille d'un ménage : rappel du matériel à préparer
      for (const r of gites) {
        if (r.menageDone || iso < today || addDaysISO(r.depart, -1) !== iso) continue;
        out.push({
          key: `eve-${r.id}`,
          kind: 'menage',
          icon: '🧳',
          title: `Demain : ménage · ${r.gite}`,
          detail: [
            r.suivante
              ? `👥 Prépare pour ${r.suivante.personnes ? `${r.suivante.personnes} pers.` : '? pers.'} (arrivée le ${r.suivante.arrivee.slice(8, 10)}/${r.suivante.arrivee.slice(5, 7)})`
              : 'Pas de réservation ensuite',
            r.enCours
              ? 'Ménage déjà commencé dans l\'appli gîtes'
              : r.materiel?.length
                ? `🧳 À emporter : ${r.materiel.join(', ')}`
                : 'Pas de matériel particulier',
          ],
          url: URLS.gite,
        });
      }

      if (iso === today && plantes && plantes.count > 0) {
        out.push({
          key: 'plantes',
          kind: 'plantes',
          icon: '🌱',
          title: `Plantes · ${plantes.count} soin${plantes.count > 1 ? 's' : ''} à faire`,
          url: URLS.plantes,
        });
      }

      if (iso === today && maison && maison.total > 0) {
        const r = maison.restantes;
        out.push({
          key: 'maison',
          kind: 'maison',
          icon: '🏠',
          title: r > 0 ? `Ménage maison · ${r} tâche${r > 1 ? 's' : ''} à faire` : 'Ménage maison',
          done: r === 0,
          url: URLS.maison,
        });
      }

      if (iso === today && learn) {
        const cut = (t: string, n: number) => (t.length > n ? `${t.slice(0, n).trimEnd()}…` : t);
        const light = lightDay === today;
        for (const it of learn.lines) {
          const goal = light ? 1 : it.goal;
          const complete = it.doneCount >= goal;
          const disc = it.role === 'decouverte';
          const label = disc ? 'Découverte' : 'Apprendre';
          const counter = goal > 1 ? ` · ${Math.min(it.doneCount, goal)}/${goal}` : '';
          const pace = paceLabel(it);
          out.push({
            key: `learn-${it.domainId}`,
            kind: 'learn',
            icon: disc ? '🎲' : it.icon || '📚',
            title:
              `${label} · ${it.domain}${counter}` +
              (!showDetail && !disc && it.weeksLeft ? ` · ~${it.weeksLeft} sem.` : ''),
            detail: showDetail
              ? complete
                ? pace
                  ? [pace]
                  : undefined
                : [`${cut(it.palier || 'prochain pas', 60)} · ${it.groupDone}/${it.groupTotal} · ${cut(it.step, 110)}`, ...(pace ? [pace] : [])]
              : undefined,
            done: complete,
            url: withParams(URLS.learn, { domain: it.domainId, group: it.groupId, step: it.stepId }),
          });
        }
        const rv = learn.revisions;
        if (rv && (rv.due > 0 || rv.reviewedToday > 0))
          out.push({
            key: 'learn-rev',
            kind: 'learn',
            icon: '🔁',
            title: rv.due > 0 ? `Révision du jour · ${rv.due} carte${rv.due > 1 ? 's' : ''}` : 'Révision du jour',
            done: rv.due === 0,
            url: withParams(URLS.learn, { view: 'reviews' }),
          });
        // rattrapage : pas déjà faits qui n'ont pas encore de cartes dans SkillForge
        const rt = learn.rattrapage;
        if (rt && (rt.remaining > 0 || rt.doneToday > 0)) {
          const goal = light ? 1 : rt.goal;
          if (rt.doneToday >= goal || rt.next.length === 0) {
            out.push({
              key: 'learn-catchup-done',
              kind: 'learn',
              icon: '📝',
              title: `Rattrapage des cartes · ${Math.min(rt.doneToday, goal)}/${goal}`,
              detail: showDetail ? (rt.remaining > 0 ? [`Encore ${rt.remaining} pas faits sans carte`] : ['Tous tes pas faits ont leurs cartes 🎉']) : undefined,
              done: true,
              url: rt.next[0]
                ? withParams(URLS.learn, { domain: rt.next[0].domainId, group: rt.next[0].groupId, step: rt.next[0].stepId })
                : withParams(URLS.learn, { view: 'reviews' }),
            });
          } else {
            rt.next.slice(0, Math.max(0, goal - rt.doneToday)).forEach((c, i) =>
              out.push({
                key: `learn-catchup-${c.stepId}`,
                kind: 'learn',
                icon: '📝',
                title: `Rattrapage cartes · ${c.domain} · ${cut(c.step, 45)}`,
                detail: showDetail
                  ? [`Révision rapide puis cartes à enregistrer dans SkillForge · ${rt.remaining} pas faits sans carte`]
                  : undefined,
                url: withParams(URLS.learn, { domain: c.domainId, group: c.groupId, step: c.stepId }),
              })
            );
          }
        }
        if (learn.lines.length > 0)
          out.push({
            key: 'learn-light',
            kind: 'learn',
            icon: '🌙',
            title: light ? 'Jour léger activé (annuler)' : 'Passer en jour léger',
            done: false,
            onClick: toggleLight,
          });
      }

      if (iso === today && revente && (revente.prices.length > 0 || revente.steps.length > 0)) {
        const cut = (t: string, n: number) => (t.length > n ? `${t.slice(0, n).trimEnd()}…` : t);
        // rappels de prix d'abord, puis les prochaines étapes ; au plus RESALE_MAX_LINES lignes, puis « + N autres »
        const lines: ExtEntry[] = [
          ...revente.prices.map((p): ExtEntry => ({
            key: `rv-price-${p.listingId}`,
            kind: 'revente',
            icon: '🏷️',
            title: `${cut(p.item, 40)}${p.platform ? ` (${p.platform})` : ''} : vérifier / baisser le prix`,
            late: p.late > 0 ? `en retard de ${p.late} j` : undefined,
            url: resaleUrl(p.itemId),
          })),
          ...revente.steps.map((st): ExtEntry => ({
            key: `rv-step-${st.itemId}`,
            kind: 'revente',
            icon: '📦',
            title: `${cut(st.item, 40)} : ${cut(st.label, 70)}`,
            url: resaleUrl(st.itemId),
          })),
        ];
        out.push(...lines.slice(0, RESALE_MAX_LINES));
        if (lines.length > RESALE_MAX_LINES)
          out.push({
            key: 'rv-more',
            kind: 'revente',
            icon: '🛍️',
            title: `+ ${lines.length - RESALE_MAX_LINES} autre${lines.length - RESALE_MAX_LINES > 1 ? 's' : ''}`,
            url: resaleUrl(),
          });
      }

      for (const d of dogs) {
        const overdue = d.date_prochain_rappel < today;
        if (d.date_prochain_rappel === iso || (iso === today && overdue)) {
          out.push({
            key: `dog-${d.id}`,
            kind: 'chien',
            icon: '🐶',
            title: d.type,
            late: iso === today && overdue ? `en retard de ${daysBetween(d.date_prochain_rappel, today)} j` : undefined,
            url: URLS.chien,
          });
        }
      }
      return out;
    },
    [gites, plantes, maison, learn, revente, dogs, lightDay, toggleLight, showDetail]
  );

  const value = useMemo(
    () => ({ loaded, errors, learnDays: learn?.days ?? {}, learnStreak: learn?.streak ?? 0, learnFocus: learn?.focus ?? null, entriesOn }),
    [loaded, errors, learn, entriesOn]
  );
  return <Ctx.Provider value={value}>{children}</Ctx.Provider>;
}

export const useExternal = () => useContext(Ctx);
