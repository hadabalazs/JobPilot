/**
 * Turns a tailoring result into reviewable suggestions, one per change, each labelled by provenance:
 *   supported  — reworded from your own source text; nothing new
 *   verify     — new wording, a name or skill your CV does not mention; confirm it is true
 *   new_claim  — adds a new fact such as a number; you must accept, edit or reject it yourself
 * Decisions are stored on the run and applied to a copy of the original AI result, so every choice is reversible.
 */
import { indexCV } from '../schemas/cv_master.js';
import { extractNumbers, properNouns, bulletAllowedNumbers, nounChecker } from './traceability.js';
import { diffWords } from '../render/diff.js';
import { evaluate } from './report.js';

const NEW_WORDING_RATIO = 0.6;
/** Stock phrases recruiters read as template or AI text. Flagged as style notes, never blocking. */
export const GENERIC_PHRASES = ['results-driven', 'results driven', 'spearheaded', 'leveraged', 'leveraging', 'synergy', 'synergies', 'dynamic', 'passionate', 'proven track record', 'cutting-edge', 'seamlessly', 'robust', 'go-getter', 'detail-oriented', 'team player', 'best-in-class', 'world-class', 'thought leader', 'game-changer', 'fast-paced', 'orchestrated', 'pivotal role', 'instrumental in', 'utilized', 'utilised'];
/** Credentials and degrees: never addable by tailoring, even with confirmation — add real ones to the Master CV instead. */
const CREDENTIAL_RX = /\b(PMP|PRINCE2|PSM(?:\s?I{1,3})?|CSM|PMI[- ]ACP|ITIL(?:\s?v?4)?|CISSP|SAFe\s(?:Agilist|SPC|POPM|RTE|Practitioner)|(?:AWS|Azure|Google Cloud)\s+Certified[\w\s-]{0,30}|MBA|MSc|BSc|Bachelor(?:'s)?\s+(?:degree|of\s+\w+)|Master(?:'s)?\s+(?:degree|of\s+\w+)|Ph\.?D)\b/g;
export function newCredentials(text, cv) {
  const cvText = JSON.stringify({ c: cv?.certifications, e: cv?.education, t: cv?.tailoring_context?.certifications }).toLowerCase();
  return [...new Set(String(text || '').match(CREDENTIAL_RX) || [])].filter(c => !cvText.includes(c.toLowerCase().trim()));
}
const PLACEHOLDER_RX = /\[[^\]]{1,40}\]|\{\{?[^}]{1,40}\}?\}|\bX{2,}\b|\bTBD\b|\bN\/A\b|<[^>]{1,30}>/;
export function genericPhrases(text) { const l = String(text || '').toLowerCase(); return GENERIC_PHRASES.filter(p => new RegExp(`(^|[^a-z-])${p.replace(/[-]/g, '[- ]?')}([^a-z-]|$)`).test(l)); }
const words = s => String(s || '').toLowerCase().match(/[a-z0-9]+/g) || [];
function newWordingRatio(before, after) {
  const src = new Set(words(before)), out = words(after);
  return out.length ? out.filter(w => !src.has(w)).length / out.length : 0;
}
/** "Verify: …" questions the AI attached to its reason, so the user knows exactly what to check. */
export function verifyQuestions(reason) {
  return String(reason || '').split(/(?:^|\s)(?=verify:)/i).filter(x => /^verify:/i.test(x.trim())).map(x => x.trim().replace(/^verify:\s*/i, '').trim()).filter(Boolean);
}
function flagsFor(text, allowedNumbers, knownNoun, original, enhance, cv) {
  const flags = [];
  const creds = newCredentials(text, cv).filter(c => !String(original || '').toLowerCase().includes(c.toLowerCase()));
  if (creds.length) flags.push({ level: 'forbidden', text: `Adds a credential your CV does not list: ${creds.join(', ')}. Tailoring can never add degrees or certifications; add real ones to your Master CV.` });
  const newNums = [...extractNumbers(text)].filter(n => !allowedNumbers.has(n));
  if (newNums.length) flags.push({ level: 'claim', text: `New number${newNums.length > 1 ? 's' : ''} not in your CV: ${newNums.join(', ')}` });
  const nouns = [...properNouns(text)].filter(pn => !knownNoun(pn));
  if (nouns.length) flags.push({ level: 'verify', text: `Mentions ${nouns.map(n => `"${n}"`).join(', ')}, which your CV does not` });
  if (PLACEHOLDER_RX.test(text)) flags.push({ level: 'claim', text: `Placeholder left in: "${String(text).match(PLACEHOLDER_RX)[0]}"` });
  const generic = genericPhrases(text).filter(p => !genericPhrases(original).includes(p));
  if (generic.length) flags.push({ level: 'style', text: `Stock phrasing: ${generic.join(', ')}. Plain, specific verbs read as more credible.` });
  const ratio = newWordingRatio(original, text);
  if (enhance && ratio >= NEW_WORDING_RATIO) flags.push({ level: 'verify', text: `${Math.round(ratio * 100)}% new wording: check it still describes what you did` });
  return { flags, ratio };
}
const tierOf = flags => (flags.some(f => f.level === 'claim' || f.level === 'forbidden') ? 'new_claim' : flags.some(f => f.level === 'verify') ? 'verify' : 'supported');

