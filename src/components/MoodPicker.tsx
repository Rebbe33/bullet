'use client';

import { useState } from 'react';
import { MOOD_GROUPS, MOODS } from '@/lib/moods';

/** Humeur du jour : une pastille qui s'ouvre sur toute la palette (du vert au rouge) ; re-toucher l'humeur choisie l'efface */
export function MoodPicker({ value, onChange }: { value: number | null; onChange: (m: number | null) => void }) {
  const [open, setOpen] = useState(false);
  const cur = MOODS.find((m) => m.value === value);

  return (
    <div className="mood-picker">
      <button
        type="button"
        className={'mood-current' + (cur ? ' on' : '')}
        style={cur ? { background: cur.color } : undefined}
        aria-expanded={open}
        onClick={() => setOpen((o) => !o)}
      >
        {cur ? (
          <>
            <span className="mood-emoji">{cur.emoji}</span> {cur.label}
          </>
        ) : (
          '😶 Choisir une humeur'
        )}
        <span className="mood-caret">{open ? '▴' : '▾'}</span>
      </button>
      {open && (
        <div className="mood-palette" role="group" aria-label="Humeur">
          {MOOD_GROUPS.map((g) => (
            <div key={g.name} className="mood-group">
              <span className="mood-group-name">{g.name}</span>
              <div className="mood-chips">
                {g.moods.map((m) => (
                  <button
                    key={m.value}
                    type="button"
                    className={'mood-chip' + (value === m.value ? ' on' : '')}
                    style={{ background: m.color }}
                    aria-pressed={value === m.value}
                    onClick={() => {
                      onChange(value === m.value ? null : m.value);
                      setOpen(false);
                    }}
                  >
                    <span className="mood-emoji">{m.emoji}</span> {m.label}
                  </button>
                ))}
              </div>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
