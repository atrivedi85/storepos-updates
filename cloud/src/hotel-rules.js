// Hotel Desk: the hotel's rules and policies (Setup pages "Front Desk Rules", "Night Audit", "Pricing", "Accounts and Cashiers", ...).
// Our own design and code. This file holds: the list of every setting (the SCHEMA: what it is called, how it is typed, its default),
// checking and saving them, the change history (who changed what, old to new), manager PINs and approvals, and the timed jobs
// (release of unguaranteed arrivals, automatic night audit, reminders, data clean-up). hotel-core.js calls into it at the points where a rule applies.
// The defaults keep every hotel working exactly as before until someone changes a setting.
import * as nc from 'node:crypto';

const now = () => Date.now();
const clip = (s, n) => String(s == null ? '' : s).trim().slice(0, n);
export function err(code, msg, extra) { const e = new Error(msg); e.code = code; if (extra) e.extra = extra; return e; }
const addDays = (d, n) => new Date(Date.parse(d + 'T00:00:00Z') + n * 864e5).toISOString().slice(0, 10);
const isDate = d => typeof d === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(d) && !isNaN(Date.parse(d + 'T00:00:00Z'));
const usd = v => '$' + (v / 100).toFixed(2);

/* ---------- the schema ---------- */
const F = (k, t, label, def, help, o) => ({ k, t, label, def, help: help || '', ...(o || {}) });
const bool = (k, label, def, help) => F(k, 'bool', label, def, help);
const int = (k, label, def, min, max, help, unit) => F(k, 'int', label, def, help, { min, max, unit });
const money = (k, label, def, help, max) => F(k, 'money', label, def, help, { min: 0, max: max || 5e7 });
const pct = (k, label, def, min, max, help) => F(k, 'pct', label, def, help, { min, max });
const sel = (k, label, def, opts, help) => F(k, 'select', label, def, help, { opts });
const text = (k, label, def, max, help) => F(k, 'text', label, def, help, { max });
const area = (k, label, def, max, help) => F(k, 'area', label, def, help, { max });
const time = (k, label, def, help) => F(k, 'time', label, def, help);
const multi = (k, label, def, opts, help) => F(k, 'multi', label, def, help, { opts });
const list = (k, label, cols, max, help, keys) => F(k, 'list', label, [], help, { cols, max, keys });
const col = (k, t, label, o) => ({ k, t, label, ...(o || {}) });
const TYPES = c => (c.types || []).map(t => [t.code, t.name]);
export const GUEST_TYPES = [['government', 'Government'], ['military', 'Military'], ['nonprofit', 'Nonprofit / religious'], ['diplomat', 'Diplomat'], ['tribal', 'Tribal'], ['other', 'Other exempt guest']];
export const STEPS = [['id', 'ID scanned or typed'], ['signature', 'Registration card signed'], ['payment', 'Payment method or guarantee on file'], ['phone', 'Phone number'], ['email', 'E-mail address'], ['vehicle', 'Vehicle / license plate']];
export const CATS = [['adjust', 'Adjustments and allowances'], ['void', 'Voids'], ['rateChange', 'Rate changes'], ['refund', 'Refunds'], ['paidOut', 'Cash paid out'], ['noCharge', 'Fee waived (no charge)'], ['reversal', 'Payment reversals']];
const DAYS = [['0', 'Sun'], ['1', 'Mon'], ['2', 'Tue'], ['3', 'Wed'], ['4', 'Thu'], ['5', 'Fri'], ['6', 'Sat']];

