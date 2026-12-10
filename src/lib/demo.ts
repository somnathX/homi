// Demo memory shown until the helper has finished its first refresh. Times are relative to now so the countdown looks real.
import type { Memory, Item, Tone } from './homi';

export function demoMemory(): Memory {
  const at = (min: number) => new Date(Date.now() + min * 60_000);
  return {
    live: false,
    jobs: {},
    chat: [],
    sourceAt: { slack: at(-39), gmail: at(-39), calendar: at(-39), notion: at(-39), drive: at(-39), linear: at(-39), teams: at(-39) },
    meetingNotes: {},
    meetingPrep: {
      c1: { at: new Date().toISOString(), purpose: 'Daily engineering standup; v2.3 release status is the main topic today.', your_role: 'Attending; Ahmed will ask you for the go/no-go (inferred from his Slack message).',
        outcome: 'Give a clear go/no-go on v2.3 so the 15:00 window can be booked.',
        context: ['QA passed overnight; one known minor bug (export button alignment).', 'The deploy window is 15:00 today; rollback plan not written down yet.'],
        decided: ['Ship with the known export bug (agreed in #releases, Ahmed and Lina).'], open: ['Who watches the deploy at 15:00?'],
        tell: ['Your go/no-go on v2.3 and any condition (e.g. rollback owner).'], ask: ['Is the rollback plan tested?', 'Who is on call for the release window?'],
        gather: ['Skim the v2.3 release notes Ahmed shared in #releases.'], risks: ['Release clashes with the Q1 budget review if it slips past 16:00.'],
        links: [{ title: 'v2.3 release notes', url: 'https://example.com' }] },
    },
    recapHistory: [],
    recap: {
      at: at(-25), window: 'Thu 18:00 → today 08:35', sources_checked: ['Slack', 'Gmail', 'Calendar', 'Notion', 'Drive', 'Linear'], sources_missing: [{ source: 'GitLab', note: 'not connected' }],
      headline: 'v2.3 is ready but blocked on your go/no-go; Payments v3 retries and the Q1 budget need decisions this week.',
      where_we_are: [
        { project: 'v2.3 release', status: 'needs_you', summary: 'Ready to ship; waiting on your go/no-go for the 15:00 window.', points: ['QA passed overnight; one known minor bug (export button alignment).', 'Deploy window 15:00 today, waiting on your go/no-go (Ahmed).'] },
        { project: 'Payments v3', status: 'at_risk', summary: 'Retry design undecided; [ENG-412](https://linear.app/demo/issue/ENG-412) review due Friday.', points: ['Lina proposed request-ID idempotency (proposal, not decided).', '[ENG-412](https://linear.app/demo/issue/ENG-412) retry spec is In Review; [MR !88](https://gitlab.com/demo/-/merge_requests/88) is still open.'] },
        { project: 'Q1 budget', status: 'needs_you', summary: 'Final numbers ready; Priya needs your sign-off by 12:00.', points: ['Finance trimmed infra 8% and moved two hires to Q2.', 'Priya needs your sign-off before the noon finance call.'] },
      ],
      waiting_on_you: [
        { who: 'Ahmed K.', when: 'Today 08:05', ask: 'Go/no-go on the v2.3 deploy so he can book the 15:00 window.', source: 'slack', link: '', item_id: 'i1' },
        { who: 'Priya S.', when: 'Today 06:40', ask: 'Approve the final Q1 budget before 12:00.', source: 'gmail', link: '', item_id: 'i2' },
        { who: 'Omar R.', when: 'Today 07:30', ask: 'Review the ENG-412 retry spec before Friday\'s cycle close.', source: 'linear', link: 'https://linear.app/demo/issue/ENG-412', item_id: 'i15' },
      ],
      today: ['Give Ahmed the go/no-go before standup.', 'Sign off the Q1 budget before 12:00.', 'Review ENG-412 and reply to Lina on retries.'],
      offer: 'Draft replies to Ahmed and Priya?',
      notes: { 'today:0': [{ q: 'Has Ahmed named a rollback owner yet?', a: 'Not yet. His last message in #releases (08:05) asks only for the go/no-go; nobody has volunteered for the rollback.', at: at(-40).toISOString(), action: 'keep' }] },
    },
    summary: '**6 people waiting on you**, 2 urgent; 4 meetings, next in 12 min.',
    since: at(-14 * 60),
    wrapup: null,
    sourceStatus: {},
    lastRun: at(-39),
    meetings: [
      { id: 'c0', start: at(-95), end: at(-65), title: 'Leadership sync', link: 'https://meet.google.com/', prep: 'Done.' },
      { id: 'c1', start: at(12), end: at(27), title: 'Engineering standup', link: 'https://meet.google.com/', prep: 'Ahmed will ask about the v2.3 release.', organizer: 'Ahmed K.', attendees: ['Ahmed K.', 'Lina M.', 'Sara T.', 'Omar R.'], response: 'accepted', description: 'Daily sync: blockers, release status, priorities.', event_link: '' },
      { id: 'c2', start: at(95), end: at(155), title: 'Q1 budget review', link: 'https://meet.google.com/', prep: "Read Priya's budget doc (Drive) first." },
      { id: 'c3', start: at(240), end: at(270), title: '1:1 with Sara', link: 'https://meet.google.com/', prep: 'She asked for feedback on the hiring plan.' },
      { id: 'c4', start: at(330), end: at(390), title: 'Architecture review: Payments', link: 'https://meet.google.com/', prep: 'Notion page "Payments v3" updated last night.' },
    ],
    items: [
      { id: 'i1', source: 'slack', category: 'waiting', who: 'Ahmed K.', where: '#releases', age: '40m', kind: 'approval', need: 'Go/no-go on v2.3 deploy', due: 'by 15:00', urgent: true,
        soFar: 'QA finished overnight; Ahmed shared release notes and one known minor bug (export button alignment).', next: 'He needs your go/no-go to schedule the 15:00 deploy window.' },
      { id: 'i2', source: 'gmail', category: 'waiting', who: 'Priya S.', where: 'Q1 budget – final', age: '2h', kind: 'approval', need: 'Sign off Q1 budget', due: 'by 12:00', urgent: true,
        soFar: 'Finance trimmed infra spend 8% and moved two hires to Q2.', next: 'Priya needs your approval reply before the noon finance call.' },
      { id: 'i3', source: 'calendar', category: 'waiting', who: 'Omar R.', where: 'Invite', age: '3h', need: 'Accept/decline "Vendor demo" Thu 14:00',
        soFar: 'Omar invited you to a vendor demo for the observability tool.', next: 'It clashes with your 1:1 with Sara. Consider declining or proposing Fri.' },
      { id: 'i4', source: 'notion', category: 'waiting', who: 'Lina M.', where: 'Payments v3 (comment)', age: '5h', kind: 'decision', need: 'Review the idempotency approach', due: 'before Thu',
        soFar: 'Lina proposed request-ID based idempotency and asked for your view on retries.', next: "She wants a yes/no before Thursday's architecture review." },
      { id: 'i5', source: 'slack', category: 'waiting', who: 'Sara T.', where: 'DM', age: '6h', need: 'Feedback on hiring plan draft',
        soFar: 'Sara shared the H1 hiring plan: 6 roles, 2 senior.', next: 'Wants your comments before your 1:1 today.' },
      { id: 'i6', source: 'drive', category: 'waiting', who: 'Karan P.', where: 'Q4 board deck', age: '9h', need: 'Comment on slide 7 mentions you',
        soFar: 'Karan @-mentioned you on the new revenue numbers on slide 7.', next: 'He wants you to confirm the numbers.' },
      { id: 'i15', source: 'linear', category: 'waiting', kind: 'review', who: 'Omar R.', where: 'ENG-412 · Payments v3', age: '1h', need: 'Review retry spec before cycle closes', due: 'Fri',
        soFar: 'Omar moved ENG-412 to In Review and asked you to sign off the retry policy; the linked MR is still open.', next: 'Review and approve, or ask for changes, before Friday\'s cycle close.' },
      { id: 'i16', source: 'linear', category: 'fyi', kind: 'risk', who: 'Ahmed K.', where: 'ENG-398 · Export fixes', age: '3h', need: 'Marked Done with no linked merge request',
        soFar: 'ENG-398 moved to Done, but no merge request or deployment is linked.', next: 'Nothing needed unless you want to check it shipped.' },
      { id: 'i7', source: 'slack', category: 'fyi', who: 'Dev team', where: '#eng-leads', age: '1h', need: 'Mentioned you in on-call rotation update', soFar: 'New on-call rotation starts Monday.', next: 'No action needed.' },
      { id: 'i8', source: 'gmail', category: 'fyi', who: 'HR', where: 'Policy update', age: '4h', need: 'Updated travel policy', soFar: 'Per-diem rates updated for 2027.', next: 'FYI only.' },
      { id: 'i9', source: 'drive', category: 'fyi', who: 'Lina M.', where: 'Payments v3 spec', age: '8h', need: 'Shared a doc with you', soFar: 'Lina shared the Payments v3 spec.', next: 'FYI only.' },
      { id: 'i10', source: 'slack', category: 'watched', who: '#incidents', where: '#incidents', age: '20m', kind: 'incident', need: 'SEV3 resolved: delayed emails', soFar: 'Queue backlog cleared; postmortem scheduled.', next: 'No action needed.' },
      { id: 'i11', source: 'slack', category: 'watched', who: '#releases', where: '#releases', age: '35m', need: '3 new messages about v2.3', soFar: 'Release notes discussion.', next: "Covered by Ahmed's request." },
      { id: 'i12', source: 'gmail', category: 'noise', who: 'GitHub', where: 'Notifications', age: '1h', need: '14 PR notifications', soFar: 'Automated.', next: '—' },
      { id: 'i13', source: 'slack', category: 'noise', who: 'Jira bot', where: '#eng-alerts', age: '2h', need: '22 automated alerts', soFar: 'Automated.', next: '—' },
      { id: 'i14', source: 'gmail', category: 'noise', who: 'Newsletters', where: 'Promotions', age: '7h', need: '6 newsletters', soFar: 'Automated.', next: '—' },
    ],
    followups: [
      { id: 'f1', what: 'Did Priya send the signed MSA?', at: at(-60).toISOString(), status: 'nudge', note: 'No reply from Priya since Tuesday. Worth a nudge.', item_id: null },
      { id: 'f2', what: 'Has finance approved the Q1 headcount?', at: at(180).toISOString(), status: 'pending', note: null, item_id: null },
    ],
    todos: [
      { id: 't1', text: 'Approve v2.3 deploy', target: 'today', imp: 5, eff: 1, by: 'claude', top: true },
      { id: 't2', text: 'Sign off Q1 budget', target: 'today', imp: 5, eff: 2, by: 'claude', top: true },
      { id: 't3', text: 'Review hiring plan before 1:1', target: 'today', imp: 4, eff: 3, by: 'claude', top: true },
      { id: 't4', text: 'Send board deck to Karan', imp: 4, eff: 2, by: 'me', looksDone: 'You shared the deck with Karan at 08:41.' },
      { id: 't5', text: 'Write Payments v3 retries feedback', imp: 4, eff: 4, by: 'claude' },
      { id: 't6', text: 'Book flights for Bangalore offsite', imp: 2, eff: 2, by: 'me', target: 'overdue' },
      { id: 't7', text: 'Clean up old Notion pages', imp: 1, eff: 4, by: 'me', stale: true },
    ],
  };
}

export function demoDraft(item: Item, tone: Tone) {
  const first = item.who.split(' ')[0];
  if (tone === 'short') return `Hi ${first}, go ahead. Thanks for flagging.`;
  if (tone === 'friendly') return `Hi ${first}, thanks for pulling this together! I've gone through it and I'm happy for you to go ahead. Shout if anything comes up.`;
  return `Hi ${first},\n\nThanks for the update. My thoughts:\n• ${item.soFar}\n• Approved from my side, please proceed.\n• Let's review how it went in our next sync.\n\nIf anything changes on [?], let me know.\n\nBest,\n[your name]`;
}
