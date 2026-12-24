import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import Qar from '../src/qar.js';

// Normalize Windows CRLF checkouts so heading and code-block parsing stays
// platform-independent (CI checks out LF, local Windows clones may get CRLF).
const markdown = readFileSync(join(process.cwd(), 'USE-CASES.md'), 'utf8').replace(/\r\n/g, '\n');

const examples = markdown
  .split(/^### /m)
  .slice(1)
  .map((section) => {
    const title = section.split('\n')[0];
    const code = section.match(/```javascript\n([\s\S]*?)```/);
    return code ? { title, code: code[1] } : null;
  })
  .filter(Boolean);

const runSnippet = (code) =>
  new Function('Qar', `${code}\nreturn typeof result === 'undefined' ? null : result;`)(Qar);

const documentedOutput = (code) => {
  const comment = [...code.matchAll(/^\/\/ => (.*)$/gm)].pop();
  if (!comment || comment[1].includes('...')) return null;
  return new Function(`return ${comment[1]}`)();
};

describe('USE-CASES.md', () => {
  test('every example has a heading, a description and a code block', () => {
    expect(examples).toHaveLength(49);
    for (const example of examples) {
      expect(example.title.length).toBeGreaterThan(0);
      expect(example.code).toContain('new Qar(');
    }
  });

  test.each(examples)('$title', ({ code }) => {
    const result = runSnippet(code);
    const expected = documentedOutput(code);
    if (expected !== null) expect(result).toStrictEqual(expected);
  });
});
