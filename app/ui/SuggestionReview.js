/** Per-change review of a tailored draft: accept, edit or reject each suggestion, with its provenance shown. */
import { useState } from 'preact/hooks';
import { html, Chip, Note, toast } from './components.js';
import { reviewState, checkEdit, defendQuestions } from '../guardrails/suggestions.js';
import { saveReviewDecision } from './store.js';

const TIER = { supported: ['good', 'From your CV'], verify: ['stretch', 'Check this'], new_claim: ['bad', 'New detail — your call'] };
const STATUS = { accepted: 'Accepted', edited: 'Edited by you', rejected: 'Rejected' };

function Diff({ parts }) {
  return html`<div style="line-height:1.6">${parts.map((d, i) => d.type === 'added' ? html`<mark key=${i} class="diff-add">${d.text}</mark>` : d.type === 'removed' ? html`<span key=${i} class="muted" style="text-decoration:line-through;margin:0 2px">${d.text}</span>` : html`<span key=${i}>${d.text}</span>`)}</div>`;
}

function Card({ item, decision, run, cv, settings, job, onSaved }) {
  const [editing, setEditing] = useState(false);
  const [text, setText] = useState(decision?.text || item.proposed);
  const [sure, setSure] = useState(false);
  const [busy, setBusy] = useState(false);
  const live = editing ? checkEdit(item, text, cv) : [];
  const save = async d => {
    setBusy(true);
    try { await saveReviewDecision({ run, job, cv, settings, itemId: item.id, decision: d }); setEditing(false); await onSaved(); }
    catch (e) { toast(e.message, 'bad'); } finally { setBusy(false); }
  };
  const [kind, label] = TIER[item.tier];
  return html`<div class=${'suggestion ' + item.tier + (decision ? ' decided' : '')}>
    <div class="suggestion-head"><${Chip} kind=${kind}>${label}<//> <span class="small muted">${item.label}</span>${decision ? html` <${Chip} kind=${decision.status === 'rejected' ? '' : 'info'}>${STATUS[decision.status]}<//>` : null}</div>
    ${decision?.status === 'edited' ? html`<div>${decision.text}</div>` : decision?.status === 'rejected' ? html`<div class="muted small">${item.kind === 'skill' ? `"${item.proposed}" left out.` : 'Your original wording is used.'}</div>` : item.kind === 'skill' ? html`<div><mark class="diff-add">${item.proposed}</mark></div>` : html`<${Diff} parts=${item.diff} />`}
    ${item.reason && !decision ? html`<div class="small muted">Why: ${item.reason}</div>` : null}
    ${!decision && (item.flags.length || item.questions.length) ? html`<ul class="small flags">${item.flags.map(f => html`<li class=${f.level === 'claim' || f.level === 'forbidden' ? 'bad-ink' : f.level === 'style' ? 'muted' : ''}>${f.text}</li>`)}${item.questions.map(q => html`<li><b>Answer before accepting:</b> ${q}</li>`)}</ul>` : null}
    ${editing ? html`<div class="stack" style="gap:6px">
        <textarea value=${text} onInput=${e => setText(e.target.value)} style="min-height:80px" aria-label="Edit suggestion"></textarea>
        ${live.length ? html`<ul class="small flags">${live.map(f => html`<li class=${f.level === 'claim' || f.level === 'forbidden' ? 'bad-ink' : ''}>${f.text}</li>`)}</ul>` : html`<div class="small muted">Nothing new compared with your CV.</div>`}
        ${live.some(f => f.level === 'claim') ? html`<label class="small"><input type="checkbox" checked=${sure} onChange=${e => setSure(e.target.checked)} /> These figures are true and I can explain them in an interview</label>` : null}
        <div class="actions"><button class="btn primary sm" disabled=${busy || !text.trim() || live.some(f => f.level === 'forbidden') || (live.some(f => f.level === 'claim') && !sure)} onClick=${() => save({ status: 'edited', text: text.trim() })}>Save my version</button><button class="btn ghost sm" onClick=${() => setEditing(false)}>Cancel</button></div>
      </div>`
    : decision ? html`<div class="actions"><button class="btn ghost sm" disabled=${busy} onClick=${() => save(null)}>Undo</button>${item.kind !== 'skill' ? html`<button class="btn ghost sm" onClick=${() => setEditing(true)}>Edit</button>` : null}</div>`
    : html`<div class="stack" style="gap:6px">
        ${item.tier === 'new_claim' && !item.flags.some(f => f.level === 'forbidden') ? html`<label class="small"><input type="checkbox" checked=${sure} onChange=${e => setSure(e.target.checked)} /> This is true and I can explain it in an interview</label>` : null}
        <div class="actions">
          ${item.flags.some(f => f.level === 'forbidden') ? null : html`<button class="btn sm" disabled=${busy || (item.tier === 'new_claim' && !sure)} onClick=${() => save({ status: 'accepted' })}>Accept</button>`}
          ${item.kind !== 'skill' ? html`<button class="btn ghost sm" onClick=${() => { setText(item.proposed); setEditing(true); }}>Edit</button>` : null}
          <button class="btn ghost sm" disabled=${busy} onClick=${() => save({ status: 'rejected' })}>${item.kind === 'skill' ? 'Leave out' : 'Keep my original'}</button>
        </div></div>`}
  </div>`;
}

export function SuggestionReview({ run, cv, settings, job, onSaved }) {
  const st = reviewState(run, cv);
  const [showAll, setShowAll] = useState(false);
  const [busy, setBusy] = useState(false);
  if (!st.items.length) return null;
  const pending = [...st.pendingClaims, ...st.pendingVerify];
  const list = showAll ? st.items : st.items.filter(i => i.tier !== 'supported');
  const acceptVerify = async () => {
    if (!confirm(`Accept ${st.pendingVerify.length} "check this" suggestion${st.pendingVerify.length === 1 ? '' : 's'} as true? New details stay for you to decide one by one.`)) return;
    setBusy(true);
    try { let r = run; for (const item of st.pendingVerify) r = await saveReviewDecision({ run: r, job, cv, settings, itemId: item.id, decision: { status: 'accepted' } }); await onSaved(); }
    catch (e) { toast(e.message, 'bad'); } finally { setBusy(false); }
  };
  return html`<div class="panel"><div class="head"><h2>Review suggestions</h2><span class="small muted">${st.counts.supported} from your CV · ${st.counts.verify} to check · ${st.counts.new_claim} new detail${st.counts.new_claim === 1 ? '' : 's'}</span></div><div class="body stack">
    ${pending.length ? html`<${Note} kind=${st.pendingClaims.length ? 'warn' : 'info'}>${st.pendingClaims.length ? html`<b>${st.pendingClaims.length} new detail${st.pendingClaims.length === 1 ? '' : 's'} need${st.pendingClaims.length === 1 ? 's' : ''} your decision before export.</b> ` : null}Accept what is true, edit it into your own words or numbers, or keep your original. Nothing here changes your Master CV.<//>` : html`<${Note} kind="good">Every suggestion that needed a decision has one. Your choices apply to this job's CV only.<//>`}
    <div class="actions">
      <button class="btn ghost sm" onClick=${() => setShowAll(v => !v)}>${showAll ? 'Show only items to check' : `Show all ${st.items.length} changes`}</button>
      ${st.pendingVerify.length > 1 ? html`<button class="btn ghost sm" disabled=${busy} onClick=${acceptVerify}>Accept all ${st.pendingVerify.length} "check this" items</button>` : null}
    </div>
    ${list.length ? list.map(item => html`<${Card} key=${item.id + (st.decisions[item.id]?.at || '')} item=${item} decision=${st.decisions[item.id]} run=${run} cv=${cv} settings=${settings} job=${job} onSaved=${onSaved} />`) : html`<p class="small muted">All ${st.items.length} changes are rewordings of your own CV text.</p>`}
    <${Defend} run=${run} cv=${cv} />
  </div></div>`;
}

function Defend({ run, cv }) {
  const list = defendQuestions(run, cv);
  if (!list.length) return null;
  return html`<details class="defend"><summary><b>Defend your CV</b> <span class="small muted">· ${list.length} change${list.length === 1 ? '' : 's'} an interviewer may probe</span></summary>
    <div class="stack small" style="margin-top:8px">
      <p class="muted">Interviewers increasingly test CV claims face to face. If you cannot answer one of these comfortably, edit or remove that change.</p>
      ${list.map(d => html`<div key=${d.id}><div><b>${d.label}</b>${d.decided ? '' : html` <span class="muted">(not decided yet)</span>`}</div><div class="muted">${d.text}</div><ul style="margin:4px 0 0;padding-left:18px">${d.questions.map(q => html`<li>${q}</li>`)}</ul></div>`)}
    </div></details>`;
}
