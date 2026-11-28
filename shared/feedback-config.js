// Where feedback notes are sent. Notes are posted to a Google Form, and the
// form's responses collect in a Google Sheet.
//
// Until the real form exists, these are placeholders. While they are
// placeholders, notes are kept on the phone, and they are sent automatically
// once the real IDs are filled in and the app updates.
//
// How to fill these in is described in SPEC.md under "Feedback button".
export const FEEDBACK_FORM = {
  formId: 'PASTE_FORM_ID_HERE',
  fields: {
    message: 'entry.1000000001',
    game: 'entry.1000000002',
    level: 'entry.1000000003',
    state: 'entry.1000000004',
    version: 'entry.1000000005',
    timestamp: 'entry.1000000006',
  },
};
