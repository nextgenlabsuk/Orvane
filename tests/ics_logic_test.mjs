// .ics reading: Node, no browser.   Run: node tests/ics_logic_test.mjs
import { parseCalendar, buildPlan, readWhen, LIMITS } from '../app/js/ics-logic.js';
let pass = 0, fail = 0; const ok = (n, c, d = '') => { c ? pass++ : fail++; console.log(`${c ? 'PASS' : 'FAIL'} ${n}${c ? '' : ' ' + d}`); };
const TZ = 'Europe/London'; const today = '2026-12-02';
const cal = (...ev) => `BEGIN:VCALENDAR\r\nVERSION:2.0\r\nX-WR-CALNAME:Family\r\n${ev.join('\r\n')}\r\nEND:VCALENDAR\r\n`;
const E = (...l) => ['BEGIN:VEVENT', ...l, 'END:VEVENT'].join('\r\n');
const plan = (txt, o = {}) => buildPlan(parseCalendar(txt, TZ), { today, existing: [], ...o });

// reading
let p = parseCalendar(cal(E('UID:1', 'SUMMARY:Dentist\\, Dr Smith', 'DTSTART:20261210T140000Z', 'DTEND:20261210T150000Z', 'LOCATION:12 High St\; Leeds', 'DESCRIPTION:Bring the form\\nand the card', 'BEGIN:VALARM', 'TRIGGER:-PT15M', 'END:VALARM')), TZ);
ok('reads one event and the calendar name', p.events.length === 1 && p.calendarName === 'Family');
ok('unescapes commas, semicolons and new lines', p.events[0].summary === 'Dentist, Dr Smith' && p.events[0].location === '12 High St; Leeds' && p.events[0].description === 'Bring the form\nand the card');
ok('a UTC time is shown in London time (winter = same)', p.events[0].start.date === '2026-12-10' && p.events[0].start.time === '14:00');
ok('summer UTC time is moved to BST', readWhen('20260715T140000Z', {}, TZ).time === '15:00');
ok('a named time zone is converted (New York 9am = 14:00 London in winter)', readWhen('20261210T090000', { TZID: 'America/New_York' }, TZ).time === '14:00');
ok('a floating time keeps its clock time', readWhen('20261210T093000', {}, TZ).time === '09:30');
const fl = {}; ok('an unknown time zone keeps the clock time and is counted', readWhen('20261210T093000', { TZID: 'GMT Standard Time' }, TZ, fl).time === '09:30' && fl.tzUnknown === 1);
ok('all-day date is read', readWhen('20261224', { VALUE: 'DATE' }, TZ).allDay === true);
p = parseCalendar('BEGIN:VCALENDAR\r\nBEGIN:VEVENT\r\nSUMMARY:A very long\r\n  folded title\r\nDTSTART:20261210T100000Z\r\nEND:VEVENT\r\nEND:VCALENDAR', TZ);
ok('folded lines are joined', p.events[0].summary === 'A very long folded title', p.events[0].summary);
ok('garbage gives no events and no crash', parseCalendar('hello\nnot a calendar', TZ).events.length === 0 && parseCalendar('', TZ).events.length === 0);
ok('an event with no start is skipped', parseCalendar(cal(E('SUMMARY:x')), TZ).events.length === 0);

// plan: single, all-day, multi-day, past, duplicates
let q = plan(cal(E('UID:a', 'SUMMARY:Parents evening', 'DTSTART:20261209T170000Z', 'DTEND:20261209T180000Z'), E('UID:b', 'SUMMARY:Christmas Day', 'DTSTART;VALUE=DATE:20261225', 'DTEND;VALUE=DATE:20261226'), E('UID:c', 'SUMMARY:Holiday', 'DTSTART;VALUE=DATE:20261228', 'DTEND;VALUE=DATE:20270102'), E('UID:d', 'SUMMARY:Old thing', 'DTSTART:20260101T090000Z')));
ok('single events come through in date order; the past one is skipped', q.items.map((i) => i.title).join() === 'Parents evening,Christmas Day,Holiday' && q.past === 1, JSON.stringify(q.items.map((i) => i.title)));
ok('timed event gets its end time in the note', q.items[0].time === '17:00' && /Ends 18:00/.test(q.items[0].note), q.items[0].note);
ok('all-day event has no time', q.items[1].time === '' && q.items[1].note === '');
ok('a multi-day all-day event says when it ends', /Runs until 2027-01-01/.test(q.items[2].note), q.items[2].note);
q = plan(cal(E('UID:d', 'SUMMARY:Old thing', 'DTSTART:20260101T090000Z')), { includePast: true });
ok('past events come in when asked', q.items.length === 1 && q.past === 0);
q = plan(cal(E('UID:a', 'SUMMARY:Parents evening', 'DTSTART:20261209T170000Z'), E('UID:a2', 'SUMMARY:parents evening', 'DTSTART:20261209T170000Z')), { existing: [{ title: 'Parents Evening', date: '2026-12-09', time: '17:00' }] });
ok('events already in Hivora are not added again (any capitals)', q.items.length === 0 && q.duplicates === 2, JSON.stringify([q.items.length, q.duplicates]));
q = plan(cal(E('SUMMARY:Cancelled', 'STATUS:CANCELLED', 'DTSTART:20261209T170000Z')));
ok('cancelled events are skipped', q.items.length === 0 && q.cancelled === 1);
q = plan(cal(E('SUMMARY:' + 'x'.repeat(300), 'DESCRIPTION:' + 'y'.repeat(500), 'LOCATION:' + 'z'.repeat(500), 'DTSTART:20261209T170000Z')));
ok('long text is trimmed to the app’s limits', q.items[0].title.length === LIMITS.title && q.items[0].note.length === LIMITS.note && q.items[0].location.length === LIMITS.location);

