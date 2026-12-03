/** How each application reached the employer, and which channels turn into interviews. */
export const CHANNELS = [
  { id: 'career_site', label: 'Company careers site' },
  { id: 'job_board', label: 'Job board (Bayt, GulfTalent, Indeed…)' },
  { id: 'linkedin_apply', label: 'LinkedIn Apply / Easy Apply' },
  { id: 'referral', label: 'Referral or warm introduction' },
  { id: 'direct_outreach', label: 'Direct message to hiring manager' },
  { id: 'agency', label: 'Recruitment agency' },
  { id: 'recruiter_inbound', label: 'Recruiter approached me' },
  { id: 'other', label: 'Other' },
];
export const CHANNEL_LABELS = { ...Object.fromEntries(CHANNELS.map(c => [c.id, c.label])), untagged: 'Not tagged yet' };
export const MIN_SAMPLE = 5;

const APPLIED = ['applied', 'screening', 'interviewing', 'offer', 'closed_won', 'closed_lost', 'withdrawn'];
const RESPONDED = ['screening', 'interviewing', 'offer', 'closed_won'];
const INTERVIEWED = ['interviewing', 'offer', 'closed_won'];

/**
 * Per-channel funnel from the user's own pipeline. A job counts as having reached a stage if it
 * is there now or its event log shows it got there (so later rejections still count as responses).
 */
export function channelStats(jobs, events) {
  const reachedBy = new Map();
  for (const e of events || []) if (e.kind === 'status_change' && e.toStatus) { const s = reachedBy.get(e.jobId) || new Set(); s.add(e.toStatus); reachedBy.set(e.jobId, s); }
  const reached = (job, set) => set.includes(job.status) || [...(reachedBy.get(job.id) || [])].some(s => set.includes(s));
  const rows = new Map();
  for (const job of jobs || []) {
    if (!reached(job, APPLIED)) continue;
    const id = CHANNEL_LABELS[job.channel] && job.channel !== 'untagged' ? job.channel : 'untagged';
    const r = rows.get(id) || { channel: id, label: CHANNEL_LABELS[id], applied: 0, responses: 0, interviews: 0 };
    r.applied++; if (reached(job, RESPONDED)) r.responses++; if (reached(job, INTERVIEWED)) r.interviews++;
    rows.set(id, r);
  }
  const list = [...rows.values()].map(r => ({ ...r, responseRate: r.responses / r.applied, interviewRate: r.interviews / r.applied, lowSample: r.applied < MIN_SAMPLE }));
  list.sort((a, b) => (a.channel === 'untagged') - (b.channel === 'untagged') || b.interviewRate - a.interviewRate || b.applied - a.applied);
  return { rows: list, totalApplied: list.reduce((n, r) => n + r.applied, 0), untagged: rows.get('untagged')?.applied || 0 };
}
