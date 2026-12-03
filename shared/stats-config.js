// Where the daily play summaries go: a Google Form whose responses collect
// in Geordie's Google Sheet (see shared/stats.js, and SPEC.md under "Play
// stats" for how to set up the form).
//
// Until the real form exists, these are placeholders, and the days are kept
// on the phone to be sent once they are filled in.
export const STATS_FORM = {
  formId: 'PASTE_FORM_ID_HERE',
  fields: {
    date: 'entry.2000000001',
    waterMinutes: 'entry.2000000002',
    cubeMinutes: 'entry.2000000003',
    waterLevel: 'entry.2000000004',
    cubeLevel: 'entry.2000000005',
    waterDone: 'entry.2000000006',
    cubeDone: 'entry.2000000007',
    spins: 'entry.2000000008',
    version: 'entry.2000000009',
  },
};