export const PAGES = [
  { id: 'stay', group: 'Front Desk Rules', name: 'Stay Rules', intro: 'How long guests may stay, who picks the room, and how the desk works with dates and rates.', fields: [
    int('minStay', 'Shortest stay the hotel accepts (nights)', 1, 1, 60, 'A shorter stay needs a manager to say yes. Online booking follows it too.'),
    bool('allowRoomAtBooking', 'Let the desk pick a room when booking', true, 'Turn off if rooms are only given at check-in. Walk-ins and check-in still pick a room.'),
    int('holdPendingMin', 'Hold online booking requests for (minutes)', 0, 0, 10080, '0 means never. A request nobody answers in this time is declined and the guest is told.'),
    area('sellMessage', 'Message shown when selling', '', 300, 'Shown on the booking page and when the desk looks for a room (for example "Pool closed for repairs").'),
    time('hourStart', 'First hour for day-use stays', '00:00', 'Day-use stays must fit inside these hours.'), time('hourEnd', 'Last hour for day-use stays', '23:59'),
    sel('rateChange', 'When the rate changes after nights were charged', 'keep', [['keep', 'Keep the nights already charged'], ['credit', 'Credit the difference on today\'s folio'], ['correct', 'Correct each past night']], 'Applies when someone changes the rate of a guest who is already in the hotel.'),
    pct('overbookPct', 'Hotel-wide overbooking allowance (percent of rooms)', 0, 0, 50, 'Extra rooms that may be sold above what the hotel has, on top of any allowance set for a room type.'),
    bool('showTaxInc', 'Show each night\'s price with tax included', false, 'Only changes the nightly prices on the booking page (the total always includes tax). The folio still charges the room plus tax.'),
  ] },
  { id: 'arrive', group: 'Front Desk Rules', name: 'Arrivals and No Shows', intro: 'What happens to guests who have not arrived, and how no shows are handled.', fields: [
    bool('releaseOn', 'Release arrivals that are not guaranteed', false, 'At the time below, a booking with no guarantee (the "6 PM hold") is cancelled so the room can be sold.'),
    time('releaseTime', 'Release them at', '18:00', 'The hotel\'s own time. The timer runs every 15 minutes, so it can be a few minutes late.'),
    bool('releaseKeepCompany', 'Never release company or direct-bill bookings', true), bool('releaseKeepPaid', 'Never release a booking that has a payment', true),
    sel('noShowTiming', 'Mark no shows', 'audit', [['audit', 'At the night audit of the arrival day'], ['nextDay', 'At the night audit one day later']], 'One day later gives late guests a full extra day.'),
    bool('holdLate', 'Keep a booking with a late arrival note until the next audit', false, 'A reservation marked "Arriving late" is not made a no show on its arrival night.'),
    bool('noFeeOta', 'No fee when a booking-site guest is a no show', false, 'Bookings from Expedia, Booking.com and Agoda are marked no show but not charged by us (the site pays the hotel).'),
    sel('noShowOver', 'When a no show paid more than the fee', 'leave', [['leave', 'Leave the credit on the folio'], ['refund', 'Refund the extra'], ['forfeit', 'Keep it as a forfeited deposit']]),
  ] },
  { id: 'fees', group: 'Front Desk Rules', name: 'Fees and Deposits', intro: 'Fees the desk would otherwise add by hand. Each one is posted to the guest\'s folio with its taxes.', fields: [
    sel('earlyDep', 'Early departure fee', 'none', [['none', 'None'], ['night', 'One night'], ['all', 'All the nights left']], 'Charged when a guest checks out before the booked departure date.'),
    sel('dayUseOver', 'Day-use guest who stays too long', 'none', [['none', 'No extra charge'], ['hour', 'Each extra hour'], ['block', 'Another day-use block'], ['night', 'A full night']]),
    sel('depMode', 'Deposit expected when booking', 'none', [['none', 'None'], ['pct', 'A percent of the stay'], ['fixed', 'A fixed amount'], ['full', 'The whole stay']], 'Shown on the booking and on the confirmation. The desk takes the money; no card number is kept.'),
    pct('depPct', 'Deposit percent', 25, 1, 100), money('depFixed', 'Deposit amount ($)', 0),
    bool('depBlock', 'Ask for the deposit at check-in', false, 'Check-in stops with a question until the deposit has been paid.'),
    money('secDeposit', 'Security deposit at check-in ($)', 0, 'Check-in asks the desk to confirm a hold of this amount was taken on the guest\'s card. Nothing is stored.'),
    money('cleaningFee', 'Cleaning fee per stay ($)', 0, 'Posted once at check-in.'), bool('cleaningTax', 'Charge tax on the cleaning fee', false),
    sel('petCharge', 'Pet charge', 'off', [['off', 'Do not charge automatically'], ['stay', 'Once per stay'], ['night', 'Every night']], 'Uses the pet fee from Policies and the number of pets on the reservation.'),
    money('rollawayFee', 'Rollaway bed (per night) ($)', 0, 'Posted each night to a reservation marked Rollaway.'), money('cribFee', 'Crib (per night) ($)', 0),
    pct('laundryExpress', 'Express laundry costs this percent of normal', 150, 100, 500, 'Used when the desk ticks "Express" on a Valet / Laundry charge.'),
  ] },
  { id: 'cancel', group: 'Front Desk Rules', name: 'Cancellation Tiers', intro: 'A sliding cancellation fee. Leave empty to keep the single rule in Policies. Within each number of hours before arrival, the fee on that line applies.', fields: [
    list('tiers', 'Tiers', [col('hours', 'int', 'Within (hours before arrival)', { min: 0, max: 8760 }), col('kind', 'select', 'Charge', { opts: [['none', 'Nothing'], ['night', 'First night'], ['pct', 'Percent of the stay'], ['stay', 'The whole stay']] }), col('value', 'pct', 'Percent', { min: 0, max: 100 })], 10, 'Example: within 24 hours: first night. Within 6 hours: whole stay. Earlier than the biggest number is free.'),
  ] },
  { id: 'checkin', group: 'Front Desk Rules', name: 'Check-In Rules', intro: 'What must be done before a guest can be checked in.', fields: [
    multi('steps', 'Required at check-in', [], STEPS, 'Check-in stops until each ticked item is done. A manager can allow it anyway.'),
    int('minAge', 'Youngest guest who may check in (years)', 21, 0, 99, '0 means no age check. Uses the date of birth on the reservation (read from the ID by AI Check-in, or typed).'),
    sel('lockSystem', 'Door lock system', 'manual', [['manual', 'Keys cut by hand / not connected'], ['salto', 'Salto'], ['onity', 'Onity'], ['dormakaba', 'dormakaba'], ['vingcard', 'VingCard'], ['other', 'Other']], 'Recorded on the registration card. There is no live link to a key machine yet.'),
  ] },
  { id: 'audit', group: 'Night Audit', name: 'Night Audit Rules', intro: 'The system runs the night audit by itself if your staff forgot, then saves the paperwork. If staff already ran it, it does nothing that night.', fields: [
    bool('auto', 'Run the night audit automatically', true, 'On: if nobody has run the night audit by the time below, the system runs it and saves the receipts and paperwork. Turn it off only if your staff always run it themselves.'),
    time('autoTime', 'Run it at', '06:00', 'The hotel\'s own time. Before noon it closes the day before. If the hotel\'s date is more than 2 days behind, it waits and tells you instead.'), int('autoWait', 'Then wait (minutes)', 0, 0, 120),
    sel('onBlock', 'If a check finds a problem', 'run', [['run', 'Run anyway and list the problems'], ['hold', 'Do not run; e-mail the manager']], 'Only for the automatic run. A person running the audit always gets to decide.'),
    text('alertEmail', 'E-mail for audit problems', '', 100, 'Who gets the message when the automatic audit is held.'),
    bool('blockShifts', 'A cashier shift still open stops the audit', false), bool('blockDueOut', 'A guest due out and still in the room stops the audit', false), bool('blockVariance', 'A room rate that differs from the booked rate stops the audit', false),
    bool('extendDueOut', 'Add a night for guests who did not check out', true, 'Off: the guest is listed but no night is added or charged.'),
    money('highBalance', 'Flag in-house balances over ($)', 0, '0 means no flag. Flagged folios are listed on the audit result.'),
    money('variance', 'Rate difference allowed ($)', 0, 'A night posted at a rate that differs from the booked rate by more than this is flagged. 0 means do not check. Rooms posted at $0 are flagged too.'),
    bool('flagUnusual', 'Flag unusual activity', false, 'A person with many more adjustments than usual, or a till that is far off.'),
  ] },
  { id: 'budget', group: 'Night Audit', name: 'Monthly Budget', intro: 'Targets for each month. Reports compare the real numbers with them.', fields: [
    list('months', 'Months', [col('month', 'month', 'Month'), col('roomRev', 'money', 'Room revenue ($)'), col('occ', 'pct', 'Occupancy %', { min: 0, max: 100 }), col('adr', 'money', 'ADR ($)'), col('revpar', 'money', 'RevPAR ($)')], 60, 'One line for each month you want a target for.'),
  ] },
  { id: 'pricing', group: 'Pricing', name: 'Price Limits', intro: 'Keeps prices inside a safe range and raises them when the hotel fills up.', fields: [
    list('guardrails', 'Lowest and highest price', [col('type', 'type', 'Room type'), col('days', 'days', 'Days'), col('floor', 'money', 'Lowest ($)'), col('ceil', 'money', 'Highest ($)')], 40, 'A price typed by the desk outside the range asks a manager. Prices worked out for the web and channels are moved inside it. Leave a box 0 for no limit.', ['floor', 'ceil']),
    list('hurdles', 'Raise prices when busy', [col('occ', 'pct', 'Hotel this full (%)', { min: 1, max: 100 }), col('pct', 'pct', 'Add (%)', { min: 0, max: 200 })], 6, 'Above the first percent full, add that much to worked-out prices (the highest line that applies).'),
    money('hurdleMin', 'Never go below ($)', 0, 'The lowest worked-out price when the lines above are used.'),
  ] },
  { id: 'roomx', group: 'Pricing', name: 'Room Details and Extra Guests', bytype: true, intro: 'For each room type: how many guests the price covers, and what extra people cost per night.', fields: [
    int('baseOcc', 'Guests the price covers', 2, 1, 10), money('extraAdult', 'Extra adult (per night) ($)', 0), money('extraChild', 'Extra child (per night) ($)', 0), money('extraWeek', 'Extra guest on a weekly stay (per person, per week) ($)', 0, 'For stays at the weekly price: charged once at the start of every week for each guest above "Guests the price covers", instead of the per-night amounts. Example: covers 1 guest, $10 a week: 2 guests pay $10 a week, 3 guests $20.'), int('freeChildAge', 'Children up to this age are free', 0, 0, 17, 'Used when ages are typed on the reservation.'),
    text('bedType', 'Beds', '', 40), text('view', 'View', '', 40), text('bathroom', 'Bathroom', '', 40), sel('smoking', 'Smoking', 'no', [['no', 'Non-smoking'], ['yes', 'Smoking'], ['either', 'Either']]),
    int('maxAdults', 'Most adults', 0, 0, 20, '0 means no limit.'), int('maxChildren', 'Most children', 0, 0, 20, '0 means no limit.'),
  ] },
  { id: 'taxrules', group: 'Money', name: 'Tax Exemptions', intro: 'Who does not pay which tax, and which government each tax goes to.', fields: [
    list('jurisdictions', 'Tax authorities', [col('name', 'text', 'Name', { max: 40 })], 12, 'For example State, County, City. Then pick one for each tax in Taxes.'),
    list('exemptions', 'Exemptions', [col('name', 'text', 'Name', { max: 40 }), col('guestType', 'select', 'Guest type', { opts: [['any', 'Any guest']].concat(GUEST_TYPES) }), col('afterNights', 'int', 'After night number', { min: 0, max: 365 }), col('taxes', 'taxes', 'Taxes'), col('cert', 'bool', 'Needs certificate number')], 20, 'Example: Government guests, from night 1, needs a certificate. Or: any guest, after night 30, tax-free (a long stay). A company set as tax-exempt in Companies is exempt too.'),
  ] },
  { id: 'billing', group: 'Money', name: 'Accounts and Invoices', intro: 'Credit rules for companies, and the words at the bottom of bills.', fields: [
    sel('creditControl', 'Company over its credit limit', 'standard', [['standard', 'Front desk is stopped, managers may post'], ['off', 'No check'], ['warn', 'Warn, then anyone may post'], ['block', 'Nobody may post']], 'Also covers a company with bills past their due date (see below).'),
    int('terms', 'Payment terms for companies (days)', 30, 0, 365, 'A company can have its own terms in Companies.'), int('grace', 'Days of grace after the due date', 0, 0, 90),
    bool('reminders', 'E-mail a reminder when a bill is overdue', false, 'Sent to the company\'s e-mail address by the timer.'), int('remindEvery', 'Remind again every (days)', 14, 1, 90),
    bool('pinPay', 'A manager PIN is needed to record a company payment', false),
    sel('corpBilling', 'A direct-bill company pays', 'all', [['all', 'Everything on the folio'], ['room', 'Room and tax only'], ['roomMisc', 'Room, other charges and tax (no cash advances)']], 'A company can have its own rule in Companies.'),
    area('invoiceFooter', 'Words at the bottom of bills', '', 400, 'Printed on folios and the folio e-mail.'),
    int('fyStart', 'Financial year starts in month', 1, 1, 12, '1 is January. "Year to date" in reports starts here.'),
    money('pettyCash', 'Starting cash for a new cashier shift ($)', 0, 'Filled in when someone opens a shift.'),
  ] },
  { id: 'cashier', group: 'Money', name: 'Cashier Security', intro: 'PINs, limits and approvals for money actions.', fields: [
    bool('pinOn', 'Cashier PIN needed for money actions', false, 'Payments, refunds and adjustments ask for the person\'s own PIN. Set yours below.'),
    int('pinTries', 'Lock a PIN after this many wrong tries', 5, 1, 20), int('pinLockMin', 'Locked for (minutes)', 15, 1, 1440),
    money('tillVariance', 'A till off by more than this needs a manager ($)', 0, '0 means no limit.'),
    sel('approval', 'Adjustments and allowances need approval', 'off', [['off', 'No (the desk limit below applies)'], ['manager', 'Yes, a manager or manager PIN']]),
    money('approvalOver', 'Only above this amount ($)', 0, '0 means every adjustment.'),
    sel('voidApproval', 'Voids need approval', 'off', [['off', 'No'], ['manager', 'Yes, a manager or manager PIN']]),
    money('deskAdjust', 'Most the desk may adjust on its own ($)', 20000, 'Today this is $200.00.'), money('refundLimit', 'Most the desk may refund on its own ($)', 0, '0 means no limit.'),
  ] },
  { id: 'reasons', group: 'Money', name: 'Reason Codes', intro: 'Reasons the desk picks from. If a list has any reason, the desk must pick one. "Needs a manager" asks for a manager or manager PIN.', fields:
    CATS.map(([k, label]) => list(k, label, [col('name', 'text', 'Reason', { max: 60 }), col('active', 'bool', 'On'), col('sup', 'bool', 'Needs a manager')], 30)) },
  { id: 'currency', group: 'Money', name: 'Foreign Currency', intro: 'Accept cash in another currency. The desk types the foreign amount and the folio gets dollars at your rate.', fields: [
    list('list', 'Currencies', [col('code', 'text', 'Code (CAD)', { max: 3 }), col('name', 'text', 'Name', { max: 30 }), col('rate', 'rate', 'Dollars for 1 unit'), col('margin', 'pct', 'Hotel keeps (%)', { min: 0, max: 20 })], 10, 'Example: CAD, Canadian dollar, 0.7300, 2.'),
  ] },
  { id: 'hkrules', group: 'Housekeeping', name: 'Housekeeping Rules', intro: 'Cleaning times, inspection and deadlines.', fields: [
    bool('inspect', 'Check a room after every checkout clean', false, 'Housekeeping marks the room Clean (needs a check). Only a supervisor, the desk or a manager marks it Ready.'),
    int('inspectMin', 'Time to check a room (minutes)', 30, 1, 240),
    sel('readyBy', 'Who may mark a room Ready', 'anyone', [['anyone', 'Anyone'], ['supervisor', 'Supervisor, desk or manager only']]),
    int('cleanMin', 'Time to clean after a checkout (minutes)', 120, 5, 600, 'Sets the "ready by" time shown for a room.'), int('bufferMin', 'Wait after Ready before check-in (minutes)', 0, 0, 240, 'A guest checked in sooner than this asks the desk to confirm.'),
    bool('sameDay', 'Sell a room again the day it was checked out', true, 'Off: a room checked out today cannot take a guest today without a manager.'),
    int('dlUrgent', 'Task deadline: urgent (minutes)', 20, 1, 10080), int('dlHigh', 'high', 45, 1, 10080), int('dlMedium', 'medium', 90, 1, 10080), int('dlLow', 'low', 180, 1, 10080),
    int('rqUrgent', 'Guest request deadline: urgent (minutes)', 15, 1, 10080), int('rqHigh', 'high', 30, 1, 10080), int('rqMedium', 'medium', 60, 1, 10080), int('rqLow', 'low', 240, 1, 10080),
    bool('caseOn', 'Track rooms where the desk and housekeeping disagree', true, 'Used by the reports.'), bool('passRateOn', 'Track the inspection pass rate', true, 'Used by the reports.'),
  ] },
  { id: 'guestinfo', group: 'Guests', name: 'Guest Information', intro: 'Details guests ask for. They go on the registration card and in e-mails you turn on below.', fields: [
    text('wifiName', 'Wi-Fi name', '', 60), text('wifiPass', 'Wi-Fi password', '', 60), text('breakfast', 'Breakfast hours', '', 80), text('emergency', 'Emergency or front desk phone', '', 40), area('otherInfo', 'Anything else guests should know', '', 400),
    sel('infoWhere', 'Where to show it', 'card', [['none', 'Nowhere'], ['card', 'On the registration card'], ['mail', 'In e-mails'], ['both', 'On the card and in e-mails']]),
    bool('infoGuaranteed', 'E-mail the details only for guaranteed bookings', false),
    bool('preOn', 'E-mail guests before they arrive', false, 'A welcome message with your hotel details, sent by the timer.'), int('preDays', 'Send it this many days ahead', 2, 1, 14),
  ] },
  { id: 'messages', group: 'Guests', name: 'Guest E-mails', intro: 'Your own wording for e-mails. Leave a box empty for the standard message. You can use {guest}, {hotel}, {conf}, {arrive}, {depart}, {amount} and {info}.', fields: [
    area('tplConfirm', 'Booking confirmation', '', 1500), area('tplPre', 'Before arrival', '', 1500), area('tplPay', 'Payment request', '', 1500), area('tplCharge', 'Charge posted to the room', '', 600),
    bool('chargeMsg', 'E-mail the guest when a charge is posted to the room', false, 'Only if the reservation has an e-mail address.'),
    text('privacyContact', 'Who guests contact about their data', '', 120, 'Shown on the booking page and the bottom of e-mails.'),
  ] },
  { id: 'precheck', group: 'Guests', name: 'Online Pre-Check-In', intro: 'Guests confirm their details on their phone before they arrive, through a private link in their e-mails. You can also send the link yourself from a reservation.', fields: [
    bool('on', 'Let guests check in online', true, 'Each reservation gets a private link. It stops working after the stay. Turn off to stop sending it and refuse links already sent.'),
    int('opensDays', 'Link opens this many days before arrival', 30, 0, 365, '0 means the link works any time before the guest leaves.'),
    sel('idPhoto', 'Photo of the guest\'s ID', 'off', [['off', 'Do not ask'], ['optional', 'Ask, the guest may skip it'], ['required', 'Ask, the guest must add it']], 'Kept as set in Privacy and Data (guest ID number rules): removed at check-out, after some days, or kept. Always removed if the stay is cancelled.'),
    bool('askSignature', 'Ask the guest to sign the registration card', true, 'Printed on the registration card. A signed card also counts for the check-in rule "Registration card signed".'),
    bool('askVehicle', 'Ask for vehicle and license plate', true), bool('askAddress', 'Ask for the home address', true),
    area('welcome', 'Words at the top of the page', '', 300, 'For example "Your room will be ready from 3 PM. Early check-in is free when we can."'),
  ] },
  { id: 'privacy', group: 'People', name: 'Privacy and Data', intro: 'How long guest details are kept.', fields: [
    sel('idKeep', 'Guest ID number', 'keep', [['keep', 'Keep it with the reservation'], ['discard', 'Verify, then remove it at check-out'], ['days', 'Keep it for a number of days after check-out']]),
    int('idDays', 'Days to keep it', 30, 1, 3650), int('aiIdDays', 'Delete ID photos after check-out (days)', 0, 0, 3650, '0 = keep them (recommended if you want to go back and check IDs later). Otherwise an ID photo kept with a stay (AI Check-in or added by the desk) is deleted this many days after the guest checks out. It is always deleted at once if the stay is cancelled.'), int('eraseMonths', 'Erase guest details after (months)', 0, 0, 240, 'Old stays lose names, phone, e-mail, address and notes; the money stays. 0 means never.'),
    bool('hkSeeId', 'Housekeeping may look at ID photos', false, 'So housekeepers can check who is staying in a room. Every look is recorded.'),
    int('clearMsgDays', 'Clear booking messages after (days)', 0, 0, 3650, '0 means never.'),
    bool('aiLearnMsgs', 'Let the AI learn from guest messages', true, 'Past guest messages and the desk\'s replies help the AI write better "Suggest reply" drafts. Names, numbers, e-mails and links are taken out first, and anything that still looks private is left out. No hotel name, booking or date goes with them.'),
    bool('nightlyBackup', 'Keep a nightly copy of all hotel data', true, 'A copy is saved inside the hotel\'s own storage every night and kept for 14 days (without room photos). The owner can download it in Setup > Backup and Restore.'),
  ] },
  { id: 'modules', group: 'People', name: 'Features', intro: 'Turn off what this hotel does not use. Turning something off hides its screens and refuses it on the server. Nothing is deleted.', fields: [
    bool('groups', 'Groups and room blocks', true), bool('companies', 'Companies and direct bill', true), bool('workOrders', 'Work orders', true), bool('dnr', 'Do Not Rent list', true), bool('packages', 'Packages', true),
  ] },
  { id: 'profile', group: 'Online selling', name: 'Booking Page Details', intro: 'More about your hotel for the public booking page.', fields: [
    int('stars', 'Star rating', 0, 0, 5, '0 means not shown.'), area('directions', 'Directions', '', 600), text('lat', 'Latitude', '', 12), text('lng', 'Longitude', '', 12),
    area('houseRules', 'House rules', '', 800), area('childPolicy', 'Children', '', 400), area('petPolicy', 'Pets', '', 400), area('bedPolicy', 'Extra beds', '', 400),
    list('faq', 'Questions and answers', [col('q', 'text', 'Question', { max: 140 }), col('a', 'text', 'Answer', { max: 400 })], 12),
    text('googleUrl', 'Google reviews link', '', 300), text('tripUrl', 'Tripadvisor link', '', 300), text('seoTitle', 'Page title for search engines', '', 70), text('seoDesc', 'Page description for search engines', '', 160),
    sel('lang', 'Page language', 'en', [['en', 'English'], ['es', 'Spanish'], ['fr', 'French']], 'Sets the language of the page for browsers and search engines. The words themselves stay as you write them.'),
    bool('trackLinks', 'Remember which link a booking came from', false, 'A link ending in ?src=name (for example your Facebook page) is saved on the booking.'),
  ] },
];
export const PAGE = id => PAGES.find(p => p.id === id);
export const META = () => PAGES.map(p => ({ id: p.id, group: p.group, name: p.name })).concat([{ id: 'history', group: 'People', name: 'Change History', custom: true }]);

