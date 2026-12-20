'use strict';
// Right-click menu (0.6.4): spelling suggestions, Add to dictionary, Cut / Copy / Paste / Select all, Copy link.
// Pure: gets what Electron tells about the click (params) and returns plain items; main.js turns them into a real menu.
// Item: { type: 'separator' } or { label, action, arg? } where action is one of
//   'replace' (arg = the suggested word), 'addword' (arg = the word), 'cut', 'copy', 'paste', 'selectAll', 'copyLink' (arg = the address)
function buildItems(p) {
  p = p || {};
  const f = p.editFlags || {}, items = [], sep = () => { if (items.length && items[items.length - 1].type !== 'separator') items.push({ type: 'separator' }); };
  const word = typeof p.misspelledWord === 'string' ? p.misspelledWord : '';
  if (p.isEditable && word) {
    const sug = (p.dictionarySuggestions || []).filter(s => typeof s === 'string' && s).slice(0, 5);
    if (sug.length) for (const s of sug) items.push({ label: s, action: 'replace', arg: s });
    else items.push({ label: 'No suggestions', action: 'none', enabled: false });
    items.push({ label: 'Add to dictionary', action: 'addword', arg: word });
    sep();
  }
  if (p.isEditable) {
    if (f.canCut) items.push({ label: 'Cut', action: 'cut' });
    if (f.canCopy) items.push({ label: 'Copy', action: 'copy' });
    if (f.canPaste) items.push({ label: 'Paste', action: 'paste' });
    if (f.canSelectAll) { sep(); items.push({ label: 'Select all', action: 'selectAll' }); }
  } else {
    if (p.selectionText && f.canCopy) items.push({ label: 'Copy', action: 'copy' });
    if (p.linkURL && /^https?:/i.test(p.linkURL)) { sep(); items.push({ label: 'Copy link', action: 'copyLink', arg: p.linkURL }); }
    if (f.canSelectAll && !items.length) items.push({ label: 'Select all', action: 'selectAll' });
  }
  if (p.isEditable && p.linkURL && /^https?:/i.test(p.linkURL)) { sep(); items.push({ label: 'Copy link', action: 'copyLink', arg: p.linkURL }); }
  while (items.length && items[items.length - 1].type === 'separator') items.pop();
  return items;
}
module.exports = { buildItems };
