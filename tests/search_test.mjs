// Search + .ics export: pure logic. Run: node --experimental-strip-types tests/search_test.mjs
import { searchStore, buildIcs } from '../app/js/search.js';
let pass = 0, fail = 0; const ok = (c, m) => { if (c) pass++; else { fail++; console.log('FAIL', m); } };
const S = {
  tasks: [{ id: 't1', title: 'Buy birthday card', date: '2027-01-02', completed: false }, { id: 't2', title: 'Old thing', completed: true }],
  reminders: [{ id: 'r1', kind: 'event', title: 'Dentist', date: '2027-01-20', time: '11:00', location: '15 Church Street, Leeds', note: 'Bring forms, ok', phone: '0113 350 2400', parking: 'Free parking' }, { id: 'r2', kind: 'reminder', title: 'Bins', date: '2027-01-03', done: false }, { id: 'r3', kind: 'reminder', title: 'Done one', date: '2027-01-04', done: true }],
  shopping: [{ id: 's1', name: 'Milk', checked: false }], household: [{ id: 'h1', kind: 'note', title: 'Wifi', text: 'Network name' }], memories: [{ id: 'm1', content: 'Sam likes dinosaurs' }],
};
ok(searchStore(S, '').length === 0, 'empty query');
ok(searchStore(S, 'dent')[0].type === 'event', 'finds an appointment');
ok(searchStore(S, 'leeds').length === 1, 'matches location');
ok(searchStore(S, 'birthday card').length === 1 && searchStore(S, 'card birthday').length === 1, 'all words, any order');
ok(searchStore(S, 'milk')[0].type === 'shopping', 'shopping');
ok(searchStore(S, 'wifi')[0].type === 'household', 'household');
ok(searchStore(S, 'dinosaurs')[0].type === 'memory', 'memory');
ok(searchStore(S, 'zzz').length === 0, 'no match');
ok(searchStore({}, 'x').length === 0, 'empty state is safe');
const ics = buildIcs(S, new Date(Date.UTC(2026, 11, 5, 12, 0, 0)));
ok(ics.startsWith('BEGIN:VCALENDAR\r\n') && ics.endsWith('END:VCALENDAR\r\n'), 'wrapper + CRLF');
ok((ics.match(/BEGIN:VEVENT/g) || []).length === 3, 'dentist + bins + one open dated task (done ones and undated skipped)');
ok(ics.includes('DTSTART:20270120T110000') && ics.includes('DTEND:20270120T120000'), 'timed event is one hour');
ok(ics.includes('DTSTART;VALUE=DATE:20270103') && ics.includes('DTEND;VALUE=DATE:20270104'), 'all-day event');
ok(ics.includes('LOCATION:15 Church Street\\, Leeds'), 'location escaped');
ok(ics.includes('Bring forms\\, ok') && ics.includes('Tel: 0113 350 2400') && ics.includes('Parking: Free parking'), 'description holds note, phone and parking');
ok(ics.includes('SUMMARY:Task: Buy birthday card'), 'task prefixed');
ok(!ics.includes('Done one') && !ics.includes('Old thing'), 'done items excluded');
ok(ics.split('\r\n').every((l) => l.length <= 75), 'lines folded to 75');
ok(buildIcs({ reminders: [{ id: 'x', title: 'No date' }] }).includes('BEGIN:VEVENT') === false, 'undated skipped');
console.log(`search: ${pass}/${pass + fail} passed`); process.exit(fail ? 1 : 0);
