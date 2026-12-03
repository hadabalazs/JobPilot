/**
 * Requirement-by-requirement qualification check. AI screeners such as Workday HiredScore grade a candidate by
 * whether every basic qualification is evidenced, so this maps each required/preferred line of the posting to the
 * strongest supporting evidence in the Master CV, and says whether that evidence is visible in this CV version.
 * Deterministic and explainable; a "met" here means wording overlap, not a hiring decision.
 */
import { sectionWeights } from './keywords.js';
import { cleanJD } from '../intake/clean.js';
import { isProject } from '../schemas/cv_master.js';

const STOP = new Set('the and for with from that this you your our will are have has can who all any per its into over under about able ability strong excellent good proven experience experienced year years skills skill knowledge working work team teams role must should required requirement requirements essential preferred desirable plus ideally similar relevant including such other least minimum demonstrated track record understanding familiarity exposure hands field using use within across environment environments level highly solid deep broad equivalent based related'.split(' '));
const CREDENTIAL = /\b(pmp|prince2|psm|csm|safe\s*(agilist|spc|certified)|pmi[- ]acp|itil|cissp|aws certified|azure certified|certified|certification|bachelor'?s?|master'?s?|mba|degree|phd|diploma)\b/i;
const tokens = s => (String(s || '').toLowerCase().normalize('NFKC').match(/[\p{L}\p{N}+#]{3,}/gu) || []).filter(t => !STOP.has(t) && !/^\d+$/.test(t));
const stem = t => t.replace(/(ing|ed|es|s)$/, '');

/** Lines of the posting that state requirements, tagged required or preferred. */
export function requirementLines(jd) {
  const lines = sectionWeights(cleanJD(jd));
  const pick = l => l.line.trim().replace(/^[-•*·▪●–]\s*/, '');
  const isHeading = t => /^(requirements?|qualifications?|what you('|’)ll need|must[- ]have|essential|you have|skills? (and|&) experience|nice to have|preferred|desirable|bonus|good to have)\b.{0,20}:?$/i.test(t);
  let out = lines.filter(l => l.weight === 2 || l.weight === 1.2).map(l => ({ text: pick(l), kind: l.weight === 1.2 || /\b(preferred|desirable|nice to have|bonus)\b/i.test(l.line) ? 'preferred' : 'required' }));
  if (!out.length) out = lines.filter(l => /\b(must|required|mandatory|\d+\+?\s*years|proficien\w+|certif\w+|degree)\b/i.test(l.line)).map(l => ({ text: pick(l), kind: /\b(preferred|desirable|nice to have|bonus)\b/i.test(l.line) ? 'preferred' : 'required' }));
  return out.filter(r => r.text.length >= 12 && r.text.length <= 320 && !isHeading(r.text));
}

const month = s => { const m = /^(\d{4})-(\d{2})/.exec(String(s || '')); return m ? +m[1] * 12 + (+m[2] - 1) : null; };
/** Years of employment in the CV, overlapping roles counted once; side projects excluded. */
export function cvYears(cv, now = new Date()) {
  const nowM = now.getUTCFullYear() * 12 + now.getUTCMonth();
  const spans = (cv?.experience || []).filter(r => !isProject(r)).map(r => [month(r.start), r.end ? month(r.end) : nowM]).filter(([a, b]) => a != null && b != null && b >= a).sort((x, y) => x[0] - y[0]);
  let total = 0, cur = null;
  for (const [a, b] of spans) { if (!cur || a > cur[1]) { if (cur) total += cur[1] - cur[0] + 1; cur = [a, b]; } else cur[1] = Math.max(cur[1], b); }
  if (cur) total += cur[1] - cur[0] + 1;
  return Math.floor(total / 12 * 10) / 10;
}

function evidenceUnits(cv) {
  const units = [];
  for (const r of cv?.experience || []) {
    const label = `${r.title} · ${r.employer}`;
    units.push({ id: r.id, kind: 'context', label, text: [r.title, r.industry, r.context].filter(Boolean).join(' ') });
    for (const b of r.bullets || []) if (!b.placeholder) units.push({ id: b.id, kind: 'bullet', label, text: [b.text, ...(b.keywords || [])].join(' ') });
  }
  for (const s of cv?.summary_variants || []) units.push({ id: s.id, kind: 'summary', label: 'Summary', text: s.text });
  for (const c of cv?.competencies || []) units.push({ id: c.id, kind: 'competency', label: 'Competency', text: [c.label, ...(c.aliases || [])].join(' ') });
  for (const g of cv?.skills?.groups || []) units.push({ id: 'skills:' + g.label, kind: 'skills', label: g.label, text: (g.items || []).join(' ') });
  for (const c of cv?.certifications || []) units.push({ id: 'cert:' + c.name, kind: 'credential', label: 'Certification', text: [c.name, c.issuer].join(' ') });
  for (const e of cv?.education || []) units.push({ id: 'edu:' + (e.degree || e.institution), kind: 'credential', label: 'Education', text: [e.degree, e.field, e.institution].filter(Boolean).join(' ') });
  const ctx = cv?.tailoring_context;
  if (ctx?.professional_context) units.push({ id: 'context:professional', kind: 'context', label: 'Tailoring context', text: ctx.professional_context });
  for (const c of ctx?.certifications || []) units.push({ id: 'cert:' + (c.name || c), kind: 'credential', label: 'Certification', text: String(c.name || c) });
  return units.map((u, i) => ({ ...u, id: u.id && !/undefined$/.test(u.id) ? u.id : 'unit:' + i, stems: new Set(tokens(u.text).map(stem)) }));
}

/**
 * @param model optional render model of the CV version being sent; evidence missing from it is flagged.
 * @returns {{ items: object[], summary: { required, requiredMet, requiredPartial, preferred, preferredMet, meetsAllBasic, years } }}
 */
export function qualificationCheck(jd, cv, { model = null, now = new Date() } = {}) {
  const units = evidenceUnits(cv);
  const all = new Set(units.flatMap(u => [...u.stems]));
  const years = cvYears(cv, now);
  const visible = model ? JSON.stringify(model).toLowerCase() : null;
  const items = requirementLines(jd).map(req => {
    const terms = [...new Set(tokens(req.text).map(stem))];
    const matched = terms.filter(t => all.has(t)), missing = terms.filter(t => !all.has(t));
    const coverage = terms.length ? matched.length / terms.length : 0;
    let best = null, bestScore = 0;
    for (const u of units) { const s = terms.filter(t => u.stems.has(t)).length + (u.kind === 'bullet' ? 0.5 : 0); if (s > bestScore) { bestScore = s; best = u; } }
    if (best && bestScore < 1.5) best = null;
    const ym = /(\d{1,2})\s*\+?\s*(?:-|to|–)?\s*(?:\d{1,2}\s*)?years?/i.exec(req.text);
    const yearsNeed = ym ? +ym[1] : null;
    const credential = CREDENTIAL.test(req.text);
    const GENERIC = new Set(['certif', 'certification', 'certificat', 'certified', 'degree', 'equivalent', 'relevant', 'professional', 'recognised', 'recognized', 'preferably', 'valid'].map(stem));
    const specific = terms.filter(t => !GENERIC.has(t));
    const anyOf = /\bor\b/i.test(req.text);
    const credentialMet = credential && units.some(u => u.kind === 'credential' && (!specific.length || (anyOf ? specific.some(t => u.stems.has(t) && CREDENTIAL.test(t)) || specific.every(t => u.stems.has(t)) : specific.every(t => u.stems.has(t)))));
    const higherDegree = /\b(bachelor|degree)\b/i.test(req.text) && (cv?.education || []).find(e => /\b(b\.?sc|b\.?a|bachelor|m\.?sc|m\.?a|master|mba|ph\.?d|doctor)/i.test(e.degree || ''));
    let status = coverage >= 0.6 ? 'met' : coverage >= 0.3 ? 'partial' : 'missing';
    const notes = [];
    if (yearsNeed != null) { if (years >= yearsNeed) notes.push(`Needs ${yearsNeed}+ years; your CV shows about ${years}.`); else { status = coverage >= 0.3 ? 'partial' : 'missing'; notes.push(`Needs ${yearsNeed}+ years; your CV shows about ${years}.`); } }
    if (credential && !credentialMet && higherDegree) { status = 'partial'; notes.push(`You hold ${higherDegree.degree}; check the subject matches what they ask for.`); }
    else if (credential && !credentialMet && /\b(pmp|prince2|psm|csm|itil|cissp|certified|certification|degree|bachelor|master|mba|phd)\b/i.test(req.text)) { status = 'missing'; notes.push('Credential not in your CV. Only list it if you hold it; tailoring can never add one.'); }
    const inVersion = best && visible ? visible.includes(String(best.text).toLowerCase().slice(0, 40)) || best.kind !== 'bullet' : null;
    if (best && inVersion === false && status !== 'missing') notes.push('Your evidence is in the Master CV but left out of this CV version.');
    return { ...req, status, coverage, matched, missing, evidence: best ? { id: best.id, kind: best.kind, label: best.label, text: best.text } : null, inVersion, yearsNeed, notes };
  });
  const req = items.filter(i => i.kind === 'required'), pref = items.filter(i => i.kind === 'preferred');
  return { items, summary: { required: req.length, requiredMet: req.filter(i => i.status === 'met').length, requiredPartial: req.filter(i => i.status === 'partial').length, preferred: pref.length, preferredMet: pref.filter(i => i.status === 'met').length, meetsAllBasic: req.length > 0 && req.every(i => i.status === 'met'), years } };
}