/** @returns {Array<{id, kind, targetId, label, original, proposed, reason, questions, flags, tier, diff}>} */
export function reviewItems(result, cv) {
  const idx = indexCV(cv);
  const enhance = result?.tailoringMode === 'enhance';
  const knownNoun = nounChecker(cv);
  const items = [];
  for (const w of result?.rewrites || []) {
    const src = idx.bullets.get(w.bullet_id);
    if (!src) continue;
    const role = idx.roles.get(src.roleId);
    const { flags } = flagsFor(w.text, bulletAllowedNumbers(src, idx), knownNoun, src.text, enhance, cv);
    items.push({ id: 'bullet:' + w.bullet_id, kind: 'bullet', targetId: w.bullet_id, label: role ? `${role.title} · ${role.employer}` : w.bullet_id, original: src.text, proposed: w.text, reason: w.reason || '', questions: verifyQuestions(w.reason), flags, tier: tierOf(flags), diff: diffWords(src.text, w.text) });
  }
  const sel = result?.selection || {};
  if (sel.summary_override) {
    const base = idx.summaries.get(sel.summary_variant_id) || [...idx.summaries.values()][0];
    const allText = [...idx.summaries.values()].map(s => s.text).join(' ') + ' ' + [...idx.bullets.values()].map(b => b.text).join(' ');
    const { flags } = flagsFor(sel.summary_override, extractNumbers(allText), knownNoun, allText, enhance, cv);
    items.push({ id: 'summary', kind: 'summary', targetId: null, label: 'Profile summary', original: base?.text || '', proposed: sel.summary_override, reason: '', questions: [], flags, tier: tierOf(flags), diff: diffWords(base?.text || '', sel.summary_override) });
  }
  const cvSkills = new Set((cv.skills?.groups || []).flatMap(g => (g.items || []).map(i => String(i).toLowerCase().trim())));
  for (const sk of sel.skills_selected || []) {
    if (cvSkills.has(String(sk).toLowerCase().trim())) continue;
    const cred = newCredentials(sk, cv);
    const flags = cred.length ? [{ level: 'forbidden', text: `"${sk}" is a credential your CV does not list. Tailoring can never add it.` }] : [{ level: 'verify', text: 'Not in your Master CV skills' }];
    items.push({ id: 'skill:' + String(sk).toLowerCase().trim(), kind: 'skill', targetId: sk, label: 'Skills', original: '', proposed: sk, reason: '', questions: [], flags, tier: tierOf(flags), diff: [{ type: 'added', text: sk }] });
  }
  return items;
}

/**
 * Apply accept / edit / reject decisions to the original AI result.
 * Accepted and edited items are recorded in result.user_confirmed so the guardrails treat them as your own statements.
 */
export function applyDecisions(original, decisions = {}) {
  const result = structuredClone(original);
  const confirmed = { bullets: [], summary: false, skills: [] };
  result.rewrites = (result.rewrites || []).flatMap(w => {
    const d = decisions['bullet:' + w.bullet_id];
    if (d?.status === 'rejected') return [];
    if (d?.status === 'edited') { confirmed.bullets.push(w.bullet_id); return [{ ...w, text: d.text, reason: `Edited by you. ${w.reason || ''}`.trim() }]; }
    if (d?.status === 'accepted') confirmed.bullets.push(w.bullet_id);
    return [w];
  });
  const sel = result.selection || (result.selection = {});
  const sd = decisions.summary;
  if (sel.summary_override && sd) {
    if (sd.status === 'rejected') sel.summary_override = null;
    else { if (sd.status === 'edited') sel.summary_override = sd.text; confirmed.summary = true; }
  }
  if (Array.isArray(sel.skills_selected)) {
    sel.skills_selected = sel.skills_selected.filter(sk => decisions['skill:' + String(sk).toLowerCase().trim()]?.status !== 'rejected');
    confirmed.skills = sel.skills_selected.filter(sk => ['accepted', 'edited'].includes(decisions['skill:' + String(sk).toLowerCase().trim()]?.status));
  }
  result.user_confirmed = confirmed;
  return result;
}

