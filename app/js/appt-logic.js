/* DAYMATE — appointment details: small pure helpers (no DOM). Unit-tested in tests/appt_logic_test.mjs. */
const PC = /\b([A-Z]{1,2}\d[A-Z\d]?)\s*(\d[A-Z]{2})\b/i;

/** The UK postcode inside an address ("LS10 2AP"), or "". */
export function postcodeOf(address) {
  const m = PC.exec(String(address || ''));
  return m ? `${m[1]} ${m[2]}`.toUpperCase() : '';
}
/** tel: link for a phone number, or "" when it does not look like a phone number. */
export function telHref(phone) {
  const t = String(phone || '').trim(); const d = t.replace(/\D/g, '');
  return d.length >= 7 && d.length <= 15 ? `tel:${t.startsWith('+') ? '+' : ''}${d}` : '';
}
/** True when an event has any of the structured details. */
export const hasDetails = (it) => !!(it && (it.organisation || it.building || it.phone || it.parking));
/** Text for "Copy address": building (if any), then the address as written. */
export function addressText(it) {
  if (!it) return '';
  return [it.building, it.location].map((x) => String(x || '').trim()).filter(Boolean).join(', ');
}
/** The sections the detail sheet shows, in order; empty ones are left out. */
export function sections(it) {
  if (!it) return [];
  const out = [];
  const who = [it.organisation, it.building].map((x) => String(x || '').trim()).filter(Boolean);
  if (who.length) out.push({ key: 'who', label: 'Where', lines: who });
  if (it.location) out.push({ key: 'address', label: 'Address', lines: [it.location] });
  const pc = postcodeOf(it.location); if (pc) out.push({ key: 'postcode', label: 'Postcode', lines: [pc] });
  if (it.phone) out.push({ key: 'phone', label: 'Telephone', lines: [it.phone] });
  if (it.parking) out.push({ key: 'parking', label: 'Parking', lines: [it.parking] });
  if (it.note) out.push({ key: 'note', label: 'Notes', lines: String(it.note).split(/\n+/).filter(Boolean) });
  return out;
}
