// Run:  node --import ./cloud/test/hooks.mjs --test cloud/test/ai-ical.test.mjs
// The calendar reader of TrivediAI's "Calendar" connection (cloud/src/ai-ical.js). Made-up events only.
import test from 'node:test';
import assert from 'node:assert/strict';
import { parseIcs, occurrences } from '../src/ai-ical.js';

const cal = (...events) => ['BEGIN:VCALENDAR', 'VERSION:2.0', 'X-WR-CALNAME:Sample', ...events, 'END:VCALENDAR'].join('\r\n');
const ev = (...lines) => ['BEGIN:VEVENT', ...lines, 'END:VEVENT'].join('\r\n');
const TZ = 'America/Chicago';
const run = (text, from, to, tz = TZ) => occurrences(parseIcs(text, tz), from, to, tz);
const days = (text, from, to) => run(text, from, to).map(e => e.day);
const at = e => new Date(e.start).toISOString().slice(0, 16);

test('daily repeats with INTERVAL, COUNT, UNTIL and a skipped day', () => {
  assert.deepEqual(days(cal(ev('UID:a', 'DTSTART;TZID=America/Chicago:20261201T090000', 'RRULE:FREQ=DAILY;INTERVAL=2;COUNT=4')), '2026-12-01', '2026-12-31'), ['2026-12-01', '2026-12-03', '2026-12-05', '2026-12-07']);
  assert.deepEqual(days(cal(ev('UID:a', 'DTSTART;TZID=America/Chicago:20261201T090000', 'RRULE:FREQ=DAILY;UNTIL=20261204T150000Z', 'EXDATE;TZID=America/Chicago:20261202T090000')), '2026-12-01', '2026-12-31'), ['2026-12-01', '2026-12-03', '2026-12-04']);
  assert.deepEqual(days(cal(ev('UID:old', 'DTSTART;TZID=America/Chicago:19950101T080000', 'RRULE:FREQ=DAILY')), '2026-12-21', '2026-12-22'), ['2026-12-21', '2026-12-22'], 'a series that started decades ago');
});

test('weekly: chosen weekdays, every other week, a moved and a cancelled time', () => {
  const series = ev('UID:w', 'SUMMARY:Stand-up', 'DTSTART;TZID=America/Chicago:20261207T100000', 'DTEND;TZID=America/Chicago:20261207T101500', 'RRULE:FREQ=WEEKLY;BYDAY=MO,WE');
  const moved = ev('UID:w', 'SUMMARY:Stand-up (later)', 'RECURRENCE-ID;TZID=America/Chicago:20261216T100000', 'DTSTART;TZID=America/Chicago:20261217T140000', 'DTEND;TZID=America/Chicago:20261217T141500');
  const gone = ev('UID:w', 'STATUS:CANCELLED', 'RECURRENCE-ID;TZID=America/Chicago:20261221T100000', 'DTSTART;TZID=America/Chicago:20261221T100000');
  const list = run(cal(series, moved, gone), '2026-12-14', '2026-12-23');
  assert.deepEqual(list.map(e => e.day + ' ' + e.title), ['2026-12-14 Stand-up', '2026-12-17 Stand-up (later)', '2026-12-23 Stand-up']);
  assert.deepEqual(days(cal(ev('UID:b', 'DTSTART:20261201T120000Z', 'RRULE:FREQ=WEEKLY;INTERVAL=2')), '2026-12-01', '2027-01-05'), ['2026-12-01', '2026-12-15', '2026-12-29']);
});

