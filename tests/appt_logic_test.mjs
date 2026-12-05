// Unit tests: appointment extraction validation (server logic) + detail helpers. Run: node --experimental-strip-types tests/appt_logic_test.mjs
import * as L from '../supabase/functions/assistant/logic.ts';
import * as A from '../app/js/appt-logic.js';
let bad = 0, n = 0; const t = (name, cond, d = '') => { n++; if (!cond) { bad++; console.log('FAIL', name, d); } };
const TODAY = '2026-12-01';
const DENTAL = `This is a reminder that you have a dental appointment at Oakfield Dental Centre, on Wed 20 Jan at 11:00AM

The address is: Oakfield Orthodontics, Unit 4 Example Court, High Street Manchester M1 1AA.

We do not have onsite parking but there is parking available within short walking distance at Market Square Car Park, Manchester, M1 1AA.

Telephone: 01614960123`;
const good = { op: 'add', kind: 'event', title: 'Dental Appointment', date: '2027-01-20', time: '11:00', organisation: 'Oakfield Orthodontics', building: 'Oakfield Dental Centre',
  location: 'Unit 4 Example Court, High Street, Manchester, M1 1AA', phone: '01614960123', parking: 'No onsite parking. Nearby parking is available at Market Square Car Park Car Park, Example Court, Exampleton, Manchester, M1 1AA.', note: 'Orthodontic appointment.' };
const one = (o, src = DENTAL) => L.sanitizeProposals([o], TODAY, undefined, src)[0];

let p = one(good);
t('dental: kept as an event', p && p.kind === 'event' && p.title === 'Dental Appointment');
t('dental: date + time', p.date === '2027-01-20' && p.time === '11:00', JSON.stringify([p.date, p.time]));
t('dental: organisation, building', p.organisation === 'Oakfield Orthodontics' && p.building === 'Oakfield Dental Centre');
t('dental: address is the appointment address, with postcode', p.location.includes('M1 1AA') && p.location.startsWith('Unit 4'));
t('dental: phone formatted for UK', p.phone === '0161 496 0123', p.phone);
t('dental: parking kept', /No onsite parking/.test(p.parking) && /Market Square Car Park/.test(p.parking));
t('dental: note kept', p.note === 'Orthodontic appointment.');
t('dental: no address warning', p.check_location === '' && p.needs_clarification === null);

// Nothing invented
p = one({ ...good, phone: '0113 999 8888' }); t('invented phone dropped (replaced by the number really in the text)', p.phone !== '' && !/999 8888/.test(p.phone));
p = one({ ...good, location: '12 Other Road, Manchester, M1 4AB' }); t('invented address (postcode not in text) dropped', !/M1 4AB|Other Road/.test(p.location));
p = one({ ...good, parking: 'Free valet parking at the front entrance with a heated waiting room' }); t('invented parking dropped', !/valet|heated/i.test(p.parking));
p = one({ ...good, organisation: 'Smile Direct Dental Group' }); t('invented organisation dropped', !/Smile Direct/.test(p.organisation));
p = one({ ...good, building: 'Harvey Nichols Tower' }); t('invented building dropped', !/Harvey/.test(p.building));
p = one({ ...good, location: 'High Street, Manchester, M1 1AA, Yorkshire Dales Area' }); t('partly matched address is flagged for review', p.location !== '' && p.check_location !== '', JSON.stringify([p.location, p.check_location]));

// Phone formats
for (const [a, b] of [['01614960123', '0161 496 0123'], ['0161 496 0123', '0161 496 0123'], ['020 7946 0958', '020 7946 0958'], ['07700900123', '07700 900123'], ['+44 7700 900123', '07700 900123'], ['(0161) 496-0123', '0161 496 0123'], ['01632960123', '01632 960123']])
  t(`phone ${a}`, L.cleanPhone(a) === b, L.cleanPhone(a));
t('short junk phone rejected', L.cleanPhone('123') === '' && L.cleanPhone('call us') === '' && L.cleanPhone(null) === '');
t('international number kept as written', L.cleanPhone('+1 415 555 0132') === '+1 415 555 0132');
// Postcodes
t('postcodes', JSON.stringify(L.ukPostcodes('M1 1AA and m1 1ae, EC1A1BB, SW1A 2AA')) === JSON.stringify(['M1 1AA', 'M1 1AE', 'EC1A 1BB', 'SW1A 2AA']));
t('postcode helper in the app', A.postcodeOf('Unit 15, Manchester m1 1aa') === 'M1 1AA' && A.postcodeOf('no postcode here') === '');

