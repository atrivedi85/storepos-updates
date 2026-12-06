// Hotel Desk: layout hints for reading IDs (AI Check-in). A SMALL TABLE THAT A PERSON EDITS - not a trained model.
// When the desk's corrections show that the AI often gets a field wrong on one state's ID (see hotel-learn.js), a short plain sentence about
// where that field is printed is added here. The sentences are sent along with the picture to the owner's AI PC as extra guidance, and shown on
// the AI card for that state. They contain NO guest data: only where things are printed on a card.
//   GENERAL: for every card.   STATES: by two-letter issuing state (the code printed on / read from the ID).
//   Keep each sentence short and true. If a hint turns out wrong, delete the line: nothing else depends on it.
// The numbered boxes below (1 family name, 2 given name, 3 date of birth, 4a issued, 4b expires, 4d number, 8 address) are the standard
// numbers printed on most modern US licenses (AAMVA / ISO 18013). Older cards may not show them.
export const GENERAL = [
  'Return the name as two fields: "Last name" = family name (box 1, first name line), "First name" = given names (box 2, next line). A middle name is never the last name.',
  'On most US licenses the small numbers print next to the values: 1 = last name, 2 = first and middle name, 3 = date of birth, 4a = date issued, 4b = date it expires, 4d = license number, 8 = address.',
  'The expiry date is the one labelled EXP or 4b. The ISS or 4a date is when it was issued: never use it as the expiry.',
  'Copy the license number exactly as printed, with its dashes and letters. Do not add or remove characters.',
  'The address is printed under the name: street on the first line, then city, state and ZIP on the next line.',
];
// state code -> field -> sentence. Fields: last, first, addr1, city, state, zip, guestId, dob, expires.
export const STATES = {
  KY: { zip: 'In Kentucky licenses the ZIP is after the city, on line 3 of the address block.', guestId: 'Kentucky license numbers are a letter followed by digits (for example A12-345-678). Keep the dashes.' },
  // add more lines here as the owner's "How well the AI reads IDs" screen shows a state going wrong, for example:
  // OH: { zip: 'In Ohio licenses the ZIP is the last item of the address block.' },
};
export const FIELD_NAMES = { last: 'last name', first: 'first name', addr1: 'address', city: 'city', state: 'state', zip: 'ZIP code', guestId: 'license number', dob: 'date of birth', expires: 'expiry date' };
export const FIELDS = Object.keys(FIELD_NAMES);

const up = s => String(s || '').trim().toUpperCase();
// The sentences for one state (empty list when the table has none).
export function hintsFor(state) { const t = STATES[up(state)]; return t ? Object.entries(t).map(([k, v]) => ({ field: k, text: v })) : []; }
// The text sent with the picture: the general sentences, then the lines of the hotel's own state and of any state that is going wrong here.
// Never longer than 900 characters (the website cuts anything longer).
export function visionHint(states) {
  const seen = new Set(), lines = [...GENERAL];
  for (const s of states || []) { const k = up(s); if (!k || seen.has(k)) continue; seen.add(k); for (const h of hintsFor(k)) lines.push(k + ': ' + h.text); }
  let out = ''; for (const l of lines) { if ((out + ' ' + l).length > 900) break; out += (out ? ' ' : '') + l; } return out;
}