test('monthly and yearly: by date, last weekday, second Tuesday, the 31st, last working day', () => {
  const m = (start, rule, from = '2026-10-01', to = '2027-03-31') => days(cal(ev('UID:m', 'DTSTART;VALUE=DATE:' + start, 'RRULE:' + rule)), from, to);
  assert.deepEqual(m('20261015', 'FREQ=MONTHLY'), ['2026-10-15', '2026-11-15', '2026-12-15', '2027-01-15', '2027-02-15', '2027-03-15']);
  assert.deepEqual(m('20261013', 'FREQ=MONTHLY;BYDAY=2TU;COUNT=3'), ['2026-10-13', '2026-11-10', '2026-12-08']);
  assert.deepEqual(m('20261030', 'FREQ=MONTHLY;BYDAY=-1FR;COUNT=3'), ['2026-10-30', '2026-11-27', '2026-12-25']);
  assert.deepEqual(m('20261031', 'FREQ=MONTHLY'), ['2026-10-31', '2026-12-31', '2027-01-31', '2027-03-31'], 'months without a 31st are skipped');
  assert.deepEqual(m('20261031', 'FREQ=MONTHLY;BYMONTHDAY=-1;COUNT=3'), ['2026-10-31', '2026-11-30', '2026-12-31']);
  assert.deepEqual(m('20261030', 'FREQ=MONTHLY;BYDAY=MO,TU,WE,TH,FR;BYSETPOS=-1;COUNT=3'), ['2026-10-30', '2026-11-30', '2026-12-31']);
  assert.deepEqual(m('20201224', 'FREQ=YEARLY'), ['2026-12-24']);
  assert.deepEqual(m('20201126', 'FREQ=YEARLY;BYMONTH=11;BYDAY=4TH'), ['2026-11-26']);
});

test('all-day events: they keep their day in every time zone, and several days show on each question inside them', () => {
  const t = cal(ev('UID:d', 'SUMMARY:Holiday', 'DTSTART;VALUE=DATE:20261224', 'DTEND;VALUE=DATE:20261227'));
  for (const tz of ['Pacific/Honolulu', 'Asia/Kolkata', TZ]) {
    const [e] = run(t, '2026-12-25', '2026-12-25', tz);
    assert.deepEqual([e.allDay, e.day, e.endDay], [true, '2026-12-24', '2026-12-26'], tz);
  }
  assert.deepEqual(days(t, '2026-12-27', '2026-12-28'), []);
});

test('time zones: UTC, named, Outlook\'s Windows names, floating, and daylight saving', () => {
  const one = (dt, tz = TZ) => at(run(cal(ev('UID:z', dt)), '2026-12-20', '2026-12-23', tz)[0]);
  assert.equal(one('DTSTART:20261221T150000Z'), '2026-12-21T15:00');
  assert.equal(one('DTSTART;TZID=America/New_York:20261221T090000'), '2026-12-21T14:00');
  assert.equal(one('DTSTART;TZID=Eastern Standard Time:20261221T090000'), '2026-12-21T14:00');
  assert.equal(one('DTSTART;TZID="India Standard Time":20261221T200000'), '2026-12-21T14:30');
  assert.equal(one('DTSTART:20261221T090000'), '2026-12-21T15:00', 'no zone: the person\'s own');
  // an event late in the evening in London belongs to the afternoon in Chicago
  assert.equal(run(cal(ev('UID:l', 'DTSTART;TZID=Europe/London:20261222T010000')), '2026-12-21', '2026-12-21')[0].day, '2026-12-21');
  // weekly at 9:00 stays 9:00 local across the March clock change
  const list = run(cal(ev('UID:s', 'DTSTART;TZID=America/Chicago:20270301T090000', 'RRULE:FREQ=WEEKLY;COUNT=3')), '2027-03-01', '2027-03-31');
  assert.deepEqual(list.map(at), ['2027-03-01T15:00', '2027-03-08T15:00', '2027-03-15T14:00']);
});

test('text is unfolded and unescaped, alarms are ignored, DURATION works, junk is refused', () => {
  const [e] = run(cal(ev('UID:t', 'SUMMARY:Lunch\\, then a ve', ' ry long walk', 'LOCATION:Room 1\\; upstairs', 'DTSTART:20261221T180000Z', 'DURATION:PT1H30M', 'BEGIN:VALARM', 'DESCRIPTION:ring', 'END:VALARM')), '2026-12-21', '2026-12-21');
  assert.equal(e.title, 'Lunch, then a very long walk'); assert.equal(e.location, 'Room 1; upstairs'); assert.equal(e.end - e.start, 90 * 60e3); assert.equal(e.desc, '');
  assert.throws(() => parseIcs('<html>sign in</html>'), /not a calendar/);
});
