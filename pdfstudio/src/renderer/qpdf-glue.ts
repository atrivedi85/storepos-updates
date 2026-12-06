// Runs qpdf (compiled to WebAssembly) on one PDF. This file is built on its own into qpdf/qpdf-glue.js and is only loaded
// when a password is involved, so normal start-up is not slower. It never logs or keeps anything: every run uses a fresh
// copy of qpdf in memory that is thrown away afterwards.
import createModule from '@neslinesli93/qpdf-wasm';

export interface QpdfResult { code: number; text: string; out: Uint8Array | null }

/** args are qpdf's own options; the input file is /in.pdf and the result (if any) is read back from /out.pdf. */
export async function runQpdf(wasmUrl: string, args: string[], input: Uint8Array): Promise<QpdfResult> {
  let text = '';
  // qpdf prints through console.log / console.error as they are when it starts. Point them at a private notepad for that
  // one moment so its messages are read here and never reach the browser console.
  const keepLog = console.log, keepErr = console.error;
  const note = (...a: unknown[]) => { text += a.join(' ') + '\n'; };
  console.log = note; console.error = note;
  let starting: Promise<any>;
  try { starting = (createModule as any)({ noInitialRun: true, locateFile: () => wasmUrl }); }
  finally { console.log = keepLog; console.error = keepErr; }
  const m: any = await starting;
  m.FS.writeFile('/in.pdf', input);
  let code = 2;
  try { code = m.callMain(args); } catch (e: any) { code = typeof e?.status === 'number' ? e.status : 2; }
  let out: Uint8Array | null = null;
  try { out = new Uint8Array(m.FS.readFile('/out.pdf')); } catch { out = null; }
  try { m.FS.unlink('/in.pdf'); m.FS.unlink('/out.pdf'); } catch { /* ignore */ }
  return { code, text, out };
}
