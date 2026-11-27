// The harness program: reads every case from /input/cases.json (or MAKEFUN_INPUT_DIR), answers
// each one alone with run() from solve.js, and writes /output/answers.json (or
// MAKEFUN_OUTPUT_DIR) as a JSON array of the answers, one per case in the cases' order.
// Runs on Node 22 with the standard library only; V8's incremental marking is switched off
// before solve.js is imported, so all of its work runs under that setting.

import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { setFlagsFromString } from 'node:v8';

setFlagsFromString('--no-incremental-marking');

const { run } = (await import(new URL('./solve.js', import.meta.url).href)) as {
  run: (input: unknown) => unknown;
};

const INPUT_DIR = process.env.MAKEFUN_INPUT_DIR ?? '/input';
const OUTPUT_DIR = process.env.MAKEFUN_OUTPUT_DIR ?? '/output';

const cases = JSON.parse(readFileSync(join(INPUT_DIR, 'cases.json'), 'utf8')) as {
  id: string;
  input: unknown;
}[];
// Preallocated so each answer lands at its case's index, in the cases' order.
const answers: unknown[] = new Array(cases.length);
for (let i = 0; i < cases.length; i++) {
  const c = cases[i];
  answers[i] = run(c.input);
}
mkdirSync(OUTPUT_DIR, { recursive: true });
writeFileSync(join(OUTPUT_DIR, 'answers.json'), JSON.stringify(answers));
