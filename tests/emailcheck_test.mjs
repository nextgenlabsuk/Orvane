// Unit tests: "Did you mean …?" email typo suggestions (0.38.3). Run: node tests/emailcheck_test.mjs
import { suggestEmail } from '../app/js/emailcheck.js';
let bad = 0, n = 0; const t = (name, cond, d = '') => { n++; if (!cond) { bad++; console.log('FAIL', name, d); } };
const FIX = [
  ['ajay@gmial.com', 'ajay@gmail.com'], ['a@gmal.com', 'a@gmail.com'], ['a@gmail.con', 'a@gmail.com'], ['a@gmailcom', 'a@gmail.com'],
  ['a@gmail.com.', 'a@gmail.com'], ['a@gnail.com', 'a@gmail.com'], ['a@hotmial.co.uk', 'a@hotmail.co.uk'], ['a@hotmail.co.ul', 'a@hotmail.co.uk'],
  ['a@hotmal.com', 'a@hotmail.com'], ['a@outlok.com', 'a@outlook.com'], ['a@yaho.co.uk', 'a@yahoo.co.uk'], ['a@icloud.co', 'a@icloud.com'],
  ['a@iclod.com', 'a@icloud.com'], ['a@btinternt.com', 'a@btinternet.com'], ['a@myjob.con', 'a@myjob.com'], ['Jo.Bloggs+x@GMIAL.COM', 'Jo.Bloggs+x@gmail.com'],
];
const FINE = ['a@gmail.com', 'a@Gmail.com', 'a@googlemail.com', 'a@hotmail.co.uk', 'a@nhs.net', 'a@leeds.ac.uk', 'a@haycocklabs.co.uk', 'a@live.ca',
  'a@hotmail.fr', 'a@btinternet.com', 'a@company.com', 'nope', 'a@', '@gmail.com', ''];
for (const [input, want] of FIX) { const got = suggestEmail(input); t(`fixes ${input}`, got === want, `got ${got}`); }
for (const input of FINE) { const got = suggestEmail(input); t(`leaves ${input || '(empty)'} alone`, got === null, `got ${got}`); }
console.log(bad ? `${bad} FAILED` : `${n}/${n} passed`); process.exit(bad ? 1 : 0);