/** Live check of the user's own edit: returns flags for the edited text against the original source. */
export function checkEdit(item, text, cv) {
  const idx = indexCV(cv);
  if (item.kind === 'bullet') { const src = idx.bullets.get(item.targetId); return src ? flagsFor(text, bulletAllowedNumbers(src, idx), nounChecker(cv), src.text, true, cv).flags : []; }
  if (item.kind === 'summary') { const all = [...idx.summaries.values()].map(s => s.text).join(' ') + ' ' + [...idx.bullets.values()].map(b => b.text).join(' '); return flagsFor(text, extractNumbers(all), nounChecker(cv), all, true, cv).flags; }
  return [];
}

/**
 * Review state of a run. Export needs: no hard failures (or an explicit override), and a decision on every
 * new_claim item. verify items can be confirmed together; supported items need nothing.
 */
export function reviewState(run, cv) {
  const original = run.originalResult || run.result;
  const decisions = run.decisions || {};
  const items = reviewItems(original, cv);
  const pending = items.filter(i => i.tier !== 'supported' && !decisions[i.id]);
  return {
    items, decisions,
    pendingClaims: pending.filter(i => i.tier === 'new_claim'),
    pendingVerify: pending.filter(i => i.tier === 'verify'),
    counts: { supported: items.filter(i => i.tier === 'supported').length, verify: items.filter(i => i.tier === 'verify').length, new_claim: items.filter(i => i.tier === 'new_claim').length },
  };
}

/**
 * "Defend your CV": likely interview questions for every change that went beyond rewording your own text.
 * Deterministic, so it works without an AI provider.
 */
export function defendQuestions(run, cv) {
  const st = reviewState(run, cv);
  const out = [];
  for (const item of st.items) {
    const d = st.decisions[item.id];
    if (item.tier === 'supported' || d?.status === 'rejected') continue;
    const text = d?.status === 'edited' ? d.text : item.proposed;
    const qs = [];
    for (const f of item.flags) {
      const nums = f.level === 'claim' && f.text.startsWith('New number') ? f.text.split(': ')[1] : '';
      if (nums) qs.push(`How did you measure ${nums}? What was the starting point, and what did you personally change?`);
    }
    const nouns = item.flags.filter(f => f.text.startsWith('Mentions')).map(f => (f.text.match(/"([^"]+)"/g) || []).map(x => x.slice(1, -1))).flat();
    for (const n of nouns) qs.push(`Tell me about a time you used ${n}. What did you use it for, and what would you do differently?`);
    if (item.kind === 'skill') qs.push(`Where have you applied ${item.proposed}, and how recently?`);
    if (!qs.length) qs.push(`Walk me through this: "${text.length > 140 ? text.slice(0, 137) + '…' : text}". What was your part, and what was the result?`);
    out.push({ id: item.id, label: item.label, text, decided: !!d, questions: [...item.questions.map(q => `Your answer to: ${q}`), ...qs] });
  }
  return out;
}

/** Recompute the effective result and report after a decision. Pure: the caller saves the returned run. */
export function decide(run, cv, settings, itemId, decision) {
  const originalResult = run.originalResult || run.result;
  const item = reviewItems(originalResult, cv).find(i => i.id === itemId);
  if (decision?.status === 'accepted' && item?.flags.some(f => f.level === 'forbidden')) throw new Error('A credential cannot be added by tailoring. Edit it out or keep your original.');
  if (decision?.status === 'edited' && item && checkEdit(item, decision.text, cv).some(f => f.level === 'forbidden')) throw new Error('Your edit adds a credential your Master CV does not list. Add real credentials to the Master CV first.');
  const decisions = { ...(run.decisions || {}) };
  if (decision) decisions[itemId] = { ...decision, at: new Date().toISOString() }; else delete decisions[itemId];
  const result = applyDecisions(originalResult, decisions);
  const report = evaluate(result, cv, settings);
  return { ...run, originalResult, decisions, result, report, fitScore: null };
}
