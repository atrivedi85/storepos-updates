// Hotel Desk: the new look (Dec 2026). Loaded before app.js. It only switches the look on (styles in look2.css) and gives the Home tiles
// drawn icons instead of emoji. Nothing about how the screens work changes.
'use strict';
const LOOK2 = (() => { try { return localStorage.getItem('hdLook') !== '1'; } catch (e) { return true; } })();   // on for everyone; hdLook=1 in a browser's storage brings the old look back there
if (LOOK2) document.documentElement.classList.add('look2');
const l2svg = d => `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">${d}</svg>`;
const L2_IC = {
  shift: l2svg('<path d="M12 3v18M16.5 7.5c-.6-1.5-2.3-2.5-4.5-2.5-2.5 0-4.5 1.3-4.5 3.4 0 4.6 9.3 2.2 9.3 7 0 2.2-2.1 3.6-4.8 3.6-2.4 0-4.3-1.1-4.9-2.9"/>'),
  arrivals: l2svg('<path d="M4 18h16M6 18a6 6 0 0 1 12 0M12 9V7M10 7h4M3 21h18"/>'),
  inhouse: l2svg('<path d="M3 18v-6a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2v6M3 15h18M6 10V7.500A1.5 1.5 0 0 1 7.5 6h9A1.5 1.5 0 0 1 18 7.500V10M3 18v2M21 18v2"/>'),
  departures: l2svg('<path d="M14 4h4a2 2 0 0 1 2 2v12a2 2 0 0 1-2 2h-4M10 16l4-4-4-4M14 12H4"/>'),
  stats: l2svg('<path d="M4 20V10M10 20V4M16 20v-7M22 20H2"/>'),
  tape: l2svg('<rect x="3" y="4" width="18" height="16" rx="2.5"/><path d="M3 9.500h18M9 4v16M15 4v16M3 15h18"/>'),
  hk: l2svg('<path d="M14.5 3.500l6 6M12 6l6 6-7.5 7.500a2 2 0 0 1-2.8 0L4.5 16.300a2 2 0 0 1 0-2.800z"/><path d="M4 21h7"/>'),
  newres: l2svg('<rect x="3.5" y="5" width="17" height="15.5" rx="2.5"/><path d="M3.5 10h17M8 3v4M16 3v4M12 13v4.500M9.750 15.250h4.5"/>'),
  walkin: l2svg('<circle cx="13" cy="4.5" r="1.8"/><path d="M9.5 21l2-5.5-2.5-2.5 1-5 3 1 2 3 3 1M11.5 15.500l3 2 .5 3.500M7 11l3-3"/>'),
  find: l2svg('<circle cx="10.5" cy="10.5" r="6.5"/><path d="M15.5 15.500L21 21"/>'),
  blocking: l2svg('<circle cx="12" cy="12" r="9"/><path d="M5.7 5.700l12.6 12.6"/>'),
  groups: l2svg('<circle cx="9" cy="8.5" r="3.2"/><path d="M2.5 19.500a6.5 6.5 0 0 1 13 0M16 5.600a3.2 3.2 0 0 1 0 5.800M18 14.200a6.3 6.3 0 0 1 3.5 5.3"/>'),
  companies: l2svg('<path d="M4 21V5a1.5 1.5 0 0 1 1.5-1.500h8A1.5 1.5 0 0 1 15 5v16M15 10h3.500A1.5 1.5 0 0 1 20 11.500V21M2.5 21h19M8 7.500h3M8 11.500h3M8 15.500h3"/>'),
  reports: l2svg('<path d="M7 3h7l5 5v11.500A1.5 1.5 0 0 1 17.5 21h-10A1.5 1.5 0 0 1 6 19.500v-15A1.5 1.5 0 0 1 7.5 3zM14 3v5h5M9.5 13h5M9.5 16.500h5"/>')
};
const l2Icon = (k, old) => LOOK2 && L2_IC[k] ? L2_IC[k] : old;
