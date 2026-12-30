export const storefrontCss = `/* Marketplace mockups — six fresh buyer-facing themes.
   Not tied to any existing Hummingbird or console stylesheet.
   Themes: .t-slip (default), .t-exhibit, .t-index, .t-pillow, .t-prompt, .t-stamp.
   Accent options inside each theme: .acc-<name> alongside the theme class.
   Only accent, accent-hover, on-accent and (Pillow, Exhibit, Index, Prompt) focus change.
   Stamp: accent is fill-only (never text), focus stays ink, error has its own fixed colour. */

* { box-sizing: border-box; }
html { -webkit-text-size-adjust: 100%; }
body { margin: 0; }
img { display: block; max-width: 100%; }
a { color: inherit; text-decoration: none; }
button, input, summary { color: inherit; }
.mono {
  font-family: var(--mono);
  font-size: 12px;
  letter-spacing: .1em;
  text-transform: uppercase;
}
:focus-visible { outline: 2px solid var(--focus); outline-offset: 3px; }

/* ───────────────────────────── SLIP ───────────────────────────── */
/* Warm paper, serif display, vermilion accent. Quiet and typographic. */
.t-slip {
  --bg: #f7f1e4;
  --surface: #fffbf1;
  --ink: #17130d;
  --ink2: #3d372c;
  --muted: #6a6254;
  --rule: rgba(23, 19, 13, .2);
  --rule-soft: rgba(23, 19, 13, .1);
  --accent: #b53416;
  --accent-hover: #9b2a0f;
  --on-accent: #fffbf1;
  --error: #b53416;
  --focus: #17130d;
  --display: "Newsreader", Georgia, "Times New Roman", serif;
  --ui: "Inter", system-ui, sans-serif;
  --mono: "JetBrains Mono", ui-monospace, Menlo, monospace;
  background: var(--bg);
  color: var(--ink);
  font-family: var(--ui);
  font-size: 16px;
  line-height: 1.5;
}
/* Accent options (Slip): focus stays ink. Default: Rust. */
.t-slip.acc-rust { --accent: #b53416; --accent-hover: #9b2a0f; --on-accent: #fffbf1; }
.t-slip.acc-pine { --accent: #1e5a45; --accent-hover: #164536; --on-accent: #fffbf1; }
.t-slip.acc-navy { --accent: #1f3f8f; --accent-hover: #18326f; --on-accent: #fffbf1; }
.t-slip .wrap { max-width: 684px; margin: 0 auto; padding: 0 24px; }
.t-slip .top {
  display: flex; align-items: center; justify-content: space-between; gap: 16px;
  padding: 18px 0; border-bottom: 1px solid var(--ink);
}
.t-slip .top-r { display: flex; align-items: center; gap: 10px; }
.t-slip .top .mark { width: 28px; height: 28px; border: 1px solid var(--ink); object-fit: cover; }
.t-slip .top .bname {
  font-family: var(--mono); font-size: 12px; font-weight: 500;
  letter-spacing: .16em; text-transform: uppercase;
}
.t-slip .top .count { font-family: var(--mono); font-size: 11.5px; letter-spacing: .1em; text-transform: uppercase; color: var(--muted); }
.t-slip .home { padding: 26px 0 40px; }
.t-slip .cover { width: 100%; aspect-ratio: 16 / 9; object-fit: cover; border: 1px solid var(--ink); }
.t-slip h1.title {
  font-family: var(--display); font-weight: 500;
  font-size: clamp(40px, 6.4vw, 64px); line-height: 1.02; letter-spacing: -.015em;
  margin: 28px 0 0;
}
.t-slip .lede { margin: 12px 0 0; font-size: 16px; line-height: 1.55; color: var(--ink2); max-width: 46ch; }
.t-slip .listhead {
  display: flex; justify-content: space-between; align-items: baseline;
  margin-top: 34px; padding-bottom: 10px; border-bottom: 1px solid var(--ink);
  font-family: var(--mono); font-size: 11.5px; letter-spacing: .12em; text-transform: uppercase; color: var(--ink2);
}
.t-slip .olist .row {
  display: grid; grid-template-columns: minmax(0, 1fr) auto; gap: 4px 24px; align-items: baseline;
  padding: 20px 0; border-bottom: 1px solid var(--rule-soft);
}
.t-slip .row .name { font-family: var(--display); font-weight: 500; font-size: 27px; line-height: 1.12; letter-spacing: -.01em; }
.t-slip .row .sub { margin-top: 4px; font-size: 14px; color: var(--muted); }
.t-slip .row .price { font-family: var(--display); font-weight: 500; font-size: 25px; line-height: 1.1; text-align: right; white-space: nowrap; font-variant-numeric: tabular-nums; }
.t-slip .row .meta { margin-top: 3px; font-family: var(--mono); font-size: 11px; letter-spacing: .04em; text-transform: uppercase; color: var(--muted); text-align: right; }
.t-slip a.row:hover .name { text-decoration: underline; text-decoration-thickness: 1.5px; text-underline-offset: 4px; text-decoration-color: var(--accent); }
.t-slip .row .tag {
  display: inline-block; margin-top: 6px; font-family: var(--mono); font-size: 11px;
  letter-spacing: .1em; text-transform: uppercase; color: var(--accent);
  border: 1px solid var(--accent); padding: 2px 6px;
}
.t-slip .foot {
  display: flex; justify-content: space-between; gap: 16px; flex-wrap: wrap;
  padding-top: 22px; font-family: var(--mono); font-size: 11.5px;
  letter-spacing: .08em; text-transform: uppercase; color: var(--muted);
}
.t-slip .foot a { text-decoration: underline; text-underline-offset: 3px; }
.t-slip .foot a:hover { color: var(--ink); }
.t-slip .empty { padding: 28px 0 8px; font-size: 15px; color: var(--muted); border-bottom: 1px solid var(--rule-soft); }

/* Slip buy page */
.t-slip .buy-top {
  display: flex; justify-content: space-between; align-items: center; gap: 16px;
  padding: 16px 0; border-bottom: 1px solid var(--ink);
}
.t-slip .back { font-family: var(--mono); font-size: 12px; letter-spacing: .1em; text-transform: uppercase; font-weight: 500; }
.t-slip .back:hover { text-decoration: underline; text-underline-offset: 3px; }
.t-slip .buy-top .side { font-family: var(--mono); font-size: 11.5px; letter-spacing: .08em; text-transform: uppercase; color: var(--muted); }
.t-slip .buy-top .side:hover { color: var(--ink); text-decoration: underline; text-underline-offset: 3px; }
.t-slip .buy { padding: 26px 0 56px; }
.t-slip .seller { font-family: var(--mono); font-size: 11.5px; letter-spacing: .12em; text-transform: uppercase; color: var(--muted); }
.t-slip h1.buy-title {
  font-family: var(--display); font-weight: 500; letter-spacing: -.015em;
  font-size: clamp(34px, 5.2vw, 52px); line-height: 1.04; margin: 8px 0 14px;
}
.t-slip .desc { margin: 0 0 20px; font-size: 16.5px; line-height: 1.6; color: var(--ink2); max-width: 58ch; }
.t-slip .gallery { display: grid; grid-template-columns: repeat(4, 1fr); gap: 8px; margin: 0 0 24px; }
.t-slip .gallery img { width: 100%; aspect-ratio: 1 / 1; object-fit: cover; border: 1px solid var(--ink); }
.t-slip .slipbox { border: 1px solid var(--ink); background: var(--surface); padding: 22px 22px 24px; }
.t-slip .slip-row { display: flex; justify-content: space-between; align-items: baseline; gap: 16px; }
.t-slip .plabel { font-family: var(--mono); font-size: 11.5px; letter-spacing: .14em; text-transform: uppercase; color: var(--muted); }
.t-slip .price-lg { font-family: var(--display); font-weight: 500; font-size: 46px; line-height: 1; letter-spacing: -.01em; }
.t-slip .slip-meta {
  margin: 8px 0 0; padding-bottom: 16px; border-bottom: 1px dashed var(--rule);
  font-family: var(--mono); font-size: 12px; color: var(--muted);
}
.t-slip .included { list-style: none; margin: 0; padding: 8px 0 2px; }
.t-slip .included li { display: flex; gap: 12px; align-items: baseline; padding: 8px 0; font-size: 15px; color: var(--ink); border-bottom: 1px solid var(--rule-soft); }
.t-slip .included li:last-child { border-bottom: 0; }
.t-slip .included li::before { content: ""; flex: none; width: 16px; height: 1px; background: var(--ink); transform: translateY(-4px); }
.t-slip .buyform { margin-top: 12px; padding-top: 18px; border-top: 1px solid var(--rule); }
.t-slip .fieldlab { display: block; font-family: var(--mono); font-size: 11.5px; letter-spacing: .1em; text-transform: uppercase; color: var(--muted); margin-bottom: 6px; }
.t-slip input.email {
  width: 100%; height: 48px; padding: 0 12px; font-family: var(--ui); font-size: 16px;
  background: var(--bg); border: 1px solid var(--ink); border-radius: 0;
}
.t-slip input.email::placeholder { color: var(--muted); }
.t-slip details.disc { margin-top: 10px; }
.t-slip details.disc summary { display: inline; font-size: 13.5px; color: var(--ink2); cursor: pointer; text-decoration: underline; text-decoration-color: var(--rule); text-underline-offset: 3px; }
.t-slip details.disc summary:hover { text-decoration-color: var(--ink); }
.t-slip details.disc p { margin: 8px 0 0; font-size: 13.5px; line-height: 1.5; color: var(--muted); max-width: 56ch; }
.t-slip .btn {
  display: block; width: 100%; height: 52px; margin-top: 18px;
  background: var(--accent); color: var(--on-accent); border: 1px solid var(--accent);
  font-family: var(--ui); font-weight: 600; font-size: 16px; cursor: pointer; border-radius: 0;
}
.t-slip .btn:hover { background: var(--accent-hover); border-color: var(--accent-hover); }
.t-slip .btn[disabled] { background: transparent; color: var(--muted); border: 1px dashed var(--rule); cursor: not-allowed; }
.t-slip .fine { margin: 12px 0 0; font-size: 12.5px; line-height: 1.45; color: var(--muted); }
.t-slip .paused {
  margin: 16px 0 0; padding: 10px 12px; border: 1px dashed var(--rule); font-size: 14px; color: var(--ink2);
}
.t-slip .paused b { font-family: var(--mono); font-size: 11.5px; letter-spacing: .1em; text-transform: uppercase; display: block; margin-bottom: 2px; color: var(--ink); }

@media (max-width: 560px) {
  .t-slip .wrap { padding: 0 18px; }
  .t-slip .home { padding-top: 18px; }
  .t-slip h1.title { margin-top: 22px; }
  .t-slip .row .name { font-size: 23px; }
  .t-slip .row .price { font-size: 21px; }
  .t-slip .slipbox { padding: 18px 16px 20px; }
  .t-slip .buy { padding-top: 20px; }
}

/* ───────────────────────────── EXHIBIT ───────────────────────────── */
/* Near-black, heavy display type, amber accent. Media leads. */
.t-exhibit {
  --bg: #0c0d0f;
  --surface: #16181b;
  --surface-2: #1e2125;
  --ink: #f4efe3;
  --ink2: #cfc9bc;
  --muted: #9c9587;
  --rule: rgba(244, 239, 227, .16);
  --rule-soft: rgba(244, 239, 227, .09);
  --accent: #ffb454;
  --accent-hover: #ffc476;
  --on-accent: #1b1303;
  --error: #ffb454;
  --focus: #ffb454;
  --display: "Archivo Black", "Archivo", Impact, sans-serif;
  --ui: "Manrope", system-ui, sans-serif;
  --mono: "JetBrains Mono", ui-monospace, Menlo, monospace;
  background: var(--bg);
  color: var(--ink);
  font-family: var(--ui);
  font-size: 16px;
  line-height: 1.55;
}
/* Accent options (Exhibit): focus follows the accent. Default: Amber. */
.t-exhibit.acc-amber { --accent: #ffb454; --accent-hover: #ffc476; --on-accent: #1b1303; --focus: #ffb454; }
.t-exhibit.acc-sky { --accent: #7cc8ff; --accent-hover: #9ad8ff; --on-accent: #0c0d0f; --focus: #7cc8ff; }
.t-exhibit.acc-lime { --accent: #b9ef6a; --accent-hover: #cbf58c; --on-accent: #14200a; --focus: #b9ef6a; }
.t-exhibit .wrap { max-width: 1200px; margin: 0 auto; padding: 0 32px; }
.t-exhibit .top { display: flex; align-items: center; justify-content: space-between; gap: 16px; padding-top: 18px; padding-bottom: 18px; }
.t-exhibit .brand { display: flex; align-items: center; gap: 12px; }
.t-exhibit .brand .mark { width: 28px; height: 28px; object-fit: cover; border: 1px solid var(--rule); }
.t-exhibit .brand .bname { font-family: var(--mono); font-size: 12px; letter-spacing: .16em; text-transform: uppercase; color: var(--ink); }
.t-exhibit .top .side { font-family: var(--mono); font-size: 11.5px; letter-spacing: .1em; text-transform: uppercase; color: var(--muted); }
.t-exhibit .top .side:hover { color: var(--ink); text-decoration: underline; text-underline-offset: 3px; }
.t-exhibit .hero { position: relative; min-height: 600px; display: flex; align-items: flex-end; background: var(--surface); overflow: hidden; border-top: 1px solid var(--rule); border-bottom: 1px solid var(--rule); }
.t-exhibit .hero .bg { position: absolute; inset: 0; width: 100%; height: 100%; object-fit: cover; }
.t-exhibit .hero::after { content: ""; position: absolute; inset: 0; background: linear-gradient(180deg, rgba(12,13,15,.12) 0%, rgba(12,13,15,.3) 42%, rgba(12,13,15,.94) 100%); }
.t-exhibit .hero .in { position: relative; z-index: 1; width: 100%; max-width: 1200px; margin: 0 auto; padding: 88px 32px 40px; }
.t-exhibit .kicker { font-family: var(--mono); font-size: 12px; letter-spacing: .14em; text-transform: uppercase; color: var(--accent); }
.t-exhibit h1.title { font-family: var(--display); font-weight: 400; text-transform: uppercase; font-size: clamp(48px, 8vw, 104px); line-height: .94; letter-spacing: -.005em; margin: 12px 0 0; }
.t-exhibit .hero .sub { margin: 16px 0 0; font-size: 17px; line-height: 1.5; color: var(--ink2); max-width: 52ch; }
.t-exhibit .videoblock { max-width: 1200px; margin: -34px auto 0; padding: 0 32px; position: relative; z-index: 2; }
.t-exhibit .vframe { position: relative; aspect-ratio: 16 / 9; background: #000; border: 1px solid var(--rule); overflow: hidden; }
.t-exhibit .vcap { margin: 8px 0 0; font-family: var(--mono); font-size: 11.5px; letter-spacing: .1em; text-transform: uppercase; color: var(--muted); }
.t-exhibit .sec { max-width: 1200px; margin: 0 auto; padding: 44px 32px 0; }
.t-exhibit .sechead { display: flex; justify-content: space-between; align-items: baseline; padding-bottom: 12px; border-bottom: 1px solid var(--rule); margin-bottom: 20px; }
.t-exhibit .sechead h2 { margin: 0; font-family: var(--display); font-weight: 400; font-size: 20px; letter-spacing: .02em; text-transform: uppercase; }
.t-exhibit .sechead span { font-family: var(--mono); font-size: 11.5px; letter-spacing: .1em; text-transform: uppercase; color: var(--muted); }
.t-exhibit .grid { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 20px; }
.t-exhibit .card { position: relative; display: block; background: var(--surface); border: 1px solid var(--rule); overflow: hidden; }
.t-exhibit .card .imgwrap { overflow: hidden; }
.t-exhibit .card .img { width: 100%; aspect-ratio: 3 / 2; object-fit: cover; transition: transform .4s ease; }
.t-exhibit a.card:hover .img { transform: scale(1.03); }
.t-exhibit .card .body { display: flex; justify-content: space-between; align-items: baseline; gap: 16px; padding: 16px 18px 18px; }
.t-exhibit .card h3 { margin: 0; font-family: var(--display); font-weight: 400; font-size: 22px; line-height: 1.1; text-transform: uppercase; letter-spacing: .01em; }
.t-exhibit .card .meta { margin: 6px 0 0; font-family: var(--mono); font-size: 11.5px; color: var(--muted); letter-spacing: .03em; }
.t-exhibit .card .price { font-weight: 800; font-size: 21px; white-space: nowrap; font-variant-numeric: tabular-nums; }
.t-exhibit a.card:hover h3 { text-decoration: underline; text-decoration-thickness: 2px; text-underline-offset: 4px; text-decoration-color: var(--accent); }
.t-exhibit .badge { position: absolute; top: 12px; left: 12px; background: var(--accent); color: var(--on-accent); font-family: var(--mono); font-size: 11px; font-weight: 500; padding: 4px 8px; letter-spacing: .08em; text-transform: uppercase; }
.t-exhibit .foot { max-width: 1200px; margin: 44px auto 0; padding: 20px 32px 36px; border-top: 1px solid var(--rule); display: flex; justify-content: space-between; gap: 16px; flex-wrap: wrap; font-family: var(--mono); font-size: 11.5px; letter-spacing: .08em; text-transform: uppercase; color: var(--muted); }
.t-exhibit .foot a:hover { color: var(--ink); text-decoration: underline; text-underline-offset: 3px; }
.t-exhibit .empty { padding: 28px 0 12px; color: var(--muted); font-size: 15px; }

/* Exhibit buy page */
.t-exhibit .buyhero { position: relative; min-height: 520px; display: flex; align-items: flex-end; background: var(--surface); overflow: hidden; border-bottom: 1px solid var(--rule); }
.t-exhibit .buyhero .bg { position: absolute; inset: 0; width: 100%; height: 100%; object-fit: cover; }
.t-exhibit .buyhero::after { content: ""; position: absolute; inset: 0; background: linear-gradient(180deg, rgba(12,13,15,.1) 0%, rgba(12,13,15,.28) 44%, rgba(12,13,15,.94) 100%); }
.t-exhibit .buyhero .in { position: relative; z-index: 1; width: 100%; max-width: 1200px; margin: 0 auto; padding: 72px 32px 34px; }
.t-exhibit .buyhero h1 { margin: 10px 0 0; font-family: var(--display); font-weight: 400; font-size: clamp(40px, 6.2vw, 80px); line-height: .95; text-transform: uppercase; }
.t-exhibit .buyhero .sub { margin: 10px 0 0; color: var(--ink2); font-size: 16px; }
.t-exhibit .buygrid { max-width: 1200px; margin: 0 auto; padding: 36px 32px 64px; display: grid; grid-template-columns: minmax(0, 1.45fr) minmax(300px, .75fr); grid-template-areas: "intro buy" "more buy"; gap: 0 40px; align-items: start; }
.t-exhibit .intro { grid-area: intro; min-width: 0; }
.t-exhibit .more { grid-area: more; min-width: 0; }
.t-exhibit .buybox { grid-area: buy; position: sticky; top: 24px; max-height: calc(100vh - 48px); max-height: calc(100dvh - 48px); overflow-y: auto; background: var(--surface); border: 1px solid var(--rule); border-top: 3px solid var(--accent); padding: 22px 22px 24px; }
.t-exhibit .h2 { font-family: var(--mono); font-size: 11.5px; letter-spacing: .14em; text-transform: uppercase; color: var(--muted); margin: 26px 0 10px; font-weight: 500; }
.t-exhibit .intro .desc { margin: 0; font-size: 17px; line-height: 1.6; color: var(--ink2); max-width: 60ch; }
.t-exhibit .get { margin: 18px 0 0; padding: 0; list-style: none; border-top: 1px solid var(--rule); }
.t-exhibit .get li { display: flex; gap: 14px; padding: 12px 0; border-bottom: 1px solid var(--rule-soft); font-size: 15.5px; color: var(--ink); }
.t-exhibit .get li::before { content: ""; flex: none; width: 18px; height: 1px; background: var(--accent); margin-top: 11px; }
.t-exhibit .more .vframe { margin-top: 4px; }
.t-exhibit .gal { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 12px; margin-top: 6px; }
.t-exhibit .gal img { width: 100%; aspect-ratio: 4 / 3; object-fit: cover; border: 1px solid var(--rule); }
.t-exhibit .buybox .plabel { font-family: var(--mono); font-size: 11.5px; letter-spacing: .14em; text-transform: uppercase; color: var(--muted); }
.t-exhibit .buybox .price { font-family: var(--display); font-weight: 400; font-size: 46px; line-height: 1.05; margin-top: 4px; }
.t-exhibit .buybox .bmeta { margin: 8px 0 0; padding-bottom: 16px; border-bottom: 1px solid var(--rule); font-family: var(--mono); font-size: 11.5px; letter-spacing: .03em; color: var(--muted); }
.t-exhibit .buybox form { margin-top: 16px; }
.t-exhibit .buybox .fieldlab { display: block; font-family: var(--mono); font-size: 11.5px; letter-spacing: .1em; text-transform: uppercase; color: var(--muted); margin-bottom: 6px; }
.t-exhibit .buybox input.email { width: 100%; height: 48px; padding: 0 12px; font-family: var(--ui); font-size: 16px; background: var(--surface-2); border: 1px solid var(--muted); color: var(--ink); border-radius: 2px; }
.t-exhibit .buybox input.email::placeholder { color: var(--muted); }
.t-exhibit .buybox details.disc { margin-top: 10px; }
.t-exhibit .buybox details.disc summary { display: inline; font-size: 13.5px; color: var(--ink2); cursor: pointer; text-decoration: underline; text-decoration-color: var(--rule); text-underline-offset: 3px; }
.t-exhibit .buybox details.disc summary:hover { text-decoration-color: var(--ink); }
.t-exhibit .buybox details.disc p { margin: 8px 0 0; font-size: 13.5px; line-height: 1.5; color: var(--muted); }
.t-exhibit .btn { display: block; width: 100%; height: 52px; margin-top: 18px; background: var(--accent); color: var(--on-accent); border: 0; font-family: var(--ui); font-weight: 800; font-size: 16px; cursor: pointer; border-radius: 2px; }
.t-exhibit .btn:hover { background: var(--accent-hover); }
.t-exhibit .btn[disabled] { background: transparent; color: var(--muted); border: 1px dashed var(--rule); cursor: not-allowed; }
.t-exhibit .fine { margin: 12px 0 0; font-size: 12.5px; line-height: 1.45; color: var(--muted); }
.t-exhibit .paused { margin: 14px 0 0; padding: 10px 12px; border: 1px dashed var(--rule); font-size: 14px; color: var(--ink2); }
.t-exhibit .paused b { display: block; font-family: var(--mono); font-size: 11.5px; letter-spacing: .1em; text-transform: uppercase; color: var(--accent); margin-bottom: 2px; }

@media (max-width: 760px) {
  .t-exhibit .wrap, .t-exhibit .buygrid, .t-exhibit .hero .in, .t-exhibit .buyhero .in, .t-exhibit .sec, .t-exhibit .videoblock { padding-left: 20px; padding-right: 20px; }
  .t-exhibit .grid { grid-template-columns: minmax(0, 1fr); }
  .t-exhibit .hero { min-height: 480px; }
  .t-exhibit .buyhero { min-height: 440px; }
  .t-exhibit .videoblock { margin-top: -22px; }
  .t-exhibit .buygrid { grid-template-columns: minmax(0, 1fr); grid-template-areas: "intro" "buy" "more"; gap: 0; }
  .t-exhibit .buybox { position: static; margin: 24px 0 8px; max-height: none; overflow: visible; }
  .t-exhibit .card h3 { font-size: 19px; }
}

/* ───────────────────────────── INDEX ───────────────────────────── */
/* Cool white, tight sans, cobalt accent. Compact catalogue. */
.t-index {
  --bg: #f1f3f2;
  --surface: #ffffff;
  --surface-2: #f7f9f8;
  --ink: #0f1413;
  --ink2: #343d3a;
  --muted: #5b6662;
  --rule: #d7dcd9;
  --rule-soft: #e8ecea;
  --accent: #1b4de4;
  --accent-hover: #1540c4;
  --on-accent: #ffffff;
  --error: #1b4de4;
  --focus: #1b4de4;
  --display: "Inter Tight", "Inter", system-ui, sans-serif;
  --ui: "Inter", system-ui, sans-serif;
  --mono: "JetBrains Mono", ui-monospace, Menlo, monospace;
  background: var(--bg);
  color: var(--ink);
  font-family: var(--ui);
  font-size: 16px;
  line-height: 1.5;
}
/* Accent options (Index): focus follows the accent. Default: Cobalt. */
.t-index.acc-cobalt { --accent: #1b4de4; --accent-hover: #1540c4; --on-accent: #ffffff; --focus: #1b4de4; }
.t-index.acc-green { --accent: #0e6a4c; --accent-hover: #0a533b; --on-accent: #ffffff; --focus: #0e6a4c; }
.t-index.acc-plum { --accent: #7a2e9e; --accent-hover: #64247f; --on-accent: #ffffff; --focus: #7a2e9e; }
.t-index .wrap { max-width: 960px; margin: 0 auto; padding: 0 24px; }
.t-index .top { display: flex; align-items: center; justify-content: space-between; gap: 16px; padding-top: 16px; padding-bottom: 16px; border-bottom: 1px solid var(--rule); }
.t-index .brand { display: flex; align-items: center; gap: 10px; }
.t-index .brand .mark { width: 32px; height: 32px; border-radius: 7px; object-fit: cover; }
.t-index .brand b { font-family: var(--display); font-weight: 700; font-size: 18px; letter-spacing: -.015em; }
.t-index .top .count { font-family: var(--mono); font-size: 12px; letter-spacing: .04em; color: var(--muted); }
.t-index .banner { margin-top: 24px; width: 100%; aspect-ratio: 3 / 1; object-fit: cover; border-radius: 10px; border: 1px solid var(--rule); }
.t-index .home { padding-bottom: 36px; }
.t-index .head { display: flex; align-items: flex-end; justify-content: space-between; gap: 16px; margin: 28px 0 14px; }
.t-index .head h1 { margin: 0; font-family: var(--display); font-weight: 800; font-size: clamp(30px, 4.6vw, 42px); line-height: 1.05; letter-spacing: -.025em; }
.t-index .head .lbl { font-family: var(--mono); font-size: 11.5px; letter-spacing: .08em; text-transform: uppercase; color: var(--muted); }
.t-index .lede { margin: 0 0 16px; font-size: 15.5px; color: var(--ink2); max-width: 60ch; }
.t-index .list { background: var(--surface); border: 1px solid var(--rule); border-radius: 12px; overflow: hidden; }
.t-index .row { display: grid; grid-template-columns: 56px minmax(0, 1fr) auto; gap: 16px; align-items: center; padding: 14px 16px; border-bottom: 1px solid var(--rule-soft); transition: background .16s ease; }
.t-index .row:last-child { border-bottom: 0; }
.t-index a.row:hover { background: var(--surface-2); }
.t-index .thumb { width: 56px; height: 56px; border-radius: 8px; object-fit: cover; background: var(--rule-soft); }
.t-index .row .name { font-weight: 600; font-size: 16px; letter-spacing: -.01em; }
.t-index .row .line { margin-top: 2px; font-size: 13.5px; color: var(--muted); }
.t-index .row .right { text-align: right; }
.t-index .row .p { font-weight: 700; font-size: 16px; font-variant-numeric: tabular-nums; letter-spacing: -.01em; }
.t-index .row .m { margin-top: 2px; font-family: var(--mono); font-size: 11px; color: var(--muted); }
.t-index a.row:hover .name { color: var(--accent); }
.t-index .tag { display: inline-block; margin-left: 8px; vertical-align: 1px; font-family: var(--mono); font-size: 10.5px; font-weight: 500; letter-spacing: .06em; text-transform: uppercase; color: var(--accent); border: 1px solid var(--accent); border-radius: 4px; padding: 1px 5px; }
.t-index .empty { background: var(--surface); border: 1px solid var(--rule); border-radius: 12px; padding: 28px 16px; text-align: center; color: var(--muted); font-size: 14px; }
.t-index .foot { max-width: 960px; margin: 0 auto; padding: 18px 24px 36px; display: flex; justify-content: space-between; gap: 16px; flex-wrap: wrap; font-size: 12.5px; color: var(--muted); }
.t-index .foot a { text-decoration: underline; text-underline-offset: 3px; text-decoration-color: var(--rule); }
.t-index .foot a:hover { color: var(--ink); text-decoration-color: var(--ink); }

/* Index buy page */
.t-index .buy-top { border-bottom: 1px solid var(--rule); }
.t-index .buy-top .wrap { display: flex; align-items: center; justify-content: space-between; gap: 16px; padding-top: 15px; padding-bottom: 15px; }
.t-index .back { font-size: 13.5px; font-weight: 600; letter-spacing: -.005em; }
.t-index .back:hover { color: var(--accent); }
.t-index .buy-top .side { font-size: 12.5px; color: var(--muted); text-decoration: underline; text-underline-offset: 3px; text-decoration-color: var(--rule); }
.t-index .buy-top .side:hover { color: var(--ink); }
.t-index .buywrap { padding-top: 28px; padding-bottom: 56px; }
.t-index .buygrid { display: grid; grid-template-columns: minmax(0, 1.35fr) minmax(280px, .85fr); grid-template-areas: "intro buy" "more buy"; gap: 0 32px; align-items: start; }
.t-index .intro { grid-area: intro; min-width: 0; }
.t-index .more { grid-area: more; min-width: 0; }
.t-index .buybox { grid-area: buy; position: sticky; top: 24px; max-height: calc(100vh - 48px); max-height: calc(100dvh - 48px); overflow-y: auto; background: var(--surface); border: 1px solid var(--rule); border-radius: 12px; padding: 20px; }
.t-index .cover { width: 100%; aspect-ratio: 4 / 3; object-fit: cover; border-radius: 12px; border: 1px solid var(--rule); }
.t-index .seller { margin: 20px 0 0; font-size: 13px; color: var(--muted); }
.t-index .seller b { color: var(--ink2); font-weight: 600; }
.t-index h1.title { margin: 4px 0 12px; font-family: var(--display); font-weight: 800; font-size: clamp(30px, 4.6vw, 44px); line-height: 1.05; letter-spacing: -.025em; }
.t-index .desc { margin: 0; font-size: 16px; line-height: 1.6; color: var(--ink2); max-width: 58ch; }
.t-index .h2 { margin: 26px 0 8px; font-family: var(--mono); font-size: 11.5px; font-weight: 500; letter-spacing: .1em; text-transform: uppercase; color: var(--muted); }
.t-index .get { list-style: none; margin: 0; padding: 0; border-top: 1px solid var(--rule); }
.t-index .get li { padding: 11px 0; border-bottom: 1px solid var(--rule-soft); font-size: 15px; color: var(--ink); }
.t-index .gal { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 10px; margin-top: 4px; }
.t-index .gal img { width: 100%; aspect-ratio: 4 / 3; object-fit: cover; border-radius: 8px; border: 1px solid var(--rule); }
.t-index .buybox .plabel { font-family: var(--mono); font-size: 11.5px; letter-spacing: .1em; text-transform: uppercase; color: var(--muted); }
.t-index .buybox .price { font-family: var(--display); font-weight: 800; font-size: 36px; line-height: 1.1; letter-spacing: -.02em; margin-top: 2px; font-variant-numeric: tabular-nums; }
.t-index .buybox .bmeta { margin: 4px 0 0; padding-bottom: 14px; border-bottom: 1px solid var(--rule-soft); font-size: 13px; color: var(--muted); }
.t-index .buybox form { margin-top: 14px; }
.t-index .buybox .fieldlab { display: block; font-size: 12px; font-weight: 600; letter-spacing: -.005em; color: var(--ink2); margin-bottom: 6px; }
.t-index .buybox input.email { width: 100%; height: 48px; padding: 0 12px; font-family: var(--ui); font-size: 16px; background: var(--surface-2); border: 1px solid var(--muted); border-radius: 8px; }
.t-index .buybox input.email::placeholder { color: var(--muted); }
.t-index .buybox details.disc { margin-top: 10px; }
.t-index .buybox details.disc summary { display: inline; font-size: 13px; color: var(--muted); cursor: pointer; text-decoration: underline; text-underline-offset: 3px; text-decoration-color: var(--rule); }
.t-index .buybox details.disc summary:hover { color: var(--ink); }
.t-index .buybox details.disc p { margin: 8px 0 0; font-size: 13px; line-height: 1.5; color: var(--muted); }
.t-index .btn { display: block; width: 100%; height: 52px; margin-top: 16px; background: var(--accent); color: var(--on-accent); border: 0; border-radius: 8px; font-family: var(--ui); font-weight: 600; font-size: 16px; cursor: pointer; }
.t-index .btn:hover { background: var(--accent-hover); }
.t-index .btn[disabled] { background: transparent; color: var(--muted); border: 1px dashed var(--rule); cursor: not-allowed; }
.t-index .fine { margin: 12px 0 0; font-size: 12px; line-height: 1.45; color: var(--muted); }
.t-index .paused { margin: 14px 0 0; padding: 10px 12px; border: 1px dashed var(--rule); border-radius: 8px; font-size: 13.5px; color: var(--ink2); }
.t-index .paused b { display: block; font-family: var(--mono); font-size: 11px; letter-spacing: .08em; text-transform: uppercase; color: var(--accent); margin-bottom: 2px; }

@media (max-width: 720px) {
  .t-index .wrap { padding: 0 18px; }
  .t-index .buygrid { grid-template-columns: minmax(0, 1fr); grid-template-areas: "intro" "buy" "more"; }
  .t-index .buybox { position: static; margin: 20px 0 6px; max-height: none; overflow: visible; }
  .t-index .row { grid-template-columns: 48px minmax(0, 1fr) auto; gap: 12px; padding: 12px 12px; }
  .t-index .thumb { width: 48px; height: 48px; }
  .t-index .row .line { font-size: 12.5px; }
  .t-index .banner { aspect-ratio: 2.4 / 1; }
  .t-index .foot { padding-left: 18px; padding-right: 18px; }
}

/* ═════════════════════════ PILLOW — soft, friendly, consumer ═════════════════════════ */
.t-pillow button, .t-pillow input, .t-pillow summary { font: inherit; }
.t-pillow ul { margin: 0; padding: 0; list-style: none; }
.t-pillow p, .t-pillow h1, .t-pillow h2, .t-pillow h3 { margin: 0; }
.t-pillow {
  --bg: #fdf2f4;
  --surface: #ffffff;
  --surface-2: #fbeef1;
  --ink: #2a1a20;
  --ink2: #4a3139;
  --muted: #76545f;
  --rule: rgba(42, 26, 32, .14);
  --rule-soft: rgba(42, 26, 32, .08);
  --accent: #c2255c;
  --accent-hover: #a51d4c;
  --on-accent: #ffffff;
  --error: #c2255c;
  --focus: #c2255c;
  --display: "Bricolage Grotesque", "DM Sans", system-ui, sans-serif;
  --ui: "DM Sans", system-ui, sans-serif;
  background: var(--bg);
  color: var(--ink);
  font-family: var(--ui);
  font-size: 16px;
  line-height: 1.55;
}
.t-pillow.acc-bubblegum { --accent: #c2255c; --accent-hover: #a51d4c; --on-accent: #ffffff; --focus: #c2255c; }
.t-pillow.acc-grape { --accent: #5f3dc4; --accent-hover: #4c30a3; --on-accent: #ffffff; --focus: #5f3dc4; }
.t-pillow.acc-sea { --accent: #0b6b7a; --accent-hover: #085765; --on-accent: #ffffff; --focus: #0b6b7a; }
.t-pillow .wrap { max-width: 760px; margin: 0 auto; padding: 0 24px; }
.t-pillow .top,
.t-pillow .buy-top {
  display: flex; align-items: center; justify-content: space-between; gap: 16px;
  padding: 20px 0 10px;
}
.t-pillow .top-r { display: flex; align-items: center; gap: 12px; min-width: 0; }
.t-pillow .mark { width: 36px; height: 36px; border-radius: 50%; object-fit: cover; flex: none; }
.t-pillow .bname { font-family: var(--display); font-weight: 700; font-size: 18px; letter-spacing: -.01em; }
.t-pillow .count {
  flex: none; padding: 6px 14px; border-radius: 999px; background: var(--surface);
  font-size: 13px; font-weight: 600; color: var(--ink2);
}
.t-pillow .home { padding: 8px 0 44px; }
.t-pillow .cover {
  width: 100%; aspect-ratio: 16 / 10; object-fit: cover; border-radius: 28px;
  box-shadow: 0 18px 40px -26px rgba(42, 26, 32, .45);
}
.t-pillow h1.title {
  font-family: var(--display); font-weight: 700;
  font-size: clamp(38px, 6vw, 60px); line-height: 1.02; letter-spacing: -.025em;
  margin: 28px 0 0; overflow-wrap: anywhere;
}
.t-pillow .listhead {
  display: flex; justify-content: space-between; align-items: center; gap: 12px;
  margin-top: 32px;
}
.t-pillow .listhead > span:first-child { font-family: var(--display); font-weight: 700; font-size: 22px; letter-spacing: -.01em; }
.t-pillow .listhead > span:last-child {
  padding: 5px 12px; border-radius: 999px; background: var(--surface);
  font-size: 13px; font-weight: 600; color: var(--ink2); white-space: nowrap;
}
.t-pillow .olist.cards {
  display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 18px; margin-top: 14px;
}
.t-pillow .card {
  display: block; min-width: 0; background: var(--surface); border-radius: 24px; padding: 10px;
  box-shadow: 0 1px 0 var(--rule-soft), 0 12px 32px -24px rgba(42, 26, 32, .5);
  transition: transform 180ms ease-out, box-shadow 180ms ease-out;
}
.t-pillow .card .thumb { width: 100%; aspect-ratio: 4 / 3; object-fit: cover; border-radius: 18px; }
.t-pillow .card .body { padding: 14px 10px 10px; min-width: 0; }
.t-pillow .card .name { font-family: var(--display); font-weight: 650; font-size: 24px; line-height: 1.14; letter-spacing: -.015em; overflow-wrap: anywhere; }
.t-pillow .card .sub { margin-top: 5px; font-size: 14.5px; color: var(--muted); overflow-wrap: anywhere; }
.t-pillow .card .footrow { display: flex; justify-content: space-between; align-items: baseline; gap: 12px; margin-top: 14px; }
.t-pillow .card .price { font-family: var(--display); font-weight: 700; font-size: 22px; line-height: 1; text-align: right; white-space: nowrap; font-variant-numeric: tabular-nums; }
.t-pillow .card .meta { font-size: 12.5px; font-weight: 600; color: var(--muted); white-space: nowrap; }
.t-pillow a.card:hover { transform: translateY(-3px); box-shadow: 0 1px 0 var(--rule-soft), 0 20px 40px -24px rgba(42, 26, 32, .55); }
.t-pillow a.card:hover .name { text-decoration: underline; text-decoration-thickness: 2px; text-underline-offset: 4px; text-decoration-color: var(--accent); }
/* alternate list layout: rows */
.t-pillow .olist.rows { margin-top: 14px; background: var(--surface); border-radius: 28px; padding: 4px 22px; box-shadow: 0 12px 32px -24px rgba(42, 26, 32, .5); }
.t-pillow .row { display: grid; grid-template-columns: minmax(0, 1fr) auto; gap: 4px 24px; align-items: baseline; padding: 18px 0; border-bottom: 1px solid var(--rule-soft); }
.t-pillow .row:last-child { border-bottom: 0; }
.t-pillow .row .name { font-family: var(--display); font-weight: 650; font-size: 22px; line-height: 1.15; letter-spacing: -.015em; overflow-wrap: anywhere; }
.t-pillow .row .sub { margin-top: 4px; font-size: 14px; color: var(--muted); }
.t-pillow .row .price { font-family: var(--display); font-weight: 700; font-size: 21px; text-align: right; white-space: nowrap; font-variant-numeric: tabular-nums; }
.t-pillow .row .meta { margin-top: 2px; font-size: 12.5px; font-weight: 600; color: var(--muted); text-align: right; white-space: nowrap; }
.t-pillow a.row:hover .name { text-decoration: underline; text-decoration-thickness: 2px; text-underline-offset: 4px; text-decoration-color: var(--accent); }
.t-pillow .foot {
  display: flex; justify-content: space-between; align-items: center; gap: 16px; flex-wrap: wrap;
  margin-top: 40px; padding: 20px 4px 0; font-size: 13.5px; font-weight: 600; color: var(--muted);
}
.t-pillow .foot a, .t-pillow .side { text-decoration: underline; text-underline-offset: 3px; text-decoration-color: var(--rule); }
.t-pillow .foot a:hover, .t-pillow .side:hover { color: var(--ink); }
.t-pillow .empty { margin-top: 14px; background: var(--surface); border-radius: 24px; padding: 28px 22px; font-size: 15px; color: var(--muted); }

/* Pillow buy page */
.t-pillow .back {
  display: inline-flex; align-items: center; min-height: 36px; padding: 0 16px; border-radius: 999px;
  background: var(--surface); font-size: 14px; font-weight: 650; color: var(--ink);
  box-shadow: 0 1px 0 var(--rule-soft); overflow-wrap: anywhere;
}
.t-pillow .back:hover { color: var(--accent); }
.t-pillow .buy-top .side { flex: none; font-size: 13.5px; font-weight: 600; color: var(--muted); }
.t-pillow .buy { padding: 10px 0 56px; }
.t-pillow .buy .cover { margin-bottom: 26px; }
.t-pillow .seller { display: flex; align-items: center; gap: 8px; font-size: 14px; font-weight: 600; color: var(--muted); }
.t-pillow .seller::before { content: ""; width: 8px; height: 8px; border-radius: 50%; background: var(--accent); flex: none; }
.t-pillow h1.buy-title {
  font-family: var(--display); font-weight: 700; letter-spacing: -.025em;
  font-size: clamp(34px, 5vw, 52px); line-height: 1.03; margin: 8px 0 14px; overflow-wrap: anywhere;
}
.t-pillow .desc { font-size: 17px; line-height: 1.62; color: var(--ink2); max-width: 58ch; margin-bottom: 22px; overflow-wrap: anywhere; }
.t-pillow .gallery { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 12px; margin-bottom: 26px; }
.t-pillow .gallery img { width: 100%; aspect-ratio: 4 / 3; object-fit: cover; border-radius: 20px; box-shadow: 0 0 0 1px var(--rule-soft), 0 10px 26px -20px rgba(42, 26, 32, .5); }
.t-pillow .gallery.large { grid-template-columns: 1fr; }
.t-pillow .gallery.large img { aspect-ratio: 16 / 10; }
.t-pillow .buybox {
  background: var(--surface); border-radius: 28px; padding: 26px 26px 26px;
  box-shadow: 0 1px 0 var(--rule-soft), 0 24px 50px -32px rgba(42, 26, 32, .55);
}
.t-pillow .prow { display: flex; justify-content: space-between; align-items: baseline; gap: 16px; }
.t-pillow .plabel { font-size: 13px; font-weight: 600; color: var(--muted); }
.t-pillow .price-lg { font-family: var(--display); font-weight: 700; font-size: 44px; line-height: 1; letter-spacing: -.02em; font-variant-numeric: tabular-nums; white-space: nowrap; }
.t-pillow .pm { margin-top: 8px; padding-bottom: 16px; border-bottom: 1px solid var(--rule); font-size: 14px; color: var(--muted); }
.t-pillow .included { margin-top: 6px; }
.t-pillow .included li {
  display: flex; gap: 10px; align-items: baseline; padding: 9px 0;
  font-size: 15.5px; border-bottom: 1px solid var(--rule-soft); overflow-wrap: anywhere;
}
.t-pillow .included li:last-child { border-bottom: 0; }
.t-pillow .included li::before { content: ""; flex: none; width: 7px; height: 7px; border-radius: 50%; background: var(--accent); transform: translateY(-2px); }
.t-pillow .buyform { margin-top: 16px; padding-top: 18px; border-top: 1px solid var(--rule); }
.t-pillow .fieldlab { display: block; margin-bottom: 6px; font-size: 13px; font-weight: 650; color: var(--ink2); }
.t-pillow .email {
  width: 100%; height: 52px; padding: 0 16px; border-radius: 16px;
  background: var(--surface-2); border: 1.5px solid var(--muted); color: var(--ink);
  font-family: var(--ui); font-size: 16px;
}
.t-pillow .email::placeholder { color: var(--muted); opacity: 1; }
.t-pillow .disc { margin-top: 12px; font-size: 14.5px; }
.t-pillow .disc summary { display: inline-flex; align-items: center; min-height: 24px; font-weight: 600; color: var(--ink2); text-decoration: underline; text-underline-offset: 3px; text-decoration-color: var(--rule); cursor: pointer; }
.t-pillow .disc p { margin-top: 8px; font-size: 14px; color: var(--muted); line-height: 1.55; }
.t-pillow .btn {
  width: 100%; height: 52px; margin-top: 20px; border: 0; border-radius: 999px;
  background: var(--accent); color: var(--on-accent);
  font-family: var(--ui); font-weight: 700; font-size: 16.5px; cursor: pointer;
  transition: background 160ms ease-out;
}
.t-pillow .btn:hover { background: var(--accent-hover); }
.t-pillow .fine { margin-top: 12px; font-size: 12.5px; color: var(--muted); text-align: center; }
/* Not-available page for the locked themes (Slip is drawn in states.html). */
.t-exhibit .blocked { padding: 44px 0 8px; }
.t-exhibit .blocked h1 { font-family: var(--display); font-weight: 400; font-size: 34px; line-height: 1.06; letter-spacing: .01em; text-transform: uppercase; margin: 0 0 10px; overflow-wrap: anywhere; }
.t-exhibit .blocked p { margin: 0; color: var(--ink2); font-size: 15px; max-width: 46ch; }
.t-exhibit .blocked a { display: inline-block; margin-top: 18px; }
.t-index .blocked { padding: 44px 0 8px; }
.t-index .blocked h1 { font-family: var(--display); font-weight: 800; font-size: 30px; line-height: 1.08; letter-spacing: -.02em; margin: 0 0 10px; overflow-wrap: anywhere; }
.t-index .blocked p { margin: 0; color: var(--ink2); font-size: 15px; max-width: 46ch; }
.t-index .blocked a { display: inline-block; margin-top: 18px; }

/* Pillow states: disabled button, paused notice, unavailable tag, blocked page */
.t-pillow .btn[disabled] { background: transparent; color: var(--muted); border: 1px dashed var(--rule); box-shadow: none; cursor: not-allowed; }
.t-pillow .paused { margin: 16px 0 0; padding: 12px 14px; border: 1px dashed var(--rule); border-radius: 16px; font-size: 14px; color: var(--ink2); }
.t-pillow .paused b { display: block; font-family: var(--display); font-weight: 700; font-size: 15px; margin-bottom: 2px; color: var(--ink); }
.t-pillow .tag { display: inline-block; margin-top: 6px; padding: 2px 9px; border: 1px solid var(--accent); border-radius: 999px; font-size: 10.5px; font-weight: 700; letter-spacing: .06em; text-transform: uppercase; color: var(--accent); }
.t-pillow .blocked { padding: 44px 0 8px; }
.t-pillow .blocked h1 { font-family: var(--display); font-weight: 700; font-size: 36px; line-height: 1.06; letter-spacing: -.02em; margin: 0 0 10px; overflow-wrap: anywhere; }
.t-pillow .blocked p { margin: 0; color: var(--ink2); font-size: 15.5px; max-width: 46ch; }
.t-pillow .blocked a { display: inline-block; margin-top: 18px; }


@media (max-width: 560px) {
  .t-pillow .wrap { padding: 0 18px; }
  .t-pillow .olist.cards { grid-template-columns: 1fr; }
  .t-pillow h1.title { font-size: clamp(34px, 10vw, 44px); }
  .t-pillow .buybox { padding: 20px 18px; border-radius: 24px; }
  .t-pillow .price-lg { font-size: 38px; }
}

/* ═════════════════════════ PROMPT — technical, monospace, developer ═════════════════════════ */
.t-prompt button, .t-prompt input, .t-prompt summary { font: inherit; }
.t-prompt ul { margin: 0; padding: 0; list-style: none; }
.t-prompt p, .t-prompt h1, .t-prompt h2, .t-prompt h3 { margin: 0; }
.t-prompt {
  --bg: #0b120e;
  --surface: #111a14;
  --surface-2: #17231b;
  --ink: #e9f1e9;
  --ink2: #bccbc0;
  --muted: #87988b;
  --rule: rgba(233, 241, 233, .22);
  --rule-soft: rgba(233, 241, 233, .11);
  --accent: #8ef0a6;
  --accent-hover: #a8f5bb;
  --on-accent: #06130a;
  --error: #8ef0a6;
  --focus: #8ef0a6;
  --display: "Azeret Mono", ui-monospace, Menlo, monospace;
  --ui: "Azeret Mono", ui-monospace, Menlo, monospace;
  background-color: var(--bg);
  background-image: radial-gradient(rgba(233, 241, 233, .07) 1px, transparent 1.2px);
  background-size: 24px 24px;
  color: var(--ink);
  font-family: var(--ui);
  font-size: 15px;
  line-height: 1.55;
}
.t-prompt.acc-phosphor { --accent: #8ef0a6; --accent-hover: #a8f5bb; --on-accent: #06130a; --focus: #8ef0a6; }
.t-prompt.acc-ice { --accent: #8cc8ff; --accent-hover: #a9d7ff; --on-accent: #07131f; --focus: #8cc8ff; }
.t-prompt.acc-ember { --accent: #ffa56b; --accent-hover: #ffb98c; --on-accent: #1f0d02; --focus: #ffa56b; }
.t-prompt .wrap { max-width: 760px; margin: 0 auto; padding: 0 24px; }
.t-prompt .top,
.t-prompt .buy-top {
  display: flex; align-items: center; justify-content: space-between; gap: 16px;
  padding: 18px 0; border-bottom: 1px solid var(--rule);
}
.t-prompt .top-r { display: flex; align-items: center; gap: 10px; min-width: 0; }
.t-prompt .mark { width: 32px; height: 32px; border: 1px solid var(--rule); border-radius: 0; object-fit: cover; flex: none; }
.t-prompt .prompt-glyph { color: var(--accent); font-weight: 700; }
.t-prompt .bname { font-weight: 600; font-size: 15px; letter-spacing: -.01em; }
.t-prompt .count { font-size: 13px; color: var(--muted); white-space: nowrap; }
.t-prompt .home { padding: 24px 0 48px; }
.t-prompt .cover { width: 100%; aspect-ratio: 16 / 9; object-fit: cover; border: 1px solid var(--rule); border-radius: 0; }
.t-prompt h1.title {
  font-family: var(--display); font-weight: 700; text-transform: lowercase;
  font-size: clamp(34px, 5.6vw, 56px); line-height: 1.04; letter-spacing: -.03em;
  margin: 24px 0 0; overflow-wrap: anywhere;
}
.t-prompt .listhead {
  display: flex; justify-content: space-between; align-items: baseline; gap: 12px;
  margin-top: 34px; padding-bottom: 10px; border-bottom: 1px solid var(--rule);
  font-size: 12.5px; text-transform: uppercase; letter-spacing: .08em; color: var(--ink2);
}
.t-prompt .listhead > span:last-child { color: var(--muted); letter-spacing: .02em; text-transform: none; }
.t-prompt .olist.rows { margin-top: 0; }
.t-prompt .row {
  display: grid; grid-template-columns: minmax(0, 1fr) auto; gap: 4px 24px; align-items: baseline;
  padding: 18px 12px; margin: 0 -12px; border-bottom: 1px solid var(--rule-soft);
  transition: background 140ms linear;
}
.t-prompt .row .name { font-weight: 500; font-size: 21px; line-height: 1.2; letter-spacing: -.02em; overflow-wrap: anywhere; }
.t-prompt .row .sub { margin-top: 6px; font-size: 13.5px; color: var(--muted); }
.t-prompt .row .price { font-weight: 600; font-size: 20px; line-height: 1.2; text-align: right; white-space: nowrap; font-variant-numeric: tabular-nums; }
.t-prompt .row .meta { margin-top: 6px; font-size: 12.5px; color: var(--muted); text-align: right; white-space: nowrap; }
.t-prompt a.row:hover { background: var(--surface); }
.t-prompt a.row:hover .name { color: var(--accent); }
/* alternate list layout: cards */
.t-prompt .olist.cards { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 16px; margin-top: 18px; }
.t-prompt .card { display: block; min-width: 0; background: var(--surface); border: 1px solid var(--rule); border-radius: 0; transition: border-color 140ms linear; }
.t-prompt .card .thumb { width: 100%; aspect-ratio: 3 / 2; object-fit: cover; border-bottom: 1px solid var(--rule); }
.t-prompt .card .body { padding: 16px; min-width: 0; }
.t-prompt .card .name { font-weight: 500; font-size: 19px; line-height: 1.25; letter-spacing: -.02em; overflow-wrap: anywhere; }
.t-prompt .card .sub { margin-top: 5px; font-size: 13px; color: var(--muted); }
.t-prompt .card .footrow { display: flex; justify-content: space-between; align-items: baseline; gap: 12px; margin-top: 14px; }
.t-prompt .card .price { font-weight: 600; font-size: 19px; text-align: right; white-space: nowrap; font-variant-numeric: tabular-nums; }
.t-prompt .card .meta { font-size: 12.5px; color: var(--muted); white-space: nowrap; }
.t-prompt a.card:hover { border-color: var(--accent); }
.t-prompt a.card:hover .name { color: var(--accent); }
.t-prompt .foot {
  display: flex; justify-content: space-between; align-items: center; gap: 16px; flex-wrap: wrap;
  margin-top: 44px; padding: 22px 0 36px; border-top: 1px solid var(--rule);
  font-size: 13px; color: var(--muted);
}
.t-prompt .foot a, .t-prompt .side { text-decoration: underline; text-underline-offset: 3px; }
.t-prompt .foot a:hover, .t-prompt .side:hover, .t-prompt .back:hover { color: var(--ink); }
.t-prompt .empty { padding: 26px 0; border-bottom: 1px solid var(--rule-soft); font-size: 14.5px; color: var(--muted); }

/* Prompt buy page */
.t-prompt .back { display: inline-flex; align-items: center; min-height: 24px; font-size: 14px; font-weight: 600; overflow-wrap: anywhere; }
.t-prompt .back:hover { text-decoration: underline; text-underline-offset: 3px; }
.t-prompt .buy-top .side { flex: none; font-size: 13px; color: var(--muted); }
.t-prompt .buy { padding: 26px 0 56px; }
.t-prompt .buy .cover { margin-bottom: 22px; }
.t-prompt .seller { font-size: 13px; color: var(--muted); }
.t-prompt .seller::before { content: "// "; color: var(--accent); }
.t-prompt h1.buy-title {
  font-family: var(--display); font-weight: 600; text-transform: lowercase; letter-spacing: -.03em;
  font-size: clamp(30px, 4.8vw, 46px); line-height: 1.08; margin: 10px 0 16px; overflow-wrap: anywhere;
}
.t-prompt .desc { font-size: 15.5px; line-height: 1.65; color: var(--ink2); max-width: 62ch; margin-bottom: 22px; overflow-wrap: anywhere; }
.t-prompt .gallery { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 12px; margin-bottom: 26px; }
.t-prompt .gallery img { width: 100%; aspect-ratio: 4 / 3; object-fit: cover; border: 1px solid var(--rule); border-radius: 0; }
.t-prompt .gallery.large { grid-template-columns: 1fr; }
.t-prompt .buybox { background: var(--surface); border: 1px solid var(--rule); border-radius: 0; padding: 24px; }
.t-prompt .prow { display: flex; justify-content: space-between; align-items: baseline; gap: 16px; }
.t-prompt .plabel { font-size: 12.5px; color: var(--muted); }
.t-prompt .price-lg { font-weight: 600; font-size: 42px; line-height: 1; letter-spacing: -.03em; font-variant-numeric: tabular-nums; white-space: nowrap; }
.t-prompt .pm { margin-top: 10px; padding-bottom: 16px; border-bottom: 1px solid var(--rule); font-size: 13px; color: var(--muted); }
.t-prompt .included li {
  display: flex; gap: 10px; align-items: baseline; padding: 10px 0;
  font-size: 14.5px; border-bottom: 1px solid var(--rule-soft); overflow-wrap: anywhere;
}
.t-prompt .included li:last-child { border-bottom: 0; }
.t-prompt .included li::before { content: "+"; flex: none; color: var(--accent); font-weight: 600; }
.t-prompt .buyform { margin-top: 18px; padding-top: 18px; border-top: 1px solid var(--rule); }
.t-prompt .fieldlab { display: block; margin-bottom: 6px; font-size: 12.5px; color: var(--muted); }
.t-prompt .email {
  width: 100%; height: 50px; padding: 0 14px; border-radius: 0;
  background: var(--surface-2); border: 1px solid var(--muted); color: var(--ink);
  font-family: var(--ui); font-size: 16px;
}
.t-prompt .email::placeholder { color: var(--muted); opacity: 1; }
.t-prompt .disc { margin-top: 12px; font-size: 14px; }
.t-prompt .disc summary { display: inline-flex; align-items: center; min-height: 24px; color: var(--ink2); text-decoration: underline; text-underline-offset: 3px; cursor: pointer; }
.t-prompt .disc p { margin-top: 8px; font-size: 13.5px; color: var(--muted); line-height: 1.6; }
.t-prompt .btn {
  width: 100%; height: 52px; margin-top: 20px; border: 1px solid var(--accent); border-radius: 0;
  background: var(--accent); color: var(--on-accent);
  font-family: var(--ui); font-weight: 700; font-size: 15.5px; letter-spacing: .01em; cursor: pointer;
  transition: background 140ms linear;
}
.t-prompt .btn:hover { background: var(--accent-hover); border-color: var(--accent-hover); }
.t-prompt .fine { margin-top: 12px; font-size: 12.5px; color: var(--muted); }
/* Prompt states: disabled button, paused notice, unavailable tag, blocked page */
.t-prompt .btn[disabled] { background: transparent; color: var(--muted); border: 1px dashed var(--rule); cursor: not-allowed; }
.t-prompt .paused { margin: 16px 0 0; padding: 10px 12px; border: 1px dashed var(--rule); font-size: 13.5px; color: var(--ink2); }
.t-prompt .paused b { display: block; font-weight: 600; font-size: 12px; letter-spacing: .08em; text-transform: uppercase; color: var(--accent); margin-bottom: 2px; }
.t-prompt .tag { display: inline-block; margin-top: 6px; padding: 1px 6px; border: 1px solid var(--accent); font-size: 11px; font-weight: 600; letter-spacing: .06em; text-transform: uppercase; color: var(--accent); }
.t-prompt .blocked { padding: 44px 0 8px; }
.t-prompt .blocked h1 { font-family: var(--display); font-weight: 700; font-size: 34px; line-height: 1.08; letter-spacing: -.03em; text-transform: lowercase; margin: 0 0 10px; overflow-wrap: anywhere; }
.t-prompt .blocked p { margin: 0; color: var(--ink2); font-size: 15px; max-width: 46ch; }
.t-prompt .blocked a { display: inline-block; margin-top: 18px; }


@media (max-width: 640px) {
  .t-prompt .wrap { padding: 0 18px; }
  .t-prompt .olist.cards { grid-template-columns: 1fr; }
  .t-prompt h1.title { font-size: clamp(30px, 9vw, 40px); }
  .t-prompt .buybox { padding: 20px 18px; }
  .t-prompt .price-lg { font-size: 36px; }
}

/* ═════════════════════════ STAMP — loud, poster, neobrutalist ═════════════════════════ */
.t-stamp button, .t-stamp input, .t-stamp summary { font: inherit; }
.t-stamp ul { margin: 0; padding: 0; list-style: none; }
.t-stamp p, .t-stamp h1, .t-stamp h2, .t-stamp h3 { margin: 0; }
.t-stamp {
  --bg: #fffdf7;
  --surface: #ffffff;
  --surface-2: #f4ecdc;
  --ink: #111111;
  --ink2: #2f2a26;
  --muted: #5b544c;
  --rule: #111111;
  --rule-soft: rgba(17, 17, 17, .28);
  --accent: #ff5a36;
  --accent-hover: #ff7050;
  --on-accent: #111111;
  --error: #b3260a;
  --focus: #111111;
  --display: "Anton", Impact, sans-serif;
  --ui: "Space Grotesk", system-ui, sans-serif;
  background: var(--bg);
  color: var(--ink);
  font-family: var(--ui);
  font-size: 16px;
  line-height: 1.5;
}
.t-stamp.acc-tomato { --accent: #ff5a36; --accent-hover: #ff7050; --on-accent: #111111; }
.t-stamp.acc-acid { --accent: #c6f03a; --accent-hover: #d4f660; --on-accent: #111111; }
.t-stamp.acc-bubblegum { --accent: #ff8fc7; --accent-hover: #ffa5d2; --on-accent: #111111; }
.t-stamp .wrap { max-width: 880px; margin: 0 auto; padding: 0 24px; }
.t-stamp .top,
.t-stamp .buy-top {
  display: flex; align-items: center; justify-content: space-between; gap: 16px;
  padding: 20px 0;
}
.t-stamp .top-r { display: flex; align-items: center; gap: 12px; min-width: 0; }
.t-stamp .mark {
  width: 44px; height: 44px; flex: none; object-fit: cover; border: 2px solid var(--ink);
  border-radius: 0; box-shadow: 3px 3px 0 var(--ink);
}
.t-stamp .bname { font-family: var(--display); font-weight: 400; text-transform: uppercase; font-size: 22px; letter-spacing: .01em; overflow-wrap: anywhere; }
.t-stamp .count {
  flex: none; padding: 6px 12px; border: 2px solid var(--ink); background: var(--surface);
  box-shadow: 3px 3px 0 var(--ink); font-family: var(--ui); font-weight: 700; font-size: 13px;
  text-transform: uppercase; letter-spacing: .04em; white-space: nowrap;
}
.t-stamp .home { padding: 28px 0 56px; }
.t-stamp .cover {
  width: 100%; aspect-ratio: 16 / 9; object-fit: cover; border: 2px solid var(--ink);
  border-radius: 0; box-shadow: 8px 8px 0 var(--ink);
}
.t-stamp h1.title {
  font-family: var(--display); font-weight: 400; text-transform: uppercase;
  font-size: clamp(46px, 8vw, 96px); line-height: 1.12; letter-spacing: .005em;
  margin: 30px 0 0; overflow-wrap: anywhere;
}
.t-stamp h1.title > span {
  background: var(--accent); color: var(--on-accent); padding: 3px 12px 7px;
  -webkit-box-decoration-break: clone; box-decoration-break: clone;
}
.t-stamp .listhead {
  display: flex; justify-content: space-between; align-items: baseline; gap: 12px;
  margin-top: 40px; padding-bottom: 10px; border-bottom: 2px solid var(--ink);
  font-family: var(--ui); font-weight: 700; font-size: 14px; text-transform: uppercase; letter-spacing: .06em;
}
.t-stamp .olist.cards { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 24px; margin-top: 22px; }
.t-stamp .card {
  display: block; min-width: 0; background: var(--surface); border: 2px solid var(--ink);
  border-radius: 0; box-shadow: 5px 5px 0 var(--ink);
  transition: transform 120ms ease-out, box-shadow 120ms ease-out;
}
.t-stamp .card .thumb { width: 100%; aspect-ratio: 3 / 2; object-fit: cover; border-bottom: 2px solid var(--ink); border-radius: 0; }
.t-stamp .card .body { padding: 16px 18px 18px; min-width: 0; }
.t-stamp .card .name { font-family: var(--display); font-weight: 400; text-transform: uppercase; font-size: 26px; line-height: 1.06; letter-spacing: .01em; overflow-wrap: anywhere; }
.t-stamp .card .sub { margin-top: 6px; font-size: 14.5px; font-weight: 500; color: var(--ink2); overflow-wrap: anywhere; }
.t-stamp .card .footrow { display: flex; justify-content: space-between; align-items: baseline; gap: 12px; margin-top: 14px; }
.t-stamp .card .price { font-family: var(--ui); font-weight: 700; font-size: 22px; text-align: right; white-space: nowrap; font-variant-numeric: tabular-nums; }
.t-stamp .card .meta { font-size: 13px; font-weight: 600; color: var(--muted); white-space: nowrap; text-transform: lowercase; }
.t-stamp a.card:hover { transform: translate(-3px, -3px); box-shadow: 8px 8px 0 var(--ink); }
.t-stamp a.card:hover .name { text-decoration: underline; text-decoration-thickness: 2px; text-underline-offset: 4px; text-decoration-color: var(--accent); }
/* alternate list layout: rows */
.t-stamp .olist.rows { display: grid; gap: 14px; margin-top: 22px; }
.t-stamp .row {
  display: grid; grid-template-columns: minmax(0, 1fr) auto; gap: 4px 24px; align-items: baseline;
  padding: 16px 18px; background: var(--surface); border: 2px solid var(--ink); box-shadow: 4px 4px 0 var(--ink);
  transition: transform 120ms ease-out, box-shadow 120ms ease-out;
}
.t-stamp .row .name { font-family: var(--display); font-weight: 400; text-transform: uppercase; font-size: 24px; line-height: 1.08; overflow-wrap: anywhere; }
.t-stamp .row .sub { margin-top: 4px; font-size: 14.5px; font-weight: 500; color: var(--ink2); }
.t-stamp .row .price { font-weight: 700; font-size: 21px; text-align: right; white-space: nowrap; font-variant-numeric: tabular-nums; }
.t-stamp .row .meta { margin-top: 2px; font-size: 13px; font-weight: 600; color: var(--muted); text-align: right; white-space: nowrap; }
.t-stamp a.row:hover { transform: translate(-3px, -3px); box-shadow: 7px 7px 0 var(--ink); }
.t-stamp a.row:hover .name { text-decoration: underline; text-decoration-thickness: 2px; text-underline-offset: 4px; text-decoration-color: var(--accent); }
.t-stamp .foot {
  display: flex; justify-content: space-between; align-items: center; gap: 16px; flex-wrap: wrap;
  margin-top: 52px; padding-top: 22px; border-top: 2px solid var(--ink);
  font-family: var(--ui); font-weight: 600; font-size: 13.5px; text-transform: uppercase; letter-spacing: .04em;
}
.t-stamp .foot a, .t-stamp .side { text-decoration: underline; text-underline-offset: 3px; text-decoration-thickness: 2px; }
.t-stamp .foot a:hover, .t-stamp .side:hover { background: var(--accent); color: var(--on-accent); }
.t-stamp .empty { margin-top: 22px; padding: 28px 18px; border: 2px dashed var(--ink); font-size: 15.5px; font-weight: 500; color: var(--muted); }

/* Stamp buy page */
.t-stamp .back {
  display: inline-flex; align-items: center; min-height: 36px; padding: 6px 14px;
  border: 2px solid var(--ink); background: var(--surface); box-shadow: 3px 3px 0 var(--ink);
  font-weight: 700; font-size: 13.5px; text-transform: uppercase; letter-spacing: .03em;
  overflow-wrap: anywhere; transition: transform 120ms ease-out, box-shadow 120ms ease-out;
}
.t-stamp .back:hover { transform: translate(-2px, -2px); box-shadow: 5px 5px 0 var(--ink); }
.t-stamp .buy-top .side { flex: none; font-size: 13.5px; font-weight: 600; color: var(--muted); }
.t-stamp .buy { padding: 28px 0 64px; }
.t-stamp .buy .cover { margin-bottom: 38px; }
.t-stamp .seller { font-family: var(--ui); font-weight: 700; font-size: 13.5px; text-transform: uppercase; letter-spacing: .06em; color: var(--ink2); }
.t-stamp h1.buy-title {
  font-family: var(--display); font-weight: 400; text-transform: uppercase;
  font-size: clamp(40px, 6.5vw, 76px); line-height: 1.12; letter-spacing: .005em;
  margin: 18px 0 20px; overflow-wrap: anywhere;
}
.t-stamp h1.buy-title > span {
  background: var(--accent); color: var(--on-accent); padding: 3px 10px 6px;
  -webkit-box-decoration-break: clone; box-decoration-break: clone;
}
.t-stamp .desc { font-size: 16.5px; line-height: 1.6; color: var(--ink2); font-weight: 500; max-width: 62ch; margin-bottom: 26px; overflow-wrap: anywhere; }
.t-stamp .gallery { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 20px 18px; margin-bottom: 34px; }
.t-stamp .gallery img { width: 100%; aspect-ratio: 4 / 3; object-fit: cover; border: 2px solid var(--ink); border-radius: 0; box-shadow: 4px 4px 0 var(--ink); }
.t-stamp .gallery.large { grid-template-columns: 1fr; }
.t-stamp .buybox {
  background: var(--surface); border: 2px solid var(--ink); border-radius: 0;
  box-shadow: 8px 8px 0 var(--ink); padding: 26px 26px 28px;
}
.t-stamp .prow { display: flex; justify-content: space-between; align-items: baseline; gap: 16px; }
.t-stamp .plabel { font-family: var(--ui); font-weight: 700; font-size: 13px; text-transform: uppercase; letter-spacing: .05em; }
.t-stamp .price-lg { font-family: var(--display); font-weight: 400; font-size: 54px; line-height: 1; letter-spacing: .01em; font-variant-numeric: tabular-nums; white-space: nowrap; }
.t-stamp .pm { margin-top: 10px; padding-bottom: 16px; border-bottom: 2px solid var(--ink); font-size: 14.5px; font-weight: 600; color: var(--ink2); }
.t-stamp .included { margin-top: 4px; }
.t-stamp .included li {
  display: flex; gap: 12px; align-items: baseline; padding: 10px 0;
  font-size: 15.5px; font-weight: 500; border-bottom: 1px solid var(--rule-soft); overflow-wrap: anywhere;
}
.t-stamp .included li:last-child { border-bottom: 0; }
.t-stamp .included li::before { content: ""; flex: none; width: 10px; height: 10px; background: var(--accent); border: 1.5px solid var(--ink); transform: translateY(-1px); }
.t-stamp .buyform { margin-top: 20px; padding-top: 20px; border-top: 2px solid var(--ink); }
.t-stamp .fieldlab { display: block; margin-bottom: 6px; font-size: 13px; font-weight: 700; text-transform: uppercase; letter-spacing: .04em; }
.t-stamp .email {
  width: 100%; height: 50px; padding: 0 14px; border: 2px solid var(--ink); border-radius: 0;
  background: var(--surface-2); color: var(--ink); font-family: var(--ui); font-weight: 500; font-size: 16px;
}
.t-stamp .email::placeholder { color: var(--muted); opacity: 1; }
.t-stamp .disc { margin-top: 14px; font-size: 15px; }
.t-stamp .disc summary { display: inline-flex; align-items: center; min-height: 24px; font-weight: 600; text-decoration: underline; text-underline-offset: 3px; text-decoration-thickness: 2px; cursor: pointer; }
.t-stamp .disc p { margin-top: 8px; font-size: 14px; color: var(--muted); line-height: 1.55; }
.t-stamp .btn {
  width: 100%; height: 52px; margin-top: 22px; border: 2px solid var(--ink); border-radius: 0;
  background: var(--accent); color: var(--on-accent); box-shadow: 4px 4px 0 var(--ink);
  font-family: var(--ui); font-weight: 700; font-size: 16.5px; text-transform: uppercase; letter-spacing: .04em; cursor: pointer;
  transition: transform 120ms ease-out, box-shadow 120ms ease-out, background 120ms ease-out;
}
.t-stamp .btn:hover { background: var(--accent-hover); transform: translate(-2px, -2px); box-shadow: 6px 6px 0 var(--ink); }
.t-stamp .btn:active { transform: translate(2px, 2px); box-shadow: 2px 2px 0 var(--ink); }
.t-stamp .fine { margin-top: 14px; font-size: 12.5px; font-weight: 500; color: var(--muted); }
/* Stamp states: disabled button, paused notice, unavailable tag, blocked page */
.t-stamp .btn[disabled] { background: transparent; color: var(--muted); border: 2px dashed var(--rule); box-shadow: none; cursor: not-allowed; }
.t-stamp .btn[disabled]:hover, .t-stamp .btn[disabled]:active { background: transparent; transform: none; box-shadow: none; }
.t-stamp .paused { margin: 16px 0 0; padding: 12px 14px; border: 2px dashed var(--ink); font-size: 14.5px; font-weight: 500; color: var(--ink2); }
.t-stamp .paused b { display: block; font-family: var(--ui); font-weight: 700; font-size: 13px; letter-spacing: .04em; text-transform: uppercase; color: var(--ink); margin-bottom: 2px; }
.t-stamp .tag { display: inline-block; margin-top: 6px; padding: 2px 8px; background: var(--accent); color: var(--on-accent); border: 2px solid var(--ink); font-weight: 700; font-size: 11px; letter-spacing: .05em; text-transform: uppercase; }
.t-stamp .blocked { padding: 44px 0 8px; }
.t-stamp .blocked h1 { font-family: var(--display); font-weight: 400; font-size: 44px; line-height: 1.12; letter-spacing: .005em; text-transform: uppercase; margin: 0 0 12px; overflow-wrap: anywhere; }
.t-stamp .blocked p { margin: 0; color: var(--ink2); font-size: 15.5px; font-weight: 500; max-width: 46ch; }
.t-stamp .blocked a { margin-top: 20px; }


@media (max-width: 680px) {
  .t-stamp .wrap { padding: 0 18px; }
  .t-stamp .olist.cards { grid-template-columns: 1fr; }
  .t-stamp h1.title { font-size: clamp(42px, 13vw, 64px); }
  .t-stamp .buybox { padding: 20px 18px; box-shadow: 6px 6px 0 var(--ink); }
  .t-stamp .price-lg { font-size: 44px; }
}


/* ───────────── Variants for Slip, Exhibit, Index (same closed toggles) ───────────── */
/* Slip: Offer list cards */
.t-slip .olist.cards { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 20px; margin-top: 14px; }
.t-slip .card { display: block; min-width: 0; background: var(--surface); border: 1px solid var(--ink); border-radius: 0; }
.t-slip .card .thumb { width: 100%; aspect-ratio: 3 / 2; object-fit: cover; border-bottom: 1px solid var(--ink); }
.t-slip .card .body { padding: 14px 16px 16px; min-width: 0; }
.t-slip .card .name { font-family: var(--display); font-weight: 500; font-size: 24px; line-height: 1.12; letter-spacing: -.01em; overflow-wrap: anywhere; }
.t-slip .card .sub { margin-top: 4px; font-size: 14px; color: var(--muted); }
.t-slip .card .footrow { display: flex; justify-content: space-between; align-items: baseline; gap: 12px; margin-top: 12px; }
.t-slip .card .price { font-family: var(--display); font-weight: 500; font-size: 22px; line-height: 1.1; text-align: right; white-space: nowrap; font-variant-numeric: tabular-nums; }
.t-slip .card .meta { font-family: var(--mono); font-size: 11px; letter-spacing: .04em; text-transform: uppercase; color: var(--muted); white-space: nowrap; }
.t-slip a.card:hover .name { text-decoration: underline; text-decoration-thickness: 1.5px; text-underline-offset: 4px; text-decoration-color: var(--accent); }
.t-slip .card .tag { display: inline-block; margin-top: 6px; font-family: var(--mono); font-size: 11px; letter-spacing: .1em; text-transform: uppercase; color: var(--accent); border: 1px solid var(--accent); padding: 2px 6px; }
@media (max-width: 560px) {
  .t-slip .olist.cards { grid-template-columns: 1fr; }
  .t-slip .card .name { font-size: 23px; }
}

/* Exhibit: Offer list rows */
.t-exhibit .olist.rows { display: grid; margin: 0; }
.t-exhibit .row { display: grid; grid-template-columns: minmax(0, 1fr) auto; gap: 4px 24px; align-items: baseline; padding: 18px 0; border-bottom: 1px solid var(--rule-soft); }
.t-exhibit .row .name { font-family: var(--display); font-weight: 400; font-size: 20px; line-height: 1.12; letter-spacing: .01em; text-transform: uppercase; overflow-wrap: anywhere; }
.t-exhibit .row .sub { margin-top: 5px; font-family: var(--mono); font-size: 11.5px; letter-spacing: .03em; color: var(--muted); }
.t-exhibit .row .price { font-weight: 800; font-size: 20px; line-height: 1.2; text-align: right; white-space: nowrap; font-variant-numeric: tabular-nums; }
.t-exhibit a.row:hover .name { text-decoration: underline; text-decoration-thickness: 2px; text-underline-offset: 4px; text-decoration-color: var(--accent); }
.t-exhibit .row .tag { display: inline-block; margin-top: 7px; padding: 2px 7px; background: var(--accent); color: var(--on-accent); font-family: var(--mono); font-size: 10.5px; font-weight: 500; letter-spacing: .08em; text-transform: uppercase; }
@media (max-width: 760px) { .t-exhibit .row .name { font-size: 18px; } }

/* Index: Offer list cards */
.t-index .olist.cards { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 14px; margin-top: 14px; }
.t-index .card { display: block; min-width: 0; background: var(--surface); border: 1px solid var(--rule); border-radius: 12px; overflow: hidden; transition: background .16s ease; }
.t-index .card .thumb { width: 100%; height: auto; aspect-ratio: 4 / 3; object-fit: cover; border-radius: 0; border-bottom: 1px solid var(--rule); background: var(--rule-soft); }
.t-index .card .body { padding: 12px 14px 14px; min-width: 0; }
.t-index .card .name { font-weight: 600; font-size: 16px; line-height: 1.25; letter-spacing: -.01em; overflow-wrap: anywhere; }
.t-index .card .line { margin-top: 3px; font-size: 13.5px; color: var(--muted); }
.t-index .card .footrow { display: flex; justify-content: space-between; align-items: baseline; gap: 12px; margin-top: 10px; }
.t-index .card .p { font-weight: 700; font-size: 16px; font-variant-numeric: tabular-nums; letter-spacing: -.01em; white-space: nowrap; }
.t-index .card .m { font-family: var(--mono); font-size: 11px; color: var(--muted); white-space: nowrap; }
.t-index a.card:hover { background: var(--surface-2); }
.t-index a.card:hover .name { color: var(--accent); }
.t-index .card .tag { margin-left: 6px; }
@media (max-width: 720px) {
  .t-index .olist.cards { grid-template-columns: 1fr; }
}

/* Gallery layout: large (one column). Slip, Exhibit and Pillow use 16:10 tiles; Index, Prompt and Stamp keep 4:3. */
.t-slip .gallery.large { grid-template-columns: 1fr; }
.t-slip .gallery.large img { aspect-ratio: 16 / 10; }
.t-exhibit .gal.large { grid-template-columns: 1fr; }
.t-exhibit .gal.large img { aspect-ratio: 16 / 10; }
.t-index .gal.large { grid-template-columns: 1fr; }

/* Typographic cover (Cover style: type). Decorative duplicate, aria-hidden="true"; the real h1 stays below. */
.t-slip .cover-type { position: relative; display: flex; align-items: center; justify-content: center; padding: 24px; background: var(--surface); color: var(--ink); font-family: var(--display); font-weight: 500; font-size: clamp(32px, 5vw, 56px); line-height: 1.05; letter-spacing: -.015em; text-align: center; }
.t-slip .cover-type::before { content: ""; position: absolute; inset: 12px; border: 1px solid var(--rule-soft); pointer-events: none; }
.t-slip .cover-type span { position: relative; max-width: 100%; overflow-wrap: anywhere; }
.t-pillow .cover-type { display: flex; align-items: center; justify-content: center; padding: 24px; background: var(--surface); color: var(--ink); font-family: var(--display); font-weight: 700; font-size: clamp(32px, 5vw, 54px); line-height: 1.04; letter-spacing: -.025em; text-align: center; }
.t-pillow .cover-type span { max-width: 100%; overflow-wrap: anywhere; }
.t-prompt .cover-type { display: flex; align-items: flex-end; justify-content: flex-start; padding: 28px; background: var(--surface); color: var(--ink); font-family: var(--display); font-weight: 600; font-size: clamp(28px, 4.6vw, 46px); line-height: 1.08; letter-spacing: -.03em; text-transform: lowercase; }
.t-prompt .cover-type span { max-width: 100%; overflow-wrap: anywhere; }
.t-prompt .cover-type span::before { content: "> "; color: var(--muted); }
.t-stamp .cover-type { display: flex; align-items: center; justify-content: center; padding: 24px; background: var(--bg); color: var(--ink); font-family: var(--display); font-weight: 400; font-size: clamp(38px, 6.5vw, 78px); line-height: 1.12; letter-spacing: .005em; text-transform: uppercase; text-align: center; }
.t-stamp .cover-type span { display: block; max-width: 100%; padding: 3px 14px 8px; background: var(--accent); color: var(--on-accent); -webkit-box-decoration-break: clone; box-decoration-break: clone; overflow-wrap: anywhere; }
.t-index .banner.cover-type { display: flex; align-items: center; justify-content: center; padding: 20px 24px; background: var(--surface); color: var(--ink); font-family: var(--display); font-weight: 800; font-size: clamp(24px, 3.8vw, 38px); line-height: 1.08; letter-spacing: -.025em; text-align: center; }
.t-index .banner.cover-type span { max-width: 100%; overflow-wrap: anywhere; }
@media (max-width: 560px) {
  .t-slip .cover-type { padding: 16px; }
  .t-slip .cover-type::before { inset: 8px; }
  .t-pillow .cover-type { padding: 18px; font-size: clamp(26px, 8vw, 36px); }
}
@media (max-width: 640px) {
  .t-prompt .cover-type { padding: 20px; font-size: clamp(24px, 7vw, 34px); }
}
@media (max-width: 680px) {
  .t-stamp .cover-type { padding: 18px; font-size: clamp(34px, 10vw, 56px); }
}
@media (max-width: 720px) {
  .t-index .banner.cover-type { padding: 16px 18px; font-size: clamp(20px, 6vw, 28px); }
}

/* Motion: Exhibit card zoom, Index row/card tint, Pillow card lift, Prompt row tint and card border, Stamp hard-shadow shift; none under reduced motion. */
@media (prefers-reduced-motion: reduce) {
  *, *::before, *::after { transition: none !important; animation: none !important; scroll-behavior: auto !important; }
  .t-exhibit a.card:hover .img { transform: none; }
  .t-pillow a.card:hover, .t-stamp a.card:hover, .t-stamp a.row:hover, .t-stamp .back:hover, .t-stamp .btn:hover, .t-stamp .btn:active { transform: none !important; }
  .t-stamp .btn[disabled]:hover { transform: none !important; box-shadow: none !important; }
}


/* Native video (Exhibit): controls come from the browser; poster is the cover. */
.t-exhibit .vplayer { width: 100%; height: 100%; display: block; object-fit: cover; background: #000; }

/* Placeholders keep their token colour in every engine. */
::placeholder { opacity: 1; }

/* Error state: fixed theme error colour for border, ring and message (not the chosen accent). */
.t-slip .errmsg, .t-exhibit .errmsg, .t-index .errmsg, .t-pillow .errmsg, .t-prompt .errmsg, .t-stamp .errmsg { margin: 6px 0 0; font-size: 12.5px; font-weight: 500; color: var(--error); }
.t-slip input.email[aria-invalid="true"], .t-exhibit .buybox input.email[aria-invalid="true"], .t-index .buybox input.email[aria-invalid="true"], .t-pillow .email[aria-invalid="true"], .t-prompt .email[aria-invalid="true"], .t-stamp .email[aria-invalid="true"] { border-color: var(--error); box-shadow: 0 0 0 1px var(--error); }

/* Links and disclosure summaries keep a 24px target. */
.t-slip .back, .t-slip .buy-top .side, .t-slip .foot a, .t-slip details.disc summary,
.t-exhibit .back, .t-exhibit .top .side, .t-exhibit .foot a, .t-exhibit details.disc summary,
.t-index .back, .t-index .buy-top .side, .t-index .foot a, .t-index details.disc summary,
.t-pillow .side, .t-pillow .foot a, .t-pillow details.disc summary,
.t-prompt .side, .t-prompt .foot a,
.t-stamp .side, .t-stamp .foot a { display: inline-flex; align-items: center; min-height: 24px; }

.t-slip, .t-exhibit, .t-index, .t-pillow, .t-prompt, .t-stamp { overflow-wrap: anywhere; }
.t-exhibit .intro, .t-exhibit .more, .t-exhibit .buybox, .t-index .buybox, .t-index .intro, .t-index .more,
.t-pillow .card .body, .t-pillow .row > *, .t-prompt .card .body, .t-prompt .row > *, .t-stamp .card .body, .t-stamp .row > * { min-width: 0; }
.t-exhibit .sechead, .t-slip .listhead, .t-prompt .listhead, .t-stamp .listhead { flex-wrap: wrap; gap: 4px 16px; }
.t-exhibit .sechead h2, .t-exhibit .sechead span, .t-slip .listhead span, .t-exhibit .sechead, .t-prompt .listhead > *, .t-stamp .listhead > * { min-width: 0; }
/* Long content wraps inside its own column; nothing overflows at 320px. */
.t-slip .top-r, .t-slip .row > *, .t-exhibit .brand, .t-exhibit .card .body > *, .t-index .brand, .t-index .row > *,
.t-pillow .listhead > *, .t-prompt .top-r, .t-prompt .top > *, .t-stamp .top-r, .t-stamp .top > * { min-width: 0; }
.t-slip h1.title, .t-slip h1.buy-title, .t-slip .row .name, .t-slip .bname, .t-slip .desc, .t-slip .included li, .t-slip .back, .t-slip .side, .t-slip .foot span,
.t-exhibit h1.title, .t-exhibit .buyhero h1, .t-exhibit .card h3, .t-exhibit .brand .bname, .t-exhibit .desc, .t-exhibit .get li, .t-exhibit .back, .t-exhibit .side, .t-exhibit .foot span,
.t-index h1.title, .t-index .head h1, .t-index .row .name, .t-index .brand b, .t-index .desc, .t-index .get li, .t-index .back, .t-index .side, .t-index .foot span,
.t-pillow h1.title, .t-pillow h1.buy-title, .t-pillow .name, .t-pillow .bname, .t-pillow .desc, .t-pillow .included li, .t-pillow .back, .t-pillow .side, .t-pillow .foot span, .t-pillow .blocked h1,
.t-prompt h1.title, .t-prompt h1.buy-title, .t-prompt .name, .t-prompt .bname, .t-prompt .desc, .t-prompt .included li, .t-prompt .back, .t-prompt .side, .t-prompt .foot span, .t-prompt .blocked h1,
.t-stamp h1.title, .t-stamp h1.buy-title, .t-stamp .name, .t-stamp .bname, .t-stamp .desc, .t-stamp .included li, .t-stamp .back, .t-stamp .side, .t-stamp .foot span, .t-stamp .blocked h1 { overflow-wrap: anywhere; }


/* Server-rendered storefront additions. Same theme tokens and rules. */
.t-exhibit .row .meta {
  margin-top: 2px; font-family: var(--mono); font-size: 11.5px;
  color: var(--muted); text-align: right; letter-spacing: .03em;
}
.t-slip .off .price, .t-exhibit .off .price, .t-index .off .price,
.t-index .off .p, .t-pillow .off .price, .t-prompt .off .price,
.t-stamp .off .price { color: var(--muted); }
.t-index .off .tag { margin-left: 0; margin-top: 4px; }

/* Slip states (states.html). */
.t-slip .blocked { padding: 44px 0 8px; }
.t-slip .blocked h1 {
  font-family: var(--display); font-weight: 500; font-size: 34px;
  line-height: 1.08; letter-spacing: -.01em; margin: 0 0 10px;
  overflow-wrap: anywhere;
}
.t-slip .blocked p { margin: 0; color: var(--ink2); font-size: 15px; max-width: 42ch; }
.t-slip .blocked a { display: inline-block; margin-top: 18px; }
.t-slip .blocked .back, .t-exhibit .blocked .back, .t-index .blocked .back,
.t-pillow .blocked .back, .t-prompt .blocked .back, .t-stamp .blocked .back {
  display: inline-flex; align-items: center; min-height: 24px;
}
.t-slip .home .foot, .t-index .foot, .t-exhibit .foot { margin-top: 0; }
.t-exhibit .foot { margin-top: 44px; }

/* Wrapper blocks around video and gallery slots. */
.t-slip .vblock, .t-slip .gblock, .t-exhibit .vblock, .t-exhibit .gblock,
.t-index .vblock, .t-index .gblock, .t-pillow .vblock, .t-pillow .gblock,
.t-prompt .vblock, .t-prompt .gblock, .t-stamp .vblock, .t-stamp .gblock { min-width: 0; }


/* Coupon entry: live buy page disclosure (reuses the .buyer-coupon classes). */
.t-slip details.buyer-coupon,
.t-exhibit .buybox details.buyer-coupon,
.t-index .buybox details.buyer-coupon,
.t-pillow details.buyer-coupon,
.t-prompt details.buyer-coupon,
.t-stamp details.buyer-coupon { margin: 10px 0 0; padding: 0; border: 0; }
.t-pillow details.buyer-coupon, .t-prompt details.buyer-coupon { margin-top: 12px; }
.t-stamp details.buyer-coupon { margin-top: 14px; }
.t-slip .buyer-coupon-row, .t-exhibit .buyer-coupon-row, .t-index .buyer-coupon-row,
.t-pillow .buyer-coupon-row, .t-prompt .buyer-coupon-row, .t-stamp .buyer-coupon-row {
  display: flex; flex-wrap: wrap; align-items: flex-end; gap: 8px; margin-top: 8px;
}
.t-slip .buyer-coupon-row label, .t-exhibit .buyer-coupon-row label, .t-index .buyer-coupon-row label,
.t-pillow .buyer-coupon-row label, .t-prompt .buyer-coupon-row label, .t-stamp .buyer-coupon-row label {
  flex: 1 1 100%; margin-bottom: 0;
}
.t-slip .buyer-coupon-row input, .t-exhibit .buyer-coupon-row input, .t-index .buyer-coupon-row input,
.t-pillow .buyer-coupon-row input, .t-prompt .buyer-coupon-row input, .t-stamp .buyer-coupon-row input {
  flex: 1 1 140px; min-width: 0; width: auto; height: 48px; padding: 0 12px;
  color: var(--ink); font-family: var(--mono); font-size: 16px;
  letter-spacing: normal; text-transform: none;
}
.t-slip .buyer-coupon-row button, .t-exhibit .buyer-coupon-row button, .t-index .buyer-coupon-row button,
.t-pillow .buyer-coupon-row button, .t-prompt .buyer-coupon-row button, .t-stamp .buyer-coupon-row button {
  flex: none; height: 48px; min-height: 44px; margin: 0; padding: 0 16px;
  background: var(--surface-2); color: var(--ink); border: 1px solid var(--rule);
  font-family: var(--ui); font-weight: 700; font-size: 13px; letter-spacing: .04em; cursor: pointer;
}
.t-slip .buyer-coupon-row input { background: var(--bg); border: 1px solid var(--ink); border-radius: 0; }
.t-slip .buyer-coupon-row button { background: var(--surface); border: 1px solid var(--ink); border-radius: 0; font-family: var(--mono); font-size: 12px; letter-spacing: .08em; text-transform: uppercase; }
.t-slip .buyer-coupon-row button:hover:not(:disabled) { background: var(--ink); color: var(--surface); }
.t-exhibit .buyer-coupon-row input { background: var(--surface-2); border: 1px solid var(--muted); border-radius: 2px; }
.t-exhibit .buyer-coupon-row button { border-radius: 2px; text-transform: uppercase; letter-spacing: .06em; }
.t-exhibit .buyer-coupon-row button:hover:not(:disabled) { border-color: var(--ink); }
.t-index .buyer-coupon-row input { background: var(--surface-2); border: 1px solid var(--muted); border-radius: 8px; }
.t-index .buyer-coupon-row button { border-radius: 8px; font-weight: 600; letter-spacing: 0; }
.t-index .buyer-coupon-row button:hover:not(:disabled) { border-color: var(--ink2); }
.t-pillow .buyer-coupon-row input { height: 52px; padding: 0 16px; background: var(--surface-2); border: 1.5px solid var(--muted); border-radius: 16px; }
.t-pillow .buyer-coupon-row button { height: 52px; padding: 0 20px; background: var(--surface); border: 1.5px solid var(--rule); border-radius: 999px; }
.t-pillow .buyer-coupon-row button:hover:not(:disabled) { background: var(--surface-2); }
.t-prompt .buyer-coupon-row input { height: 50px; padding: 0 14px; background: var(--surface-2); border: 1px solid var(--muted); border-radius: 0; }
.t-prompt .buyer-coupon-row button { height: 50px; border-radius: 0; }
.t-prompt .buyer-coupon-row button:hover:not(:disabled) { border-color: var(--accent); }
.t-stamp .buyer-coupon-row input { height: 50px; padding: 0 14px; background: var(--surface-2); border: 2px solid var(--ink); border-radius: 0; }
.t-stamp .buyer-coupon-row button { height: 50px; background: var(--surface); border: 2px solid var(--ink); border-radius: 0; box-shadow: 2px 2px 0 var(--ink); text-transform: uppercase; letter-spacing: .04em; }
.t-slip .buyer-coupon-row button[disabled], .t-exhibit .buyer-coupon-row button[disabled], .t-index .buyer-coupon-row button[disabled],
.t-pillow .buyer-coupon-row button[disabled], .t-prompt .buyer-coupon-row button[disabled], .t-stamp .buyer-coupon-row button[disabled] {
  background: transparent; color: var(--muted); border: 1px dashed var(--rule); box-shadow: none; cursor: not-allowed; opacity: 1;
}
.t-slip details.disc p.buyer-coupon-ok, .t-exhibit .buybox details.disc p.buyer-coupon-ok, .t-index .buybox details.disc p.buyer-coupon-ok,
.t-pillow details.disc p.buyer-coupon-ok, .t-prompt details.disc p.buyer-coupon-ok, .t-stamp details.disc p.buyer-coupon-ok {
  margin: 8px 0 0; font-size: 12.5px; line-height: 18px; font-weight: 500; color: var(--ink2);
}
.t-slip details.disc p.buyer-coupon-error, .t-exhibit .buybox details.disc p.buyer-coupon-error, .t-index .buybox details.disc p.buyer-coupon-error,
.t-pillow details.disc p.buyer-coupon-error, .t-prompt details.disc p.buyer-coupon-error, .t-stamp details.disc p.buyer-coupon-error {
  margin: 8px 0 0; font-size: 12.5px; line-height: 18px; font-weight: 500; color: var(--error);
}
`;
