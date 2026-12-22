import { NextResponse } from 'next/server';
import { createClient } from '@supabase/supabase-js';
import * as webpush from 'web-push';
import { addDays } from '@/lib/dates';
import { birthdaysOn } from '@/lib/birthdays';
import { apptBody, buildDigest, dueApptReminders, parisNow, type Appt } from '@/lib/reminders';
import { clientA } from '@/lib/server-ext';
import { loadGites, type GiteEntry } from '@/lib/gites-server';
import { learnActivity, learnLines, learnStreak, type LearnLine } from '@/lib/ext-logic';
import { loadDomains, loadPlan } from '@/lib/learn-server';
import { loadResale } from '@/lib/resale-server';
import type { Birthday } from '@/lib/types';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

interface Sub {
  id: string;
  user_id: string;
  endpoint: string;
  p256dh: string;
  auth: string;
}

export async function GET(req: Request) {
  const secret = process.env.CRON_SECRET;
  const auth = req.headers.get('authorization');
  // Vercel Cron envoie « Authorization: Bearer <CRON_SECRET> » ; pg_cron aussi (voir migration 3)
  if (!secret || auth !== `Bearer ${secret}`) {
    return NextResponse.json({ error: 'unauthorized' }, { status: 401 });
  }
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const service = process.env.SUPABASE_SERVICE_ROLE_KEY;
  const pub = process.env.NEXT_PUBLIC_VAPID_PUBLIC_KEY;
  const priv = process.env.VAPID_PRIVATE_KEY;
  if (!url || !service || !pub || !priv) {
    return NextResponse.json({ error: 'variables manquantes' }, { status: 500 });
  }
  webpush.setVapidDetails(process.env.VAPID_SUBJECT || 'mailto:contact@example.com', pub, priv);
  const sb = createClient(url, service, { auth: { persistSession: false } });

  const { data: subsData, error: subsErr } = await sb.from('bullet_push_subs').select('*');
  if (subsErr) return NextResponse.json({ error: subsErr.message }, { status: 500 });
  const subs = (subsData ?? []) as Sub[];
  const now = parisNow();
  const tomorrow = addDays(now.date, 1);
  let sent = 0;

  const push = async (s: Sub, payload: object) => {
    try {
      await webpush.sendNotification(
        { endpoint: s.endpoint, keys: { p256dh: s.p256dh, auth: s.auth } },
        JSON.stringify(payload)
      );
      sent++;
    } catch (e) {
      const code = (e as { statusCode?: number }).statusCode;
      if (code === 404 || code === 410) await sb.from('bullet_push_subs').delete().eq('id', s.id);
    }
  };

  // true si c'est la première fois (la clé est réservée)
  const claim = async (key: string) => {
    const { error } = await sb.from('bullet_reminders_sent').insert({ key });
    return !error;
  };

  const byUser = new Map<string, Sub[]>();
  for (const s of subs) byUser.set(s.user_id, [...(byUser.get(s.user_id) ?? []), s]);

  // projet A (gîtes) : chargé une seule fois, et seulement le soir
  let tomorrowGites: GiteEntry[] | null = null;
  const gitesDemain = async () => {
    if (tomorrowGites) return tomorrowGites;
    try {
      const a = clientA();
      tomorrowGites = a ? (await loadGites(a, now.date)).filter((g) => g.depart === tomorrow && !g.menageDone) : [];
    } catch {
      tomorrowGites = [];
    }
    return tomorrowGites;
  };

  // apprentissage (SkillForge, projet A) : chargé seulement quand il faut décider du rappel du soir
  const learnCache = new Map<string, { lines: LearnLine[]; streak: number } | null>();
  const learnToday = async (uid: string) => {
    if (learnCache.has(uid)) return learnCache.get(uid) ?? null;
    let res: { lines: LearnLine[]; streak: number } | null = null;
    try {
      const a = clientA();
      if (a) {
        const domains = await loadDomains(a);
        const plan = await loadPlan(sb, uid);
        res = { lines: learnLines(domains, plan, now.date).lines, streak: learnStreak(learnActivity(domains).days, now.date) };
      }
    } catch {
      res = null;
    }
    learnCache.set(uid, res);
    return res;
  };

  for (const [uid, userSubs] of byUser) {
    // 1) rendez-vous du jour avec une heure
    const { data: appData } = await sb
      .from('bullet_items')
      .select('id,title,sched_date,start_time,location')
      .eq('user_id', uid)
      .eq('sched_type', 'day')
      .eq('sched_date', now.date)
      .eq('done', false)
      .not('start_time', 'is', null);
    for (const a of dueApptReminders((appData ?? []) as Appt[], now)) {
      if (!(await claim(`appt:${a.id}:${a.sched_date}:${a.start_time}`))) continue;
      for (const s of userSubs)
        await push(s, { title: a.title, body: apptBody(a, now), tag: `appt-${a.id}`, url: '/agenda' });
    }

    // 2) résumé du matin (entre 8h et 12h, une seule fois par jour)
    if (now.minutes >= 8 * 60 && now.minutes < 12 * 60 && (await claim(`digest:${uid}:${now.date}`))) {
      const [{ data: dayItems }, { data: bd }] = await Promise.all([
        sb
          .from('bullet_items')
          .select('id,title,start_time,location,is_appointment')
          .eq('user_id', uid)
          .eq('sched_type', 'day')
          .eq('sched_date', now.date)
          .eq('done', false),
        sb.from('bullet_birthdays').select('*').eq('user_id', uid),
      ]);
      const day = (dayItems ?? []) as { title: string; start_time: string | null; location: string | null; is_appointment: boolean }[];
      const list = (bd ?? []) as Birthday[];
      const digest = buildDigest({
        appts: day.filter((d) => d.is_appointment || d.start_time),
        taskCount: day.filter((d) => !d.is_appointment && !d.start_time).length,
        birthdaysToday: birthdaysOn(list, now.date).map((b) => b.name),
        birthdaysTomorrow: birthdaysOn(list, tomorrow).map((b) => b.name),
      });
      if (digest) for (const s of userSubs) await push(s, { ...digest, tag: 'digest', url: '/agenda' });
    }

    // 4) le soir (à partir de 20h30) : rappel de remplir le bullet du jour, seulement s'il reste quelque chose
    if (now.minutes >= 20 * 60 + 30 && now.minutes < 23 * 60) {
      const [{ data: hs }, { data: ls }, { data: dn }] = await Promise.all([
        sb.from('bullet_habits').select('id').eq('user_id', uid).eq('archived', false),
        sb.from('bullet_habit_logs').select('habit_id').eq('user_id', uid).eq('day', now.date),
        sb.from('bullet_days').select('mood').eq('user_id', uid).eq('day', now.date).maybeSingle(),
      ]);
      const logged = new Set((ls ?? []).map((l: { habit_id: string }) => l.habit_id));
      const habitsLeft = (hs ?? []).filter((h: { id: string }) => !logged.has(h.id)).length;
      const moodLeft = !dn?.mood;
      const total = (hs ?? []).length;
      if ((habitsLeft > 0 || moodLeft) && (total > 0 || moodLeft) && (await claim(`evening:${uid}:${now.date}`))) {
        const parts = [
          moodLeft ? 'humeur à choisir' : null,
          habitsLeft > 0 ? `${habitsLeft} habitude${habitsLeft > 1 ? 's' : ''} pas cochée${habitsLeft > 1 ? 's' : ''}` : null,
        ].filter(Boolean);
        for (const s of userSubs)
          await push(s, { title: '🌸 Ton bullet du jour', body: parts.join(' · '), tag: 'evening', url: '/agenda' });
      }
    }

    // 4b) le soir : rien appris aujourd'hui ? (vérifié toutes les 30 min seulement, pour ne pas relire les cours sans cesse)
    if (now.minutes >= 20 * 60 + 30 && now.minutes < 22 * 60 + 35 && now.minutes % 30 < 5) {
      const key = `learn-eve:${uid}:${now.date}`;
      const { data: already } = await sb.from('bullet_reminders_sent').select('key').eq('key', key).maybeSingle();
      if (!already) {
        const l = await learnToday(uid);
        const left = (l?.lines ?? []).filter((x) => x.doneCount < x.goal);
        const nothingYet = !!l && left.length > 0 && !(l.lines ?? []).some((x) => x.doneCount > 0);
        if (l && nothingYet && (await claim(key))) {
          const lines = [
            ...left.map((x) =>
              x.role === 'decouverte'
                ? `🎲 ${x.domain}`
                : `${x.domain} · ${x.goal > 1 ? `${x.goal} pas` : x.palier || 'prochain pas'}`
            ),
            l.streak > 0 ? `Garde ta série de ${l.streak} jour${l.streak > 1 ? 's' : ''} !` : null,
          ].filter(Boolean);
          for (const s of userSubs)
            await push(s, { title: '📚 Un petit pas aujourd\'hui ?', body: lines.join('\n'), tag: 'learn-eve', url: '/agenda' });
        }
      }
    }

    // 4c) revente : rappel de prix (uniquement les prix, pas les étapes). Un seul message par jour, à partir de 9h :
    //     le jour où le rappel apparaît, puis une fois par semaine tant que le prix n'a pas bougé
    if (now.minutes >= 9 * 60 && now.minutes < 20 * 60 && now.minutes % 30 < 5) {
      const key = `resale:${uid}:${now.date}`;
      const { data: already } = await sb.from('bullet_reminders_sent').select('key').eq('key', key).maybeSingle();
      if (!already) {
        try {
          const a = clientA();
          const r = a ? await loadResale(a, now.date) : null;
          const due = (r?.prices ?? []).filter((p) => p.late % 7 === 0);
          if (due.length && (await claim(key))) {
            const lines = due.slice(0, 4).map((p) => `${p.item}${p.platform ? ` (${p.platform})` : ''}`);
            if (due.length > 4) lines.push(`+ ${due.length - 4} autre${due.length - 4 > 1 ? 's' : ''}`);
            for (const s of userSubs)
              await push(s, { title: '🏷️ Prix à vérifier / baisser', body: lines.join('\n'), tag: 'resale', url: '/agenda' });
          }
        } catch {
          /* revente indisponible : pas de rappel, rien de bloquant */
        }
      }
    }

    // 5) dimanche soir : la revue de la semaine
    if (
      new Date(`${now.date}T12:00:00Z`).getUTCDay() === 0 &&
      now.minutes >= 18 * 60 &&
      now.minutes < 22 * 60 &&
      (await claim(`revue:${uid}:${now.date}`))
    ) {
      for (const s of userSubs)
        await push(s, { title: '📋 Revue de la semaine', body: 'Un petit bilan, et prépare la semaine qui arrive ?', tag: 'revue', url: '/revue' });
    }

    // 3) la veille d'un ménage (entre 18h et 22h) : matériel à emporter
    if (now.minutes >= 18 * 60 && now.minutes < 22 * 60) {
      const gs = await gitesDemain();
      if (gs.length > 0 && (await claim(`menage-eve:${uid}:${tomorrow}`))) {
        const lines = gs.map((g) => {
          const pers = g.suivante ? ` · 👥 ${g.suivante.personnes ?? '?'} pers. ensuite` : '';
          const mat = g.enCours ? 'ménage déjà commencé' : g.materiel.length ? `🧳 ${g.materiel.join(', ')}` : 'pas de matériel particulier';
          return `${g.gite} : ${mat}${pers}`;
        });
        for (const s of userSubs)
          await push(s, { title: '🧹 Ménage demain', body: lines.join('\n'), tag: 'menage-eve', url: '/agenda' });
      }
    }
  }

  // ménage : on oublie les rappels vieux de plus de 3 jours
  await sb
    .from('bullet_reminders_sent')
    .delete()
    .lt('sent_at', new Date(Date.now() - 3 * 86400000).toISOString());

  return NextResponse.json({ ok: true, devices: subs.length, sent });
}
