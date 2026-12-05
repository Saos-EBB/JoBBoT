// Auto-Entwurf und die Einzel-Läufe (Scrape, Filter, Anschreiben) schließen sich
// gegenseitig aus: beide schreiben dieselben Jobs und teilen sich den einen
// llama-server-Slot und den Browser. Die Einzel-Läufe untereinander bleiben frei
// kombinierbar wie bisher. Jede Route meldet ihren RunState hier an; beginRun()
// fragt vor dem Start (synchron, im selben Tick wie der Lock) nach.

export type PipelineLauf = 'auto' | 'scrape' | 'filter' | 'anschreiben';

const laeufe = new Map<PipelineLauf, { isRunning(): boolean }>();

export function registerPipelineRun(name: PipelineLauf, run: { isRunning(): boolean }): void {
  laeufe.set(name, run);
}

// Der Lauf, der den Start von `name` gerade verhindert — oder null.
export function blockiertDurch(name: PipelineLauf): PipelineLauf | null {
  for (const [other, run] of laeufe) {
    if (other === name || !run.isRunning()) continue;
    if (name === 'auto' || other === 'auto') return other;
  }
  return null;
}
