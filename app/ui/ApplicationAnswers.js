/** Your standard knockout-question answers, matched to this job's screening lines and checked against your CV. */
import { useState, useEffect } from 'preact/hooks';
import { html, Note, Field, toast, copyText } from './components.js';
import { db } from './store.js';
import { ANSWER_FIELDS, prefillFromCv, answerConflicts, answersForJob } from '../schemas/applicationAnswers.js';

export function ApplicationAnswers({ cv, screening }) {
  const [answers, setAnswers] = useState(null);
  const [editing, setEditing] = useState(false);
  useEffect(() => { db.getMeta('applicationAnswers', {}).then(saved => setAnswers(prefillFromCv(cv, saved))); }, [cv]);
  if (!answers) return null;
  const relevant = answersForJob(screening, answers);
  const conflicts = answerConflicts(answers, cv);
  const save = async () => { await db.setMeta('applicationAnswers', answers); setEditing(false); toast('Answers saved on this device'); };
  const copyAll = async list => { if (await copyText(list.filter(f => f.value).map(f => `${f.label}: ${f.value}`).join('\n'))) toast('Answers copied'); };
  return html`<div class="panel"><div class="head"><h2>Your application answers</h2><button class="btn ghost sm" onClick=${() => setEditing(e => !e)}>${editing ? 'Close' : 'Edit answers'}</button></div><div class="body stack small">
    <p class="muted">Many application forms filter automatically on these questions before anyone reads your CV. Keep one truthful set and give the same answers everywhere.</p>
    ${conflicts.length ? html`<${Note} kind="warn"><b>Check for contradictions:</b><ul>${conflicts.map(c => html`<li>${c}</li>`)}</ul><//>` : null}
    ${relevant.length ? html`<div><b>This job is likely to ask:</b><ul>${relevant.map(f => html`<li>${f.label}: ${f.value ? html`<b>${f.value}</b>` : html`<span class="bad-ink">no answer saved yet</span>`}</li>`)}</ul>
      <button class="btn sm" disabled=${!relevant.some(f => f.value)} onClick=${() => copyAll(relevant)}>Copy these answers</button></div>` : html`<p class="muted">No knockout-style questions detected in this posting. Check the application form itself.</p>`}
    ${editing ? html`<div class="stack">${ANSWER_FIELDS.map(f => html`<${Field} key=${f.id} label=${f.label} hint=${f.hint}><input value=${answers[f.id] || ''} onInput=${e => setAnswers(a => ({ ...a, [f.id]: e.target.value }))} /><//>`)}
      <div><button class="btn primary sm" onClick=${save}>Save answers</button></div></div>` : null}
  </div></div>`;
}