// Simple appointment: title and time only
p = one({ op: 'add', kind: 'event', title: 'Dentist', date: '2026-12-03', time: '09:30' }, 'dentist thursday 9.30');
t('simple: no details, no address', p.location === '' && p.phone === '' && p.parking === '' && p.organisation === '' && p.time === '09:30');
// Address but no phone
p = one({ ...good, phone: null, parking: null }); t('model omitted phone/parking: read from the text instead (never empty when the text has them)', p.location !== '' && p.phone !== '' && p.parking !== '');
// Phone and parking, no address
p = one({ ...good, location: null }); t('model omitted address: read from the text; phone + parking kept', p.location !== '' && p.phone !== '' && p.parking !== '');
// Missing time stays blank
p = one({ ...good, time: null }); t('model omitted time: read from "at 11:00AM" in the text', p.time === '11:00' && p.date === '2027-01-20');
// Date not changed silently: weekday clash asks
const clashSrc = DENTAL.replace('Wed 20 Jan', 'Tue 20 Jan');
p = one(good, clashSrc); t('weekday/date clash asks instead of guessing', p.date === null && /Which date/.test(p.needs_clarification || ''), JSON.stringify([p.date, p.needs_clarification]));
t('matching weekday is fine', one(good).date === '2027-01-20');
// Ambiguous / missing date
p = one({ ...good, date: null, needs_clarification: 'Which year did you mean?' }, DENTAL.replace('Wed 20 Jan', 'on the 20th')); t('a date that cannot be read asks', p.date === null && !!p.needs_clarification);
p = one({ ...good, date: '2026-01-20' }, DENTAL.replace('Wed 20 Jan', 'the 20th')); t('a past date is a question, never silently moved', p.date === null && /passed/.test(p.needs_clarification));
// Multiple addresses: parking address must not become the location (model mistake still lands in review)
p = one({ ...good, location: 'Market Square Car Park, Manchester, M1 1AA' }); t('multiple addresses: still only text that was written', p.location.includes('M1 1AA'));
// Irrelevant email text: details still only come from the message
const EMAIL = `Hi Alex, hope you're well. Newsletter: 20% off all whitening! Unsubscribe here. ${DENTAL} Regards, reception. Registered in England no 123456. Privacy policy applies.`;
p = one(good, EMAIL); t('long email: fields extracted', p.phone === '0161 496 0123' && p.location.includes('M1 1AA'));
// non-events never carry details
p = one({ op: 'add', kind: 'task', title: 'Ring dentist', date: '2026-12-02', phone: '01614960123', location: 'Manchester M1 1AA' }); t('tasks carry no appointment details', p.phone === '' && p.location === '' && p.organisation === '');
// Update: details only for events, grounded
const refs = new Map([['a1', { id: 'x', kind: 'event', title: 'Dentist', date: '2026-12-10', time: '10:00' }], ['t1', { id: 'y', kind: 'task', title: 'Task', date: '2026-12-10', time: null }]]);
let u = L.sanitizeProposals([{ op: 'update', ref: 'a1', phone: '01614960123', location: 'Unit 4 Example Court, High Street, Manchester, M1 1AA' }], TODAY, refs, DENTAL)[0];
t('update: phone + address change', u && u.changes.phone === '0161 496 0123' && u.changes.location.includes('M1'));
u = L.sanitizeProposals([{ op: 'update', ref: 'a1', phone: '0161 496 0999' }], TODAY, refs, 'change my dentist phone please')[0];
t('update: invented phone ignored', !u);
u = L.sanitizeProposals([{ op: 'update', ref: 't1', phone: '01614960123', title: 'New' }], TODAY, refs, DENTAL)[0];
t('update: task never gets details', u && !u.changes.phone);
// no source given (older callers): behaviour unchanged
p = L.sanitizeProposals([good], TODAY)[0]; t('no source: still validated, formatted', p.phone === '0161 496 0123' && p.location.includes('M1'));
// schema + prompt know the fields
t('schema has the new fields', ['organisation', 'building', 'phone', 'parking'].every((k) => k in L.RESPONSE_SCHEMA.properties.proposals.items.properties));
const sys = L.buildSystemPrompt({ today: TODAY, tz: 'Europe/London', name: 'Alex', plan: 'free' });
t('prompt: split fields + never invent', /parking/.test(sys) && /Never invent or guess an address, phone number/.test(sys));

