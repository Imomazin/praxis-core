/** Laboratory index. Status values are factual: only CORE and PI are implemented. */
export const LABS = [
  { key: 'core', code: '01', name: 'PRAXIS CORE', title: 'Enterprise management', status: 'available' as const, href: '/labs/core', summary: 'Run a whole company: demand and competitors, operations and supply, people, innovation and finance, all in one double-entry model where every statement reconciles.' },
  { key: 'pi', code: '02', name: 'PRAXIS PI', title: 'Project intelligence', status: 'available' as const, href: '/labs/pi', summary: 'Lead a programme whose status reports drift from reality. Investigate signals, test assumptions, manage stakeholders and decide when to intervene.' },
  { key: 'strategy', code: '03', name: 'PRAXIS STRATEGY', title: 'Competitive strategy', status: 'in-development' as const, href: null, summary: 'Positioning, entry and response over longer horizons. Not yet built.' },
  { key: 'operations', code: '04', name: 'PRAXIS OPERATIONS', title: 'Operations and supply networks', status: 'in-development' as const, href: null, summary: 'Deeper process, capacity and network design than CORE offers. Not yet built.' },
  { key: 'leadership', code: '05', name: 'PRAXIS LEADERSHIP', title: 'Leadership and teams', status: 'in-development' as const, href: null, summary: 'Decisions about people, teams and influence. Not yet built; any theory-based measures will follow authorised specifications.' },
  { key: 'studio', code: '06', name: 'PRAXIS STUDIO', title: 'Scenario authoring', status: 'in-development' as const, href: null, summary: 'Tools for instructors to author and version their own scenarios. Not yet built; scenarios are currently defined in code and versioned.' },
];
