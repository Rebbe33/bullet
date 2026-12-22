import type { SupabaseClient } from '@supabase/supabase-js';
import {
  resaleNextSteps,
  resalePriceReminders,
  type ResaleData,
  type ResaleHistory,
  type ResaleItem,
  type ResaleListing,
  type ResaleTask,
} from './ext-logic';

type Page<T> = PromiseLike<{ data: T[] | null; error: { message: string } | null }>;

/** Lit toutes les lignes d'une requête, 1000 par 1000 (limite de Supabase) */
async function allRows<T>(make: (from: number, to: number) => Page<T>): Promise<T[]> {
  const out: T[] = [];
  for (let from = 0; from < 30000; from += 1000) {
    const { data, error } = await make(from, from + 999);
    if (error) throw new Error(error.message);
    out.push(...(data ?? []));
    if (!data || data.length < 1000) break;
  }
  return out;
}

/** Revente (projet A), LECTURE SEULE : prochaine étape par article + rappels de prix */
export async function loadResale(a: SupabaseClient, today: string): Promise<ResaleData> {
  const itemsRes = await a
    .from('rv_items')
    .select('id,name,status,acquisition_date')
    .in('status', ['en_stock', 'en_vente']);
  if (itemsRes.error) throw new Error(itemsRes.error.message);
  const items = (itemsRes.data ?? []) as ResaleItem[];
  if (items.length === 0) return { prices: [], steps: [] };
  const ids = items.map((i) => i.id);
  const saleIds = items.filter((i) => i.status === 'en_vente').map((i) => i.id);

  const tasks = await allRows<ResaleTask>((f, t) =>
    a
      .from('rv_tasks')
      .select('item_id,label,phase_position,position')
      .eq('done', false)
      .in('item_id', ids)
      .order('id')
      .range(f, t)
  );

  let listings: ResaleListing[] = [];
  let history: ResaleHistory[] = [];
  if (saleIds.length) {
    listings = await allRows<ResaleListing>((f, t) =>
      a
        .from('rv_listings')
        .select('id,item_id,platform,listed_at,status')
        .eq('status', 'actif')
        .in('item_id', saleIds)
        .order('id')
        .range(f, t)
    );
    if (listings.length) {
      const lids = listings.map((l) => l.id);
      history = await allRows<ResaleHistory>((f, t) =>
        a.from('rv_price_history').select('listing_id,changed_at').in('listing_id', lids).order('id').range(f, t)
      );
    }
  }

  return {
    prices: resalePriceReminders(items, listings, history, today),
    steps: resaleNextSteps(items, tasks),
  };
}
