// "Ask AI": the one call the editor makes (web, phone and Windows). See cloud/src/pdf-intent.js for what goes through it.
import type { RawFetch } from './esign';

export interface AskPage { n: number; text: string }
export interface AskRequest {
  text: string; name: string; pageCount: number; current: number; selected: number[]; pages: AskPage[]; picked?: string;
  fields?: { id: number; type: string; page: number; name: string; options: string[] }[];
  files?: { n: number; name: string; pages: number }[];
}
export type AskAction =
  | { kind: 'rotate'; pages: number[]; degrees: number }
  | { kind: 'delete' | 'extract'; pages: number[] }
  | { kind: 'move'; pages: number[]; after: number }
  | { kind: 'merge'; files: number[] }
  | { kind: 'page_numbers'; where: 'bottom-center' | 'bottom-right' | 'top-right'; format: 'n' | 'page n' | 'n of total'; start: number }
  | { kind: 'watermark'; text: string; pages: number[] }
  | { kind: 'highlight'; words: string[] }
  | { kind: 'fill'; fields: { field: number; value: string | boolean }[] }
  | { kind: 'sign'; who: 'me' | 'others' };
export type AskBody = AskRequest | { consent: boolean } | { audio: string };
export interface AskReply { consent?: boolean; voice?: boolean; online?: boolean; text?: string; reply?: string; pages?: number[]; actions?: unknown[]; notes?: string[] }

export async function askAiRequest(fetch: RawFetch, body?: AskBody): Promise<AskReply> {
  const r = await fetch('ask-ai', body ? { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) } : { method: 'GET' }).catch(() => {
    throw new Error('Could not reach the AI computer. Check your internet connection. Everything else keeps working.');
  });
  const out = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error(out.error || 'The AI computer could not answer. Everything else keeps working.');
  return out;
}
