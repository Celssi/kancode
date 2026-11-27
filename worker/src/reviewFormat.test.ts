import { test } from 'node:test';
import assert from 'node:assert/strict';
import { reviewMarkdown } from './reviewFormat.ts';

test('approved review without findings', () => {
  const text = reviewMarkdown({ summary: 'Hyvä.', findings: [] }, 1, false);
  assert.equal(text, '### ✅ Kancode-katselmointi: hyväksytty\n\nHyvä.');
});

test('blocking review lists findings with location and fix', () => {
  const text = reviewMarkdown(
    {
      summary: 'Korjattavaa.',
      findings: [
        {
          severity: 'major',
          file: 'src/a.ts',
          line: 12,
          issue: 'Virhe',
          suggestion: 'Korjaa',
        },
        {
          severity: 'nit',
          file: null,
          line: null,
          issue: 'Nimi',
          suggestion: null,
        },
      ],
    },
    2,
    true
  );
  assert.match(text, /^### ❌/);
  assert.match(
    text,
    /- \*\*🟠 Merkittävä\*\* `src\/a\.ts:12` – Virhe\n  ↳ Korjaa/
  );
  assert.match(text, /- \*\*⚪ Kosmeettinen\*\* – Nimi$/m);
  assert.match(
    text,
    /_2 katselmointikierrosta · automaattinen merge on estetty/
  );
});