// ---- The reported failure: the exact message, with what a model might plausibly send back ----
const EXACT = `This is a reminder that you have a dental appointment at Oakfield Dental Centre, on Wed 20 Jan at 11:00AM.

The address is: Oakfield Orthodontics, Unit 4 Example Court, High Street Manchester M1 1AA.

We do not have onsite parking but there is parking available within short walking distance at Market Square Car Park, Manchester, M1 1AA.

Telephone: 01614960123

Add this to my calendar.`;
const TODAY2 = '2026-12-02';
const run = (o, src = EXACT, today = TODAY2) => L.sanitizeProposals([o], today, undefined, src)[0];
// (a) the old failure: model gave no date and asked for one
p = run({ op: 'add', kind: 'event', title: 'Dental appointment', date: null, time: '11:00', needs_clarification: 'What date is this?', note: EXACT });
t('exact text: date comes from the text even when the model gave none', p.date === '2027-01-20' && p.needs_clarification === null, JSON.stringify([p.date, p.needs_clarification]));
t('exact text: whole message in note is discarded', p.note === '', p.note);
// (b) model picked the current year (in the past)
p = run({ ...good, date: '2026-01-20' }); t('exact text: wrong year corrected to 2027', p.date === '2027-01-20' && !p.needs_clarification);
// (c) model got a different date altogether: the person's own date wins
p = run({ ...good, date: '2027-01-27' }); t('exact text: the written date wins over a different model date', p.date === '2027-01-20');
// (d) organisation repeated inside the address, no commas
p = run({ ...good, location: 'Oakfield Orthodontics, Unit 4 Example Court, High Street Manchester M1 1AA' });
t('exact text: address without the organisation, postcode after a comma', p.location === 'Unit 4 Example Court, High Street Manchester, M1 1AA', p.location);
t('exact text: every field separate', p.title === 'Dental Appointment' && p.organisation === 'Oakfield Orthodontics' && p.building === 'Oakfield Dental Centre' && p.time === '11:00' && p.phone === '0161 496 0123' && /^No onsite parking/.test(p.parking) && !/Market Square Car Park/.test(p.location) && /Market Square Car Park Car Park/.test(p.parking));
// no year / explicit year / mismatch / other formats
t('no year -> next occurrence', run(good, 'Dentist Wed 20 Jan at 11', TODAY2).date === '2027-01-20');
t('explicit year used', run({ ...good, date: null }, 'Dentist Wed 20 Jan 2027 at 11').date === '2027-01-20');
p = run({ ...good, date: null }, 'Dentist Tue 20 Jan 2027 at 11'); t('explicit year + wrong weekday asks, never saves', p.date === null && /Wednesday/.test(p.needs_clarification));
p = run({ ...good, date: null }, 'Dentist Tue 20 Jan at 11'); t('wrong weekday without a year asks', p.date === null && /Which date/.test(p.needs_clarification));
for (const [txt, d] of [['20th January at 11', '2027-01-20'], ['January 20th, 11am', '2027-01-20'], ['20/01/27 at 11am', '2027-01-20'], ['20.1.2027', '2027-01-20'], ['Wednesday, 20th of January', '2027-01-20']])
  t(`date format: ${txt}`, run({ ...good, date: null }, txt).date === d, txt);
p = run({ ...good, date: null }, '03/04/27 at 11'); t('ambiguous numeric date is not guessed', p.date === null);
p = run({ ...good, date: '2026-12-10' }, 'Dentist next Thursday at 11'); t('relative dates still come from the model', p.date === '2026-12-10');
p = run({ ...good, date: '2027-01-20' }, 'Dental Wed 20 Jan at 11. Offer ends 5 Feb. Registered 2019.'); t('email with another date: the model keeps the choice', p.date === '2027-01-20');
// only some details, no time
p = run({ op: 'add', kind: 'event', title: 'Dentist', date: null, time: null, location: null }, 'Dentist on Wed 20 Jan'); t('some details, no time: date set, time blank, nothing invented', p.date === '2027-01-20' && p.time === null && p.location === '' && p.phone === '');
// the time is never made up by the date resolver
t('date resolver alone never invents a time (no time written -> null)', L.sanitizeProposals([{ op: 'add', kind: 'event', title: 'Dentist', date: '2027-01-20' }], TODAY, undefined, 'dentist Wed 20 Jan')[0].time === null);
// Detail helpers
const it = { title: 'Dental', date: '2027-01-20', time: '11:00', organisation: 'Oakfield Orthodontics', building: 'Oakfield Dental Centre', location: 'Unit 15, M1 1AA', phone: '0161 496 0123', parking: 'No onsite parking', note: 'Orthodontic appointment.' };
t('sections in order', A.sections(it).map((s) => s.key).join() === 'who,address,postcode,phone,parking,note');
t('empty sections are left out', A.sections({ title: 'x', location: 'Manchester' }).map((s) => s.key).join() === 'address' && A.sections({ title: 'x' }).length === 0);
t('tel link', A.telHref('0161 496 0123') === 'tel:01614960123' && A.telHref('+44 113 350 2400') === 'tel:+441133502400' && A.telHref('abc') === '' && A.telHref('') === '');
t('copy address text', A.addressText(it) === 'Oakfield Dental Centre, Unit 15, M1 1AA' && A.addressText({ location: 'A' }) === 'A' && A.addressText(null) === '');
t('hasDetails', A.hasDetails(it) && !A.hasDetails({ title: 'x', location: 'y' }));
console.log(`appt_logic: ${n - bad} passed, ${bad} failed`); process.exit(bad ? 1 : 0);
