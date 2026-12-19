'use client';

import { useState, type FormEvent } from 'react';
import { planFromStudioCaptions } from '@/lib/studio-caption-import';

export default function StudioCaptionImport() {
  const [open,setOpen] = useState(false);
  const [result,setResult] = useState<Awaited<ReturnType<typeof planFromStudioCaptions>> | null>(null);
  const [error,setError] = useState('');
  const [busy,setBusy] = useState(false);
  async function submit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    if (busy) return;
    const values = new FormData(e.currentTarget);
    const value = (key: string) => String(values.get(key) ?? '');
    setResult(null); setError(''); setBusy(true);
    try {
      setResult(await planFromStudioCaptions(value('source'),value('captions'),{
        useCase:value('deliverable'),trigger:value('trigger'),tools:value('tools').split(','),
        constraints:value('constraints'),successSignal:value('acceptance'),
      }));
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'Caption import failed.');
    } finally { setBusy(false); }
  }
  return (
    <section aria-label="Local caption import" className="mx-auto w-full max-w-4xl px-4 py-3">
      <button type="button" aria-expanded={open} aria-controls="studio-caption-import"
        className="rounded border px-3 py-2" onClick={() => {
          if (open) { setResult(null); setError(''); }
          setOpen(!open);
        }} disabled={busy}>Import timestamped captions</button>
      {open && <div id="studio-caption-import" className="space-y-3 py-3">
        <p>Build a draft from captions you supply. Nothing is uploaded, saved, or extracted.</p>
        <form onSubmit={submit} onChange={() => { setResult(null); setError(''); }}>
          <fieldset disabled={busy} className="grid gap-2">
            <label>Source YouTube URL <input name="source" type="url" required maxLength={2048} className="w-full rounded border p-2" /></label>
            <label>Timestamped captions <textarea name="captions" required rows={5} maxLength={512000}
              placeholder="0:15 Caption text" className="w-full rounded border p-2" /></label>
            {([['deliverable','What to build'],['trigger','Trigger'],['tools','Available tools (comma separated)'],
              ['constraints','Constraints'],['acceptance','How to verify success']] as const).map(([key,label]) => (
              <label key={key}>{label} <input name={key} required maxLength={300} className="w-full rounded border p-2" /></label>
            ))}
            <button type="submit" className="justify-self-start rounded border px-3 py-2">Build caption-based plan</button>
          </fieldset>
        </form>
        {error && <p role="alert">{error}</p>}
        {result && <div aria-label="Caption-based plan" role="region" className="space-y-2">
          <p role="status">Imported {result.cues.length} timestamped cues for {result.videoId}. {result.note}</p>
          <pre className="whitespace-pre-wrap break-words">{result.answer}</pre>
          <details><summary>Open source timestamps</summary><ul className="flex flex-wrap gap-3">
            {result.cues.map(cue => <li key={cue.start_s}><a className="underline" href={'https://www.youtube.com/watch?v=' + result.videoId + '&t=' + cue.start_s + 's'}>{cue.start_s}s</a></li>)}
          </ul></details>
        </div>}
      </div>}
    </section>
  );
}
