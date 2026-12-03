/**
 * Follow-up cadence after applying: one nudge after ~5 business days, a second ~2 weeks later, then stop.
 * Business days skip Saturday and Sunday (the UAE weekend since 2022). Pure functions; caller persists events.
 */
import { ulid, nowIso } from '../ids.js';

export const FOLLOW_UP_DEFAULTS = { followUpBusinessDays: 5, secondFollowUpBusinessDays: 10, maxFollowUps: 2 };

export function addBusinessDays(iso, days) {
  const d = new Date(iso);
  let left = Math.max(0, Math.round(days));
  while (left > 0) { d.setUTCDate(d.getUTCDate() + 1); const wd = d.getUTCDay(); if (wd !== 0 && wd !== 6) left--; }
  return d.toISOString();
}

const forJob = (events, jobId) => (events || []).filter(e => e.jobId === jobId);

/**
 * Where a job is in the follow-up cadence.
 * state: 'inactive' (not waiting on a reply) | 'waiting' | 'due' | 'done' (stop chasing) | 'unknown'
 */
export function followUpPlan(job, events, settings = {}, now = Date.now()) {
  if (!job || job.status !== 'applied') return { state: 'inactive' };
  const cfg = { ...FOLLOW_UP_DEFAULTS, ...Object.fromEntries(Object.entries(settings).filter(([k, v]) => k in FOLLOW_UP_DEFAULTS && Number(v) > 0)) };
  const mine = forJob(events, job.id);
  const appliedEv = mine.filter(e => e.kind === 'status_change' && e.toStatus === 'applied').sort((a, b) => b.at.localeCompare(a.at))[0];
  const appliedAt = appliedEv?.at || job.appliedAt || null;
  const sent = mine.filter(e => e.kind === 'follow_up_sent' && (!appliedAt || e.at >= appliedAt)).sort((a, b) => a.at.localeCompare(b.at));
  if (sent.length >= cfg.maxFollowUps) return { state: 'done', sent: sent.length, appliedAt, lastSentAt: sent.at(-1).at };
  const legacyDue = mine.filter(e => e.kind === 'follow_up_due').sort((a, b) => b.at.localeCompare(a.at))[0];
  const dueAt = sent.length ? addBusinessDays(sent.at(-1).at, cfg.secondFollowUpBusinessDays)
    : appliedAt ? addBusinessDays(appliedAt, cfg.followUpBusinessDays) : legacyDue?.at || null;
  if (!dueAt) return { state: 'unknown', sent: sent.length };
  return { state: Date.parse(dueAt) <= now ? 'due' : 'waiting', attempt: sent.length + 1, dueAt, sent: sent.length, appliedAt, lastSentAt: sent.at(-1)?.at || null };
}

export function dueFollowUps(jobs, events, settings = {}, now = Date.now()) {
  return jobs.filter(j => !j.archived).map(job => ({ job, plan: followUpPlan(job, events, settings, now) }))
    .filter(x => x.plan.state === 'due').sort((a, b) => a.plan.dueAt.localeCompare(b.plan.dueAt));
}

export function followUpSentEvent(job, { attempt = 1, note = '', contactId = '' } = {}) {
  return { id: ulid(), jobId: job.id, at: nowIso(), kind: 'follow_up_sent', fromStatus: null, toStatus: null, payload: { attempt, ...(note ? { note } : {}), ...(contactId ? { contactId } : {}) } };
}
export function outreachSentEvent(job, { contact = null, kind = '', note = '' } = {}) {
  return { id: ulid(), jobId: job.id, at: nowIso(), kind: 'outreach_sent', fromStatus: null, toStatus: null, payload: { kind, ...(contact ? { contactId: contact.id, contactName: contact.name } : {}), ...(note ? { note } : {}) } };
}