// repeats
q = plan(cal(E('UID:w', 'SUMMARY:Bins', 'DTSTART:20260105T080000Z', 'RRULE:FREQ=WEEKLY')));
ok('a plain weekly event becomes one repeating event, moved to the next one', q.items.length === 1 && q.items[0].repeat === 'weekly' && q.items[0].date === '2026-12-07', JSON.stringify(q.items));
q = plan(cal(E('UID:m', 'SUMMARY:Rent', 'DTSTART:20260101T090000Z', 'RRULE:FREQ=MONTHLY')));
ok('monthly repeats map to monthly', q.items[0].repeat === 'monthly' && q.items[0].date === '2027-01-01', JSON.stringify(q.items));
q = plan(cal(E('UID:y', 'SUMMARY:Sam birthday', 'DTSTART;VALUE=DATE:20200315', 'RRULE:FREQ=YEARLY')));
ok('yearly repeats map to yearly', q.items[0].repeat === 'yearly' && q.items[0].date === '2027-03-15', JSON.stringify(q.items));
q = plan(cal(E('UID:c', 'SUMMARY:Swimming', 'DTSTART:20261203T160000Z', 'RRULE:FREQ=WEEKLY;COUNT=4')));
ok('a counted series is written out as separate events', q.items.map((i) => i.date).join() === '2026-12-03,2026-12-10,2026-12-17,2026-12-24' && q.items.every((i) => !i.repeat) && q.expanded === 1, q.items.map((i) => i.date).join());
q = plan(cal(E('UID:u', 'SUMMARY:Club', 'DTSTART:20261201T180000Z', 'RRULE:FREQ=WEEKLY;BYDAY=TU,TH;UNTIL=20261217T235959Z')));
ok('weekdays and an end date are respected', q.items.map((i) => i.date).join() === '2026-12-03,2026-12-08,2026-12-10,2026-12-15,2026-12-17', q.items.map((i) => i.date).join());
q = plan(cal(E('UID:i', 'SUMMARY:Fortnightly', 'DTSTART:20261130T100000Z', 'RRULE:FREQ=WEEKLY;INTERVAL=2;COUNT=4')));
ok('every other week works', q.items.map((i) => i.date).join() === '2026-12-14,2026-12-28,2027-01-11', q.items.map((i) => i.date).join());
q = plan(cal(E('UID:x', 'SUMMARY:Class', 'DTSTART:20261203T100000Z', 'RRULE:FREQ=WEEKLY;COUNT=4', 'EXDATE:20261210T100000Z')));
ok('an excluded date is left out', q.items.map((i) => i.date).join() === '2026-12-03,2026-12-17,2026-12-24', q.items.map((i) => i.date).join());
q = plan(cal(E('UID:o', 'SUMMARY:Choir', 'DTSTART:20261203T190000Z', 'RRULE:FREQ=WEEKLY;COUNT=3'), E('UID:o', 'SUMMARY:Choir (moved)', 'RECURRENCE-ID:20261210T190000Z', 'DTSTART:20261211T190000Z')));
ok('one changed occurrence replaces just that one', q.items.map((i) => i.date + ' ' + i.title).join('|') === '2026-12-03 Choir|2026-12-11 Choir (moved)|2026-12-17 Choir', q.items.map((i) => i.date + ' ' + i.title).join('|'));
q = plan(cal(E('UID:z', 'SUMMARY:Book club', 'DTSTART:20261208T190000Z', 'RRULE:FREQ=MONTHLY;BYDAY=2TU')));
ok('an unusual rule (2nd Tuesday) keeps the first one and says so', q.items.length === 1 && q.unsupported === 1 && q.items[0].date === '2026-12-08');
q = plan(cal(E('UID:l', 'SUMMARY:Daily', 'DTSTART:20261201T060000Z', 'RRULE:FREQ=DAILY;COUNT=1000')));
ok('a huge series is capped', q.items.length === LIMITS.perSeries && q.truncated === true, String(q.items.length));
q = plan(cal(...Array.from({ length: 600 }, (_, i) => E(`UID:${i}`, `SUMMARY:E${i}`, 'DTSTART:20261210T100000Z'))));
ok('a very big file is capped at the event limit', q.items.length === LIMITS.events && q.truncated === true, String(q.items.length));
console.log(`\n${pass} passed, ${fail} failed`); process.exit(fail ? 1 : 0);
