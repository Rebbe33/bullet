'use client';

import { useEffect, useRef, useState } from 'react';
import { CollectionsProvider, useCollections } from '@/lib/collections';
import { useStore } from '@/lib/store';
import { todayISO } from '@/lib/dates';
import { PASTELS } from '@/lib/moods';
import { QuickAdd } from '@/components/QuickAdd';
import type { Collection, CollectionFormat, CollectionItem } from '@/lib/types';

const FORMATS: { id: CollectionFormat; icon: string; label: string }[] = [
  { id: 'checklist', icon: '☑', label: 'À cocher' },
  { id: 'bullets', icon: '•', label: 'Puces' },
  { id: 'numbered', icon: '1.', label: 'Numérotée' },
  { id: 'note', icon: '📝', label: 'Note libre' },
];

function CollectionForm({
  initial,
  onSave,
  onCancel,
}: {
  initial?: Collection;
  onSave: (c: { title: string; emoji: string | null; color: string; format: CollectionFormat }) => void | Promise<void>;
  onCancel: () => void;
}) {
  const [title, setTitle] = useState(initial?.title ?? '');
  const [emoji, setEmoji] = useState(initial?.emoji ?? '');
  const [color, setColor] = useState(initial?.color ?? PASTELS[2]);
  const [format, setFormat] = useState<CollectionFormat>(initial?.format ?? 'checklist');
  return (
    <form
      className="habit-form"
      onSubmit={(e) => {
        e.preventDefault();
        if (title.trim()) void onSave({ title: title.trim(), emoji: emoji.trim() || null, color, format });
      }}
    >
      <div className="hf-row">
        <input className="hf-emoji" defaultValue={emoji} maxLength={4} placeholder="📚" aria-label="Emoji" onChange={(e) => setEmoji(e.target.value)} />
        <input className="hf-name" defaultValue={title} dir="ltr" autoComplete="off" autoFocus placeholder="Nom (ex. Livres à lire)" onChange={(e) => setTitle(e.target.value)} />
      </div>
      <div className="fmt-picker" role="group" aria-label="Mise en page">
        {FORMATS.map((f) => (
          <button key={f.id} type="button" className={'fmt' + (format === f.id ? ' on' : '')} onClick={() => setFormat(f.id)}>
            <span>{f.icon}</span> {f.label}
          </button>
        ))}
      </div>
      <div className="swatches" role="group" aria-label="Couleur">
        {PASTELS.map((c) => (
          <button key={c} type="button" className={'swatch' + (color === c ? ' on' : '')} style={{ background: c }} aria-label={c} onClick={() => setColor(c)} />
        ))}
      </div>
      <div className="edit-actions">
        <button type="submit" className="primary" disabled={!title.trim()}>
          Enregistrer
        </button>
        <button type="button" onClick={onCancel}>
          Annuler
        </button>
      </div>
    </form>
  );
}

function Entry({ e, dump, format, index }: { e: CollectionItem; dump: boolean; format: CollectionFormat; index: number }) {
  const c = useCollections();
  const { addItem } = useStore();
  const [note, setNote] = useState(false);

  return (
    <li className={'entry' + (e.done ? ' is-done' : '')}>
      <div className="entry-main">
        {!dump && format === 'checklist' && (
          <input type="checkbox" checked={e.done} onChange={() => void c.updateEntry(e.id, { done: !e.done })} />
        )}
        {!dump && format === 'bullets' && <span className="entry-marker">•</span>}
        {!dump && format === 'numbered' && <span className="entry-marker">{index + 1}.</span>}
        <span className="entry-text">{e.text}</span>
        {!dump && (
          <button className="icon" title="Note" onClick={() => setNote((n) => !n)}>
            {e.note ? '📝' : '✎'}
          </button>
        )}
        {!dump && (
          <button className="icon" title="Dupliquer" onClick={() => void c.duplicateEntry(e.id)}>
            ⧉
          </button>
        )}
        <button className="icon" title="Supprimer" onClick={() => void c.deleteEntry(e.id)}>
          ✕
        </button>
      </div>
      {dump && (
        <div className="review-actions">
          <button
            onClick={() => {
              void addItem(null, e.text);
              void c.deleteEntry(e.id);
            }}
          >
            → Objectif
          </button>
          <button
            onClick={() => {
              void addItem(null, e.text, { type: 'day', date: todayISO() });
              void c.deleteEntry(e.id);
            }}
          >
            → Aujourd'hui
          </button>
        </div>
      )}
      {!dump && (note || e.note) && (
        <input
          className="entry-note"
          defaultValue={e.note ?? ''}
          placeholder="Note (auteur, avis, lien…)"
          autoFocus={note && !e.note}
          onBlur={(ev) => {
            const v = ev.target.value.trim() || null;
            if (v !== e.note) void c.updateEntry(e.id, { note: v });
            if (!v) setNote(false);
          }}
        />
      )}
    </li>
  );
}

