// Tests only. The words a version stored before "Incremental modeled value" (2026-12-16), written out here so a change to
// the live copy can't change them. Putting them back into a newly built version must give that version's old hash: the
// proof that the rename moved words and nothing else.
import { presentationSchema, type Presentation } from './presentation'

export const oldText = (json: string) => json
  .replaceAll('Incremental modeled value uses the industry average LTV.', 'Commercial value uses the industry average LTV.')
  .replaceAll('"label":"Incremental modeled value"', '"label":"Modeled commercial value"')
  .replaceAll("Added value on top of today's visibility, using the entered industry average LTV.", 'Scenario estimate using the entered industry average LTV.')

export const oldWords = (presentation: Presentation): Presentation => presentationSchema.parse(JSON.parse(oldText(JSON.stringify(presentation))))