/* ---------- the stored values, defaults filled ---------- */
const dflt = f => f.t === 'list' || f.t === 'multi' ? JSON.parse(JSON.stringify(f.def || [])) : f.def;
export function fillRules(c) {
  const R = c.rules && typeof c.rules === 'object' ? c.rules : (c.rules = {});
  for (const p of PAGES) {
    if (p.bytype) { R[p.id] = R[p.id] && typeof R[p.id] === 'object' ? R[p.id] : {}; continue; }
    const cur = R[p.id] && typeof R[p.id] === 'object' ? R[p.id] : (R[p.id] = {});
    for (const f of p.fields) if (!(f.k in cur)) cur[f.k] = dflt(f);
  }
  return R;
}
/* One room type's details with defaults. */
export function typeX(c, code) { const p = PAGE('roomx'), v = ((c.rules || {}).roomx || {})[code] || {}, o = {}; for (const f of p.fields) o[f.k] = f.k in v ? v[f.k] : dflt(f); return o; }

/* ---------- checking typed values ---------- */
const num = (v, what) => { if (v === '' || v == null || typeof v === 'boolean') throw err(400, 'Type ' + what + '.'); const n = Number(v); if (!Number.isFinite(n)) throw err(400, 'Check ' + what + '. It must be a number.'); return n; };
function one(c, f, v, label) {
  const w = label || f.label;
  switch (f.t) {
    case 'bool': return !!v;
    case 'int': { const n = num(v, w); if (!Number.isInteger(n) || n < f.min || n > f.max) throw err(400, w + ' must be a whole number from ' + f.min + ' to ' + f.max + '.'); return n; }
    case 'money': { const n = v === '' || v == null ? 0 : Math.round(num(v, w)); if (n < f.min || n > f.max) throw err(400, 'Check ' + w + '. It must be an amount of zero or more.'); return n; }
    case 'pct': { const n = Math.round(num(v, w) * 100) / 100; if (n < f.min || n > f.max) throw err(400, w + ' must be from ' + f.min + ' to ' + f.max + '.'); return n; }
    case 'rate': { const n = Math.round(num(v, w) * 1e4) / 1e4; if (!(n > 0) || n > 1000) throw err(400, 'Check ' + w + '. It must be above zero.'); return n; }
    case 'select': { const x = String(v == null ? '' : v); if (!f.opts.some(o => o[0] === x)) throw err(400, 'Pick one of the choices for ' + w + '.'); return x; }
    case 'text': return clip(v, f.max || 100);
    case 'area': return clip(v, f.max || 500);
    case 'time': { const x = String(v == null ? '' : v); if (!/^([01]\d|2[0-3]):[0-5]\d$/.test(x)) throw err(400, 'Check the time for ' + w + '.'); return x; }
    case 'month': { const x = String(v == null ? '' : v); if (!/^\d{4}-(0[1-9]|1[0-2])$/.test(x)) throw err(400, 'Pick a month for ' + w + '.'); return x; }
    case 'multi': { const l = Array.isArray(v) ? v.map(String) : []; for (const x of l) if (!f.opts.some(o => o[0] === x)) throw err(400, 'Unknown choice "' + x + '" for ' + w + '.'); return [...new Set(l)]; }
    case 'type': { const x = clip(v, 8).toUpperCase() || '*'; if (x !== '*' && !(c.types || []).some(t => t.code === x)) throw err(400, 'Unknown room type ' + x + '.'); return x; }
    case 'taxes': { const l = Array.isArray(v) ? v.map(x => clip(x, 6).toUpperCase()).filter(Boolean) : []; for (const x of l) if (x !== 'ALL' && !(c.taxes || []).some(t => t.code === x)) throw err(400, 'Unknown tax ' + x + '.'); return l.includes('ALL') ? [] : [...new Set(l)]; }
    case 'days': { const l = Array.isArray(v) ? [...new Set(v.map(Number).filter(n => Number.isInteger(n) && n >= 0 && n <= 6))] : []; return l.length === 7 ? [] : l.sort(); }
    case 'list': {
      if (!Array.isArray(v)) throw err(400, w + ' must be a list.'); const rows = [], keys = f.keys || [f.cols[0].k], empty = x => x === '' || x == null || x === 0 || x === false || (Array.isArray(x) && !x.length);
      for (const [i, row] of v.entries()) {
        if (!row || typeof row !== 'object' || keys.every(k => empty(row[k]))) continue; const o = {}, at = w + ' line ' + (i + 1);
        for (const cc of f.cols) { const raw = row[cc.k]; if (['money', 'pct'].includes(cc.t) && (raw === '' || raw == null)) o[cc.k] = 0; else if (cc.t === 'int' && (raw === '' || raw == null)) o[cc.k] = cc.min || 0; else if (cc.t === 'select' && (raw === '' || raw == null)) o[cc.k] = cc.opts[0][0]; else o[cc.k] = one(c, cc, raw, at + ' (' + cc.label + ')'); }
        rows.push(o);
      }
      if (rows.length > f.max) throw err(400, 'At most ' + f.max + ' lines in ' + w + '.'); return rows;
    }
  }
  throw err(500, 'Unknown setting type.');
}
// Cross-field checks for a few pages (after the individual values are clean).
function checkPage(p, c, v) {
  if (p.id === 'stay' && v.hourEnd <= v.hourStart) throw err(400, 'The last day-use hour must be after the first.');
  if (p.id === 'cancel') { const hs = v.tiers.map(t => t.hours); if (new Set(hs).size !== hs.length) throw err(400, 'Two tiers have the same number of hours.'); v.tiers.sort((a, b) => a.hours - b.hours); for (const t of v.tiers) { if (t.kind === 'pct' && !(t.value > 0)) throw err(400, 'A percent tier needs a percent above zero.'); if (t.kind !== 'pct') t.value = 0; } }
  if (p.id === 'budget') { const ms = v.months.map(m => m.month); if (new Set(ms).size !== ms.length) throw err(400, 'A month is listed twice.'); v.months.sort((a, b) => a.month < b.month ? -1 : 1); }
  if (p.id === 'pricing') { for (const g of v.guardrails) if (g.floor && g.ceil && g.floor > g.ceil) throw err(400, 'A lowest price is above its highest price.'); v.hurdles.sort((a, b) => a.occ - b.occ); if (new Set(v.hurdles.map(h => h.occ)).size !== v.hurdles.length) throw err(400, 'Two lines have the same percent full.'); }
  if (p.id === 'taxrules') { v.jurisdictions = v.jurisdictions.filter(j => j.name); const n = v.jurisdictions.map(j => j.name.toLowerCase()); if (new Set(n).size !== n.length) throw err(400, 'A tax authority is listed twice.'); for (const e of v.exemptions) if (!e.name) throw err(400, 'Give every exemption a name.'); }
  if (p.id === 'reasons') for (const [k] of CATS) { const l = v[k].filter(x => x.name), n = l.map(x => x.name.toLowerCase()); if (new Set(n).size !== n.length) throw err(400, 'A reason is listed twice in "' + (CATS.find(x => x[0] === k) || [])[1] + '".'); v[k] = l; }
  if (p.id === 'currency') { v.list = v.list.filter(x => x.code); for (const x of v.list) { x.code = x.code.toUpperCase(); if (!/^[A-Z]{3}$/.test(x.code)) throw err(400, 'A currency code is three letters, like CAD.'); if (x.code === 'USD') throw err(400, 'US dollars need no conversion.'); } const n = v.list.map(x => x.code); if (new Set(n).size !== n.length) throw err(400, 'A currency is listed twice.'); }
  if (p.id === 'audit' && v.alertEmail && !/^[^\s@<>()"',;:]+@[^\s@<>()"',;:]+\.[a-z]{2,}$/.test(v.alertEmail)) throw err(400, 'Check the e-mail address for audit problems.');
  if (p.id === 'guestinfo') { /* nothing extra */ }
  if (p.id === 'profile') { for (const k of ['lat', 'lng']) if (v[k] && !Number.isFinite(Number(v[k]))) throw err(400, 'Latitude and longitude are numbers like 38.2527.'); for (const k of ['googleUrl', 'tripUrl']) if (v[k] && !/^https:\/\//i.test(v[k])) throw err(400, 'The ' + (k === 'googleUrl' ? 'Google' : 'Tripadvisor') + ' link must start with https://'); v.faq = v.faq.filter(x => x.q && x.a); }
  if (p.id === 'messages') { /* templates are free text */ }
}
/* Checks `patch` (only the keys sent) against the page and returns the new page values. Throws a plain-English 400. */
export function cleanPage(c, pageId, patch) {
  const p = PAGE(pageId); if (!p) throw err(404, 'That settings page was not found.');
  if (!patch || typeof patch !== 'object') throw err(400, 'Nothing to save.');
  if (p.bytype) {
    const out = JSON.parse(JSON.stringify((c.rules || {})[p.id] || {}));
    for (const [code, vals] of Object.entries(patch)) {
      if (!(c.types || []).some(t => t.code === code)) throw err(400, 'Unknown room type ' + code + '.'); const cur = out[code] || {};
      for (const f of p.fields) if (vals && f.k in vals) cur[f.k] = one(c, f, vals[f.k], f.label + ' for ' + code); out[code] = cur;
    }
    for (const [code, vals] of Object.entries(out)) { if (!(c.types || []).some(t => t.code === code)) { delete out[code]; continue; } if (vals.maxAdults && vals.baseOcc > vals.maxAdults && false) throw err(400, 'Check the guests for ' + code); }
    return out;
  }
  const cur = JSON.parse(JSON.stringify((c.rules || {})[p.id] || {})), out = { ...cur };
  for (const f of p.fields) if (f.k in patch) out[f.k] = one(c, f, patch[f.k]);
  for (const k of Object.keys(patch)) if (!p.fields.some(f => f.k === k)) throw err(400, 'Unknown setting "' + k + '".');
  checkPage(p, c, out); return out;
}

/* ---------- the change history ---------- */
export function setLog(core, me, area, key, oldV, newV) {
  const j = v => { const s = typeof v === 'string' ? v : JSON.stringify(v == null ? '' : v); return s.length > 900 ? s.slice(0, 900) + '…' : s; };
  core.sql.exec('INSERT INTO setlog(at,user,role,area,key,old,new,bdate) VALUES(?,?,?,?,?,?,?,?)', now(), me.username || '', me.role || '', area, key, j(oldV), j(newV), (core.kv('config', null) || {}).bdate || '');
  core.sql.exec('DELETE FROM setlog WHERE id < (SELECT MAX(id) - 50000 FROM setlog)');
}
/* Saves one page of rules and writes one history line for every value that changed (old to new). */
export function savePage(core, c, me, pageId, patch) {
  fillRules(c); const p = PAGE(pageId); if (!p) throw err(404, 'That settings page was not found.'); const before = JSON.parse(JSON.stringify(c.rules[pageId])), after = cleanPage(c, pageId, patch), changed = [];
  if (p.bytype) { for (const code of new Set([...Object.keys(before), ...Object.keys(after)])) for (const f of p.fields) { const a = (before[code] || {})[f.k], b = (after[code] || {})[f.k]; if (JSON.stringify(a) !== JSON.stringify(b) && !(a === undefined && JSON.stringify(b) === JSON.stringify(dflt(f)))) changed.push([code + ': ' + f.label, a === undefined ? dflt(f) : a, b]); } }
  else for (const f of p.fields) if (JSON.stringify(before[f.k]) !== JSON.stringify(after[f.k])) changed.push([f.label, before[f.k], after[f.k]]);
  c.rules[pageId] = after; core.setKv('config', c);
  for (const [k, o, n] of changed) setLog(core, me, p.name, k, shown(o), shown(n));
  if (changed.length) core.log(me.username, 'changed settings: ' + p.name + ' (' + changed.length + ')');
  return changed.length;
}
const shown = v => Array.isArray(v) ? JSON.stringify(v) : typeof v === 'boolean' ? (v ? 'On' : 'Off') : v;
/* Compares the Setup config before and after Save and writes a history line for each changed piece (rates, taxes, codes, policies, property...). */
const SETUP_NAMES = { midNights: 'Short-stay price starts at a stay of (nights, 0 = not used)', cardPct: 'Card price: percent added when the guest pays by card (0 = not used)' };   // readable names in the change history
export function logConfigDiff(core, me, before, after, area, skipKeys) {
  const skip = skipKeys || new Set(['nextConf', 'bdate', 'rules', 'selling', 'typeInfo', 'channels']), AREA = area || 'Setup', short = v => { const s = typeof v === 'string' ? v : JSON.stringify(v == null ? '' : v); return s.length > 300 ? s.slice(0, 300) + '…' : s; };
  const byCode = (a, k) => Object.fromEntries((a || []).map(x => [x[k], x]));
  for (const k of new Set([...Object.keys(before), ...Object.keys(after)])) {
    if (skip.has(k)) continue; const a = before[k], b = after[k]; if (JSON.stringify(a) === JSON.stringify(b)) continue;
    if (Array.isArray(a) && Array.isArray(b) && a.every(x => x && typeof x === 'object') && b.every(x => x && typeof x === 'object')) {
      const key = ['code', 'no', 'id', 'name'].find(kk => a.concat(b).every(x => x[kk] != null)); if (key) { const A = byCode(a, key), B = byCode(b, key);
        for (const id of new Set([...Object.keys(A), ...Object.keys(B)])) if (JSON.stringify(A[id]) !== JSON.stringify(B[id])) setLog(core, me, AREA + ' ' + k, id, A[id] ? short(A[id]) : '(new)', B[id] ? short(B[id]) : '(removed)'); continue; } }
    setLog(core, me, AREA, SETUP_NAMES[k] || k, short(a), short(b));
  }
}
export function historyList(core, q) {
  const lim = Math.max(1, Math.min(2000, Number(q.limit) || 300)), args = [], w = [];
  if (isDate(q.from)) { w.push('bdate>=?'); args.push(q.from); } if (isDate(q.to)) { w.push('bdate<=?'); args.push(q.to); }
  if (q.user) { w.push('user=?'); args.push(clip(q.user, 60)); } if (q.area) { w.push('area LIKE ?'); args.push('%' + clip(q.area, 40) + '%'); }
  return core.rows('SELECT id, at, user, role, area, key, old, new, bdate FROM setlog' + (w.length ? ' WHERE ' + w.join(' AND ') : '') + ' ORDER BY id DESC LIMIT ' + lim, ...args);
}

/* ---------- PINs and approvals ---------- */
// Each login can have a PIN (4 to 8 digits). Only a salted slow hash is kept, in the hotel's own data. Owner and manager PINs can approve other people's actions.
const pinHash = (pin, salt) => nc.scryptSync(String(pin), Buffer.from(salt, 'hex'), 32, { N: 4096, r: 8, p: 1 }).toString('hex');
export function pinSet(core, me, pin) {
  if (!/^\d{4,8}$/.test(String(pin || ''))) throw err(400, 'A PIN is 4 to 8 digits.'); const all = core.kv('pins', {}), salt = nc.randomBytes(12).toString('hex');
  all[me.email] = { salt, hash: pinHash(pin, salt), role: me.role, name: me.username, at: now() }; core.setKv('pins', all); core.setKv('pinfail', {}); setLog(core, me, 'Cashier Security', 'PIN', '', 'PIN set for ' + me.username);
}
export function pinReset(core, me, email) {
  const all = core.kv('pins', {}), k = clip(email, 120).toLowerCase(); if (!all[k]) throw err(404, 'That person has no PIN.'); delete all[k]; core.setKv('pins', all); setLog(core, me, 'Cashier Security', 'PIN', 'PIN of ' + k, 'cleared');
}
export const pinList = core => Object.entries(core.kv('pins', {})).map(([email, x]) => ({ email, name: x.name, role: x.role, at: x.at }));
function pinLocked(core, c, who) { const R = c.rules.cashier, f = core.kv('pinfail', {})[who] || { n: 0, until: 0 }; return f.until > (core.clock ? core.clock() : now()) ? Math.ceil((f.until - (core.clock ? core.clock() : now())) / 6e4) : 0; }
function pinFail(core, c, who) { const R = c.rules.cashier, all = core.kv('pinfail', {}), f = all[who] || { n: 0, until: 0 }; f.n++; if (f.n >= R.pinTries) { f.until = (core.clock ? core.clock() : now()) + R.pinLockMin * 6e4; f.n = 0; } all[who] = f; core.setKv('pinfail', all); }
function pinClear(core, who) { const all = core.kv('pinfail', {}); if (all[who]) { delete all[who]; core.setKv('pinfail', all); } }
// Checks the person's own PIN (when the hotel asks for it on money actions).
export function needOwnPin(core, c, me, a) {
  if (!c.rules.cashier.pinOn) return; const all = core.kv('pins', {}), mine = all[me.email];
  if (!mine) throw err(400, 'Set your PIN first (Setup > Cashier Security > My PIN).', { need: { pin: true, own: true, setup: true } });
  const wait = pinLocked(core, c, me.email); if (wait) throw err(423, 'Your PIN is locked for ' + wait + ' more minute' + (wait === 1 ? '' : 's') + ' after too many wrong tries.');
  if (!a || !a.pin) throw err(412, 'Type your PIN to continue.', { need: { pin: true, own: true } });
  if (pinHash(a.pin, mine.salt) !== mine.hash) { pinFail(core, c, me.email); throw err(403, 'That PIN is not right.', { need: { pin: true, own: true } }); } pinClear(core, me.email);
}
// A manager (or owner) PIN typed by someone else. Returns { name, email } or null. Wrong tries count against the person asking.
export function managerPin(core, c, me, pin) {
  if (!pin) return null; const wait = pinLocked(core, c, me.email); if (wait) throw err(423, 'PINs are locked for ' + wait + ' more minute' + (wait === 1 ? '' : 's') + ' after too many wrong tries.');
  for (const [email, x] of Object.entries(core.kv('pins', {}))) if (['owner', 'manager'].includes(x.role) && pinHash(pin, x.salt) === x.hash) { pinClear(core, me.email); return { name: x.name, email }; }
  pinFail(core, c, me.email); throw err(403, 'That is not a manager PIN.', { need: { pin: true } });
}

/* ---------- pricing helpers (used by the quote, the desk and the night audit) ---------- */
// Extra people on a stay (above what the room's price covers). Uses the room type's details (Setup > Room Details and Extra Guests).
export function extraPerson(c, r) {
  const x = typeX(c, r.type), adults = r.adults || 1, ages = Array.isArray(r.childAges) ? r.childAges : null; let kids = r.children || 0;
  if (ages && ages.length) kids = ages.filter(a => a > x.freeChildAge).length; else if (x.freeChildAge >= 17) kids = 0;
  const base = x.baseOcc || 2, exA = Math.max(0, adults - base), left = Math.max(0, base - adults), exC = Math.max(0, kids - left), total = exA * x.extraAdult + exC * x.extraChild;
  return { exA, exC, n: exA + exC, week: (exA + exC) * (x.extraWeek || 0), total, text: [exA ? exA + ' adult' + (exA === 1 ? '' : 's') : '', exC ? exC + ' child' + (exC === 1 ? '' : 'ren') : ''].filter(Boolean).join(', ') };
}
export const extraPerNight = (c, type, adults, children, ages) => extraPerson(c, { type, adults, children, childAges: ages }).total;
// The lowest and highest price allowed for a room type on a date (0 = no limit). The tightest line that covers the day wins.
export function guardRange(c, type, d) {
  const dow = new Date(d + 'T00:00:00Z').getUTCDay(); let floor = 0, ceil = 0;
  for (const g of ((c.rules || {}).pricing || {}).guardrails || []) if ((g.type === '*' || g.type === type) && (!g.days.length || g.days.includes(dow))) { if (g.floor > floor) floor = g.floor; if (g.ceil && (!ceil || g.ceil < ceil)) ceil = g.ceil; }
  return { floor, ceil };
}
// Percent to add when the hotel is this full, and the lowest price once that rule is in use.
export function hurdleAdd(c, occPct) { const P = ((c.rules || {}).pricing || {}); let add = 0; for (const h of P.hurdles || []) if (occPct > h.occ) add = h.pct; return { add, min: P.hurdleMin || 0 }; }

// How full the hotel is on a night (percent of sellable rooms sold), from a list of active reservations.
export function occOn(c, act, blks, d, exceptId) { const total = c.rooms.length - c.rooms.filter(rm => blks.some(b => b.room === rm.no && b.start <= d && d <= b.end)).length; if (!(total > 0)) return 0; return act.filter(r => r.id !== exceptId && !r.dayUse && r.arrive <= d && d < r.depart).length / total * 100; }

/* ---------- small helpers other files use ---------- */
export const localParts = (tz, ms) => {
  let f; try { f = new Intl.DateTimeFormat('en-CA', { timeZone: tz, year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', hour12: false }).formatToParts(new Date(ms)); } catch (e) { f = new Intl.DateTimeFormat('en-CA', { timeZone: 'UTC', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', hour12: false }).formatToParts(new Date(ms)); }
  const g = k => f.find(x => x.type === k).value; return { date: g('year') + '-' + g('month') + '-' + g('day'), time: String(+g('hour') % 24).padStart(2, '0') + ':' + g('minute') };
};
export const addMin = (t, m) => { const [h, mi] = t.split(':').map(Number), x = h * 60 + mi + m; return String(Math.floor(x / 60) % 24).padStart(2, '0') + ':' + String(x % 60).padStart(2, '0'); };
// Date of birth: a real date from 1900 up to the day before the given day (today / the business date). Returns the date or ''.
const dobOk = (v, today) => { v = String(v || '').trim(); return isDate(v) && new Date(v + 'T00:00:00Z').toISOString().slice(0, 10) === v && v >= '1900-01-01' && v < (isDate(today) ? today : new Date().toISOString().slice(0, 10)) ? v : ''; };
// Whole years old on a day (both YYYY-MM-DD). '' when there is no usable date of birth.
const ageOn = (dob, day) => { if (!isDate(dob) || !isDate(day)) return ''; let a = +day.slice(0, 4) - +dob.slice(0, 4); if (day.slice(5) < dob.slice(5)) a--; return a < 0 ? '' : a; };
export { addDays, isDate, usd, clip, now, dobOk, ageOn };
