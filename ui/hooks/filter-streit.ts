import { useCallback, useEffect, useState } from 'react';
import type { Streitfall } from '../../lib/filter-streit.ts';
import type { Fit } from '../../scrapers/interface.ts';

// Streitfälle Regex ↔ JEV im Filter-Tab (lib/filter-streit.ts). Geladen beim Betreten
// des Reiters; eine Entscheidung nimmt den Fall sofort aus der Liste.
export function useFilterStreit(active: boolean, say: (msg: string, kind?: 'ok' | 'err') => void, refetchJobs: () => void) {
  const [faelle, setFaelle] = useState<Streitfall[] | null>(null);

  const laden = useCallback(() => {
    fetch('/api/filter/streit')
      .then(r => r.json())
      .then((f: Streitfall[]) => setFaelle(f))
      .catch(err => say(`Streitfälle laden fehlgeschlagen: ${err instanceof Error ? err.message : String(err)}`, 'err'));
  }, [say]);

  useEffect(() => { if (active) laden(); }, [active, laden]);

  async function entscheide(id: string, fit: Fit) {
    const res = await fetch(`/api/filter/streit/${id}`, {
      method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ fit }),
    }).catch(() => null);
    if (!res?.ok) { say('Entscheidung nicht gespeichert', 'err'); return; }
    setFaelle(f => f?.filter(x => x.id !== id) ?? null);
    refetchJobs();
  }

  return { streitfaelle: faelle, entscheideStreit: entscheide };
}
