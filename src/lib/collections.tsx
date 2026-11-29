'use client';

import { createContext, useCallback, useContext, useEffect, useState, type ReactNode } from 'react';
import { getSupabase } from './supabase';
import type { Collection, CollectionFormat, CollectionItem } from './types';

interface Coll {
  loading: boolean;
  error: string | null;
  collections: Collection[];
  items: CollectionItem[];
  addCollection: (c: Pick<Collection, 'title' | 'emoji' | 'color'> & { format?: CollectionFormat }) => Promise<string | null>;
  duplicateCollection: (id: string) => Promise<string | null>;
  duplicateEntry: (id: string) => Promise<void>;
  updateCollection: (id: string, patch: Partial<Collection>) => Promise<void>;
  deleteCollection: (id: string) => Promise<void>;
  addEntry: (collectionId: string, text: string) => Promise<void>;
  updateEntry: (id: string, patch: Partial<CollectionItem>) => Promise<void>;
  deleteEntry: (id: string) => Promise<void>;
}

const Ctx = createContext<Coll | null>(null);
const msg = (e: unknown) =>
  e && typeof e === 'object' && 'message' in e ? String((e as { message: unknown }).message) : String(e);

export function CollectionsProvider({ children }: { children: ReactNode }) {
  const [collections, setCollections] = useState<Collection[]>([]);
  const [items, setItems] = useState<CollectionItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const reload = useCallback(async () => {
    try {
      const sb = getSupabase();
      const c = await sb.from('bullet_collections').select('*').order('position').order('created_at');
      if (c.error) throw c.error;
      let list = (c.data ?? []) as Collection[];
      // le « Vrac » existe toujours : on le crée au premier passage
      if (!list.some((x) => x.kind === 'dump')) {
        const ins = await sb
          .from('bullet_collections')
          .insert({ title: 'Vrac', emoji: '💭', color: '#cdb9ea', kind: 'dump', position: -1 })
          .select()
          .single();
        if (ins.error) throw ins.error;
        list = [ins.data as Collection, ...list];
      }
      const all: CollectionItem[] = [];
      for (let from = 0; ; ) {
        const r = await sb
          .from('bullet_collection_items')
          .select('*')
          .order('position')
          .order('created_at')
          .range(from, from + 999);
        if (r.error) throw r.error;
        if (!r.data || r.data.length === 0) break;
        all.push(...(r.data as CollectionItem[]));
        from += r.data.length;
      }
      setCollections(list);
      setItems(all);
      setError(null);
    } catch (e) {
      setError(msg(e));
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void reload();
  }, [reload]);

  const fail = useCallback(
    async (e: unknown) => {
      setError(msg(e));
      await reload();
    },
    [reload]
  );

  const addCollection: Coll['addCollection'] = useCallback(
    async (c) => {
      const position = collections.length ? Math.max(...collections.map((x) => x.position)) + 1 : 1;
      const { data, error } = await getSupabase()
        .from('bullet_collections')
        .insert({ ...c, position })
        .select()
        .single();
      if (error) {
        await fail(error);
        return null;
      }
      setCollections((p) => [...p, data as Collection]);
      return (data as Collection).id;
    },
    [collections, fail]
  );

  const duplicateCollection: Coll['duplicateCollection'] = useCallback(
    async (id) => {
      const src = collections.find((c) => c.id === id);
      if (!src || src.kind === 'dump') return null;
      const sb = getSupabase();
      const position = Math.max(...collections.map((x) => x.position)) + 1;
      const { data, error } = await sb
        .from('bullet_collections')
        .insert({
          title: `${src.title} (copie)`,
          emoji: src.emoji,
          color: src.color,
          format: src.format,
          content: src.content,
          position,
        })
        .select()
        .single();
      if (error) {
        await fail(error);
        return null;
      }
      const copy = data as Collection;
      const sibs = items.filter((i) => i.collection_id === id).sort((a, b) => a.position - b.position);
      if (sibs.length) {
        // la copie repart « à vide » : rien de coché, comme un modèle réutilisable
        const ins = await sb
          .from('bullet_collection_items')
          .insert(sibs.map((i, n) => ({ collection_id: copy.id, text: i.text, note: i.note, done: false, position: n + 1 })))
          .select();
        if (ins.error) {
          await fail(ins.error);
          return null;
        }
        setItems((p) => [...p, ...((ins.data ?? []) as CollectionItem[])]);
      }
      setCollections((p) => [...p, copy]);
      return copy.id;
    },
    [collections, items, fail]
  );

  const duplicateEntry: Coll['duplicateEntry'] = useCallback(
    async (id) => {
      const src = items.find((i) => i.id === id);
      if (!src) return;
      // placée juste après l'originale
      const after = items
        .filter((i) => i.collection_id === src.collection_id && i.position > src.position)
        .sort((a, b) => a.position - b.position)[0];
      const position = after ? (src.position + after.position) / 2 : src.position + 1;
      const { data, error } = await getSupabase()
        .from('bullet_collection_items')
        .insert({ collection_id: src.collection_id, text: src.text, note: src.note, done: false, position })
        .select()
        .single();
      if (error) return fail(error);
      setItems((p) => [...p, data as CollectionItem]);
    },
    [items, fail]
  );

  const updateCollection: Coll['updateCollection'] = useCallback(
    async (id, patch) => {
      setCollections((p) => p.map((c) => (c.id === id ? { ...c, ...patch } : c)));
      const { error } = await getSupabase().from('bullet_collections').update(patch).eq('id', id);
      if (error) await fail(error);
    },
    [fail]
  );

  const deleteCollection: Coll['deleteCollection'] = useCallback(
    async (id) => {
      setCollections((p) => p.filter((c) => c.id !== id));
      setItems((p) => p.filter((i) => i.collection_id !== id));
      const { error } = await getSupabase().from('bullet_collections').delete().eq('id', id);
      if (error) await fail(error);
    },
    [fail]
  );

  const addEntry: Coll['addEntry'] = useCallback(
    async (collectionId, text) => {
      const sibs = items.filter((i) => i.collection_id === collectionId);
      const position = sibs.length ? Math.max(...sibs.map((s) => s.position)) + 1 : 1;
      const { data, error } = await getSupabase()
        .from('bullet_collection_items')
        .insert({ collection_id: collectionId, text, position })
        .select()
        .single();
      if (error) return fail(error);
      setItems((p) => [...p, data as CollectionItem]);
    },
    [items, fail]
  );

  const updateEntry: Coll['updateEntry'] = useCallback(
    async (id, patch) => {
      setItems((p) => p.map((i) => (i.id === id ? { ...i, ...patch } : i)));
      const { error } = await getSupabase().from('bullet_collection_items').update(patch).eq('id', id);
      if (error) await fail(error);
    },
    [fail]
  );

  const deleteEntry: Coll['deleteEntry'] = useCallback(
    async (id) => {
      setItems((p) => p.filter((i) => i.id !== id));
      const { error } = await getSupabase().from('bullet_collection_items').delete().eq('id', id);
      if (error) await fail(error);
    },
    [fail]
  );

  return (
    <Ctx.Provider
      value={{
        loading,
        error,
        collections,
        items,
        addCollection,
        duplicateCollection,
        duplicateEntry,
        updateCollection,
        deleteCollection,
        addEntry,
        updateEntry,
        deleteEntry,
      }}
    >
      {children}
    </Ctx.Provider>
  );
}

export function useCollections(): Coll {
  const c = useContext(Ctx);
  if (!c) throw new Error('useCollections doit être utilisé dans <CollectionsProvider>');
  return c;
}
