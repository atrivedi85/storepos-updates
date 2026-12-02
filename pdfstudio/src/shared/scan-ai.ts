import type { RawFetch } from './esign';

export type ScanAiTask = 'cleanup' | 'extract';
export type ScanAiFilter = 'original' | 'color' | 'gray' | 'bw';
export interface ScanAiResult {
  filter?: ScanAiFilter;
  reason?: string;
  title?: string;
  summary?: string;
  fields?: { label: string; value: string }[];
  review?: string;
}

export async function scanAiRequest(fetch: RawFetch, task?: ScanAiTask, image?: string): Promise<ScanAiResult> {
  const r = await fetch(task ? 'scan-ai' : 'scan-ai/status', task ? {
    method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ task, image }),
  } : { method: 'GET' }).catch(() => {
    throw new Error('Could not reach the AI PC through PdfStudio. Check your connection and try again.');
  });
  const result = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error(result.error || 'The AI PC could not process this page.');
  return result;
}
