// The plain rules of "Send for signature", used by both the desktop dialogs (esign.ts) and the phone steps
// (esign-phone.ts), so the two can never disagree. No screen code here (tested by scripts/t-esign-logic.mjs).

export interface Person { name: string; email: string }
export interface SignerEntry extends Person { accessCode: string; emailCode: boolean; orig: number }
export interface LogicField { page: number; signer: number; kind: string; options?: string[] }

export const MAX_PEOPLE = 10;

/** Rows as typed -> tidy signers and copy people (empty rows are dropped). */
export const tidySigners = <T extends Person & { accessCode: string }>(rows: T[]): T[] =>
  rows.map((x) => ({ ...x, name: x.name.trim(), email: x.email.trim().toLowerCase(), accessCode: x.accessCode.trim() })).filter((x) => x.name || x.email);
export const tidyCopies = (rows: Person[]): Person[] =>
  rows.map((x) => ({ name: x.name.trim(), email: x.email.trim().toLowerCase() })).filter((x) => x.name || x.email);

/** What is wrong with the people, in plain words. `at` says which list it is about. null = all good. */
export function peopleProblem(signers: SignerEntry[], copies: Person[], emailOk: (e: string) => boolean): { at: 'signers' | 'copies'; message: string } | null {
  const bad = signers.find((x) => !x.name || !emailOk(x.email));
  if (!signers.length || bad) return { at: 'signers', message: bad ? `Check the name and email for ${bad.name || bad.email}` : 'Add at least one signer' };
  const dup = signers.find((x, i) => signers.findIndex((y) => y.email === x.email) !== i);
  if (dup) return { at: 'signers', message: `${dup.email} is listed twice. Each signer needs their own email address.` };
  const short = signers.find((x) => x.accessCode && x.accessCode.length < 4);
  if (short) return { at: 'signers', message: `The access code for ${short.name} must be at least 4 characters` };
  const badCopy = copies.find((x) => !x.name || !emailOk(x.email));
  if (badCopy) return { at: 'copies', message: `Check the name and email for ${badCopy.name || badCopy.email}` };
  return null;
}

/** What is wrong with the boxes placed on the document. null = ready. */
export function fieldsProblem(fields: LogicField[], signers: Person[]): string | null {
  if (!fields.length) return 'Click on the page to add at least one box first';
  const missing = signers.filter((_, i) => !fields.some((f) => f.signer === i));
  if (missing.length) return `${missing.map((m) => m.name).join(', ')} ${missing.length > 1 ? 'have' : 'has'} no boxes yet. Add one, or remove them in Edit signers.`;
  if (fields.some((f) => (f.kind === 'dropdown' || f.kind === 'radio') && (f.options?.length || 0) < 2)) return 'A dropdown or choose-one box needs at least two choices. Click it and type them.';
  return null;
}

/** The sender's own details on the last step. null = ready. */
export function detailsProblem(notifyEmail: string, days: number, fromName: string, emailOk: (e: string) => boolean): string | null {
  if (!emailOk(notifyEmail)) return 'Type your real email address, so you are told when everyone has signed';
  if (!(days >= 3 && days <= 90)) return 'The deadline must be between 3 and 90 days';
  if (!fromName) return 'Type your name, so the signers know who sent it';
  return null;
}
