// Bun 1.5 reports line and function coverage in lcov (SF/LF/LH/FNF/FNH) but
// not statement or branch coverage. Enforce the package thresholds globally
// over source files, matching the former Vitest threshold scope.
import { readFileSync } from 'node:fs';

const [linesArg, functionsArg] = process.argv.slice(2);
if (!linesArg || !functionsArg) {
  throw new Error(
    'usage: check-coverage.ts <lines-threshold> <functions-threshold>',
  );
}
const linesThreshold = Number(linesArg);
const functionsThreshold = Number(functionsArg);
if (!Number.isFinite(linesThreshold) || !Number.isFinite(functionsThreshold)) {
  throw new Error('coverage thresholds must be numbers');
}

const lcov = readFileSync('coverage/lcov.info', 'utf8');
let linesTotal = 0;
let linesCovered = 0;
let functionsTotal = 0;
let functionsCovered = 0;
let recordIsDist = false;
for (const line of lcov.split('\n')) {
  if (line.startsWith('SF:')) {
    recordIsDist = /(^|\/)dist\//.test(line.slice(3));
  } else if (line.startsWith('LF:')) {
    if (!recordIsDist) linesTotal += Number(line.slice(3));
  } else if (line.startsWith('LH:')) {
    if (!recordIsDist) linesCovered += Number(line.slice(3));
  } else if (line.startsWith('FNF:')) {
    if (!recordIsDist) functionsTotal += Number(line.slice(4));
  } else if (line.startsWith('FNH:')) {
    if (!recordIsDist) functionsCovered += Number(line.slice(4));
  }
}

const percent = (covered: number, total: number): number =>
  total === 0 ? 100 : (covered / total) * 100;
const lines = percent(linesCovered, linesTotal);
const functions = percent(functionsCovered, functionsTotal);
const linePass = lines >= linesThreshold;
const functionPass = functions >= functionsThreshold;
process.stdout.write(
  `coverage: lines ${lines.toFixed(2)}% (min ${linesThreshold}%), functions ${functions.toFixed(2)}% (min ${functionsThreshold}%)\n`,
);
if (!linePass || !functionPass) {
  console.error(
    `coverage below threshold: lines ${linePass ? 'ok' : `${lines.toFixed(2)}% < ${linesThreshold}%`}, functions ${functionPass ? 'ok' : `${functions.toFixed(2)}% < ${functionsThreshold}%`}`,
  );
  process.exit(1);
}