function FreeNote({ col }: { col: Collection }) {
  const c = useCollections();
  const text = col.content ?? '';
  const saved = useRef(col.content ?? '');
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const flush = (v: string) => {
    if (timer.current) clearTimeout(timer.current);
    if (v !== saved.current) {
      saved.current = v;
      void c.updateCollection(col.id, { content: v });
    }
  };
  useEffect(() => {
    return () => {
      if (timer.current) clearTimeout(timer.current);
    };
  }, []);
  return (
    <textarea
      className="coll-note"
      dir="ltr"
      defaultValue={text}
      placeholder="Écris librement : les retours à la ligne et les espaces sont conservés."
      onChange={(ev) => {
        if (timer.current) clearTimeout(timer.current);
        const v = ev.target.value;
        timer.current = setTimeout(() => flush(v), 800);
      }}
      onBlur={(ev) => flush(ev.target.value)}
    />
  );
}

function CollectionsInner() {
  const c = useCollections();
  const [openId, setOpenId] = useState<string | null>(null);
  const [creating, setCreating] = useState(false);
  const [editing, setEditing] = useState(false);
  const [hideDone, setHideDone] = useState(false);

  if (c.loading) return <p className="muted">Chargement…</p>;
  const current = c.collections.find((x) => x.id === openId) ?? null;

  if (current) {
    const dump = current.kind === 'dump';
    const entries = c.items.filter((i) => i.collection_id === current.id);
    const doneN = entries.filter((i) => i.done).length;
    const fmt: CollectionFormat = dump ? 'bullets' : current.format ?? 'checklist';
    const shown = hideDone && fmt === 'checklist' ? entries.filter((i) => !i.done) : entries;
    return (
      <>
        <div className="page-head">
          <button onClick={() => { setOpenId(null); setEditing(false); }}>‹ Collections</button>
          {!dump && <button onClick={() => setEditing((e) => !e)}>✎ Modifier</button>}
        </div>
        {editing && !dump ? (
          <>
            <CollectionForm
              initial={current}
              onCancel={() => setEditing(false)}
              onSave={async (v) => {
                await c.updateCollection(current.id, v);
                setEditing(false);
              }}
            />
            <button
              onClick={async () => {
                const id = await c.duplicateCollection(current.id);
                setEditing(false);
                if (id) setOpenId(id);
              }}
            >
              ⧉ Dupliquer cette collection
            </button>
            <button
              className="danger"
              onClick={() => {
                if (window.confirm(`Supprimer « ${current.title} » et tout son contenu ?`)) {
                  void c.deleteCollection(current.id);
                  setOpenId(null);
                  setEditing(false);
                }
              }}
            >
              🗑 Supprimer cette collection
            </button>
          </>
        ) : (
          <h1 className="coll-title" style={{ borderColor: current.color }}>
            {current.emoji} {current.title}
          </h1>
        )}
        {dump && (
          <p className="muted small">
            Vide ta tête ici, en vrac. Plus tard, transforme chaque ligne en objectif ou en tâche du jour.
          </p>
        )}
        {fmt === 'note' && !dump ? (
          <FreeNote key={current.id} col={current} />
        ) : (
          <QuickAdd
            placeholder={dump ? 'Ce qui te passe par la tête (Entrée)' : 'Ajouter (Entrée)'}
            onAdd={(t) => c.addEntry(current.id, t)}
          />
        )}
        {!dump && fmt === 'checklist' && entries.length > 0 && (
          <label className="check">
            <input type="checkbox" checked={hideDone} onChange={(e) => setHideDone(e.target.checked)} />
            Masquer les cochés ({doneN}/{entries.length})
          </label>
        )}
        {fmt !== 'note' && (
          <ul className="entries">
            {shown.map((e, i) => (
              <Entry key={e.id} e={e} dump={dump} format={fmt} index={i} />
            ))}
          </ul>
        )}
        {fmt !== 'note' && entries.length === 0 && <p className="muted">Rien pour l'instant.</p>}
      </>
    );
  }

  return (
    <>
      <div className="page-head">
        <h1>Collections</h1>
        {!creating && <button onClick={() => setCreating(true)}>＋ Nouvelle collection</button>}
      </div>
      {creating && (
        <CollectionForm
          onCancel={() => setCreating(false)}
          onSave={async (v) => {
            const id = await c.addCollection(v);
            setCreating(false);
            if (id) setOpenId(id);
          }}
        />
      )}
      {c.error && <p className="error">⚠️ {c.error}</p>}
      <div className="coll-grid">
        {c.collections.map((col) => {
          const entries = c.items.filter((i) => i.collection_id === col.id);
          const doneN = entries.filter((i) => i.done).length;
          return (
            <button key={col.id} className="coll-card" style={{ background: col.color }} onClick={() => setOpenId(col.id)}>
              <span className="coll-emoji">{col.emoji ?? '📒'}</span>
              <strong>{col.title}</strong>
              <small>
                {col.kind === 'dump'
                  ? `${entries.length} en vrac`
                  : col.format === 'note'
                    ? 'note'
                    : col.format === 'checklist' || !col.format
                      ? `${doneN}/${entries.length}`
                      : `${entries.length} ligne${entries.length > 1 ? 's' : ''}`}
              </small>
            </button>
          );
        })}
      </div>
      {c.collections.length <= 1 && (
        <p className="muted">
          Crée tes collections : livres à lire, films, idées de dessins, recettes testées, cadeaux à offrir…
        </p>
      )}
    </>
  );
}

export default function CollectionsPage() {
  return (
    <CollectionsProvider>
      <CollectionsInner />
    </CollectionsProvider>
  );
}
