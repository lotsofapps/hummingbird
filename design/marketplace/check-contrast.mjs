// WCAG 2.x relative-luminance contrast check for the six Marketplace themes.
// Run: node check-contrast.mjs  (output recorded in evidence/contrast.txt)
const lum = (hex) => {
  const c = hex.replace('#', '');
  const [r, g, b] = [0, 2, 4]
    .map((i) => parseInt(c.slice(i, i + 2), 16) / 255)
    .map((v) => (v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4));
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
};
const cr = (a, b) => {
  const [x, y] = [lum(a), lum(b)].sort((m, n) => n - m);
  return (x + 0.05) / (y + 0.05);
};

const themes = {
  slip: {
    bg: '#f7f1e4',
    surface: '#fffbf1',
    surface2: '#f7f1e4',
    ink: '#17130d',
    ink2: '#3d372c',
    muted: '#6a6254',
    accents: {
      rust: ['#b53416', '#9b2a0f', '#fffbf1'],
      pine: ['#1e5a45', '#164536', '#fffbf1'],
      navy: ['#1f3f8f', '#18326f', '#fffbf1'],
    },
    focus: '#17130d',
    error: '#b53416',
    inputBg: '#f7f1e4',
    inputBorder: '#17130d',
  },
  exhibit: {
    bg: '#0c0d0f',
    surface: '#16181b',
    surface2: '#1e2125',
    ink: '#f4efe3',
    ink2: '#cfc9bc',
    muted: '#9c9587',
    accents: {
      amber: ['#ffb454', '#ffc476', '#1b1303'],
      sky: ['#7cc8ff', '#9ad8ff', '#0c0d0f'],
      lime: ['#b9ef6a', '#cbf58c', '#14200a'],
    },
    focus: 'accent',
    error: '#ffb454',
    inputBg: '#1e2125',
    inputBorder: '#9c9587',
  },
  index: {
    bg: '#f1f3f2',
    surface: '#ffffff',
    surface2: '#f7f9f8',
    ink: '#0f1413',
    ink2: '#343d3a',
    muted: '#5b6662',
    accents: {
      cobalt: ['#1b4de4', '#1540c4', '#ffffff'],
      green: ['#0e6a4c', '#0a533b', '#ffffff'],
      plum: ['#7a2e9e', '#64247f', '#ffffff'],
    },
    focus: 'accent',
    error: '#1b4de4',
    inputBg: '#f7f9f8',
    inputBorder: '#5b6662',
  },
  pillow: {
    bg: '#fdf2f4',
    surface: '#ffffff',
    surface2: '#fbeef1',
    ink: '#2a1a20',
    ink2: '#4a3139',
    muted: '#76545f',
    accents: {
      bubblegum: ['#c2255c', '#a51d4c', '#ffffff'],
      grape: ['#5f3dc4', '#4c30a3', '#ffffff'],
      sea: ['#0b6b7a', '#085765', '#ffffff'],
    },
    focus: 'accent',
    error: '#c2255c',
    inputBg: '#fbeef1',
    inputBorder: '#76545f',
  },
  prompt: {
    bg: '#0b120e',
    surface: '#111a14',
    surface2: '#17231b',
    ink: '#e9f1e9',
    ink2: '#bccbc0',
    muted: '#87988b',
    accents: {
      phosphor: ['#8ef0a6', '#a8f5bb', '#06130a'],
      ice: ['#8cc8ff', '#a9d7ff', '#07131f'],
      ember: ['#ffa56b', '#ffb98c', '#1f0d02'],
    },
    focus: 'accent',
    error: '#8ef0a6',
    inputBg: '#17231b',
    inputBorder: '#87988b',
  },
  stamp: {
    bg: '#fffdf7',
    surface: '#ffffff',
    surface2: '#f4ecdc',
    ink: '#111111',
    ink2: '#2f2a26',
    muted: '#5b544c',
    accents: {
      tomato: ['#ff5a36', '#ff7050', '#111111'],
      acid: ['#c6f03a', '#d4f660', '#111111'],
      bubblegum: ['#ff8fc7', '#ffa5d2', '#111111'],
    },
    focus: '#111111',
    error: '#b3260a',
    inputBg: '#f4ecdc',
    inputBorder: '#111111',
    fillOnly: true,
  },
};

let fail = 0;
const row = (name, a, b, min, label) => {
  const v = cr(a, b);
  const ok = v >= min;
  if (!ok) fail++;
  console.log(
    `${ok ? 'ok  ' : 'FAIL'} ${name.padEnd(36)} ${v.toFixed(2).padStart(6)} (>=${min}) ${label}`,
  );
};

for (const [name, t] of Object.entries(themes)) {
  console.log(`\n── ${name} ──`);
  row('ink on bg', t.ink, t.bg, 4.5, 'text');
  row('ink on surface', t.ink, t.surface, 4.5, 'text');
  row('ink2 on bg', t.ink2, t.bg, 4.5, 'text');
  row('ink2 on surface', t.ink2, t.surface, 4.5, 'text');
  row('muted on bg', t.muted, t.bg, 4.5, 'text');
  row('muted on surface', t.muted, t.surface, 4.5, 'text');
  row('muted on surface-2', t.muted, t.surface2, 4.5, 'text');
  row('placeholder on input bg', t.muted, t.inputBg, 4.5, 'text');
  row('input border vs input bg', t.inputBorder, t.inputBg, 3, 'UI');
  for (const [an, [acc, hov, on]] of Object.entries(t.accents)) {
    row(`${an}: on-accent on accent`, on, acc, 4.5, 'button / highlight text');
    row(`${an}: on-accent on hover`, on, hov, 4.5, 'button hover');
    if (t.fillOnly) {
      // Stamp uses the accent only as a fill behind ink text — never as text, stroke or focus on the light ground.
      console.log(`info ${an}: accent is fill-only on light ground (not text)`);
    } else {
      row(`${an}: accent on bg`, acc, t.bg, 4.5, 'link/text');
      row(`${an}: accent on surface`, acc, t.surface, 4.5, 'link/text');
      row(`${an}: accent on surface-2`, acc, t.surface2, 4.5, 'text');
    }
    const focus = t.focus === 'accent' ? acc : t.focus;
    row(`${an}: focus on bg`, focus, t.bg, 3, 'focus ring');
    row(`${an}: focus on surface`, focus, t.surface, 3, 'focus ring');
  }
  row('error on bg', t.error, t.bg, 4.5, 'error text');
  row('error on surface', t.error, t.surface, 4.5, 'error text');
  row('error on surface-2', t.error, t.surface2, 4.5, 'error text');
}
console.log(fail ? `\n${fail} FAILURES` : '\nall checks pass');
process.exit(fail ? 1 : 0);
