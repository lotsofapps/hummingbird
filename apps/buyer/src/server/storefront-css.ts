export const storefrontCss = `/* Marketplace mockups — three fresh buyer-facing themes.
   Not tied to any existing Hummingbird or console stylesheet.
   Themes: .t-slip (default), .t-exhibit, .t-index.
   Accent options inside each theme: .acc-<name> alongside the theme class.
   Only accent, accent-hover, on-accent and (Exhibit, Index) focus change. */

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
.t-slip .olist a.row {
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
.t-exhibit a.card { position: relative; display: block; background: var(--surface); border: 1px solid var(--rule); overflow: hidden; }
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
.t-index a.row { display: grid; grid-template-columns: 56px minmax(0, 1fr) auto; gap: 16px; align-items: center; padding: 14px 16px; border-bottom: 1px solid var(--rule-soft); transition: background .16s ease; }
.t-index a.row:last-child { border-bottom: 0; }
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
  .t-index a.row { grid-template-columns: 48px minmax(0, 1fr) auto; gap: 12px; padding: 12px 12px; }
  .t-index .thumb { width: 48px; height: 48px; }
  .t-index .row .line { font-size: 12.5px; }
  .t-index .banner { aspect-ratio: 2.4 / 1; }
  .t-index .foot { padding-left: 18px; padding-right: 18px; }
}

/* Motion: only Exhibit card zoom and Index row tint animate; none under reduced motion. */
@media (prefers-reduced-motion: reduce) {
  *, *::before, *::after { transition: none !important; animation: none !important; scroll-behavior: auto !important; }
  .t-exhibit a.card:hover .img { transform: none; }
}


/* Missing offer cover in the Index list: the thumbnail cell is removed. */
.t-index a.row.nothumb { grid-template-columns: minmax(0, 1fr) auto; }

/* Native video (Exhibit): controls come from the browser; poster is the cover. */
.t-exhibit .vplayer { width: 100%; height: 100%; display: block; object-fit: cover; background: #000; }

/* Placeholders keep their token colour in every engine. */
::placeholder { opacity: 1; }

/* Error state: fixed theme error colour for border, ring and message (not the chosen accent). */
.t-slip .errmsg, .t-exhibit .errmsg, .t-index .errmsg { margin: 6px 0 0; font-size: 12.5px; font-weight: 500; color: var(--error); }
.t-slip input.email[aria-invalid="true"], .t-exhibit .buybox input.email[aria-invalid="true"], .t-index .buybox input.email[aria-invalid="true"] { border-color: var(--error); box-shadow: 0 0 0 1px var(--error); }

/* Links and disclosure summaries keep a 24px target. */
.t-slip .back, .t-slip .buy-top .side, .t-slip .foot a, .t-slip details.disc summary,
.t-exhibit .back, .t-exhibit .top .side, .t-exhibit .foot a, .t-exhibit details.disc summary,
.t-index .back, .t-index .buy-top .side, .t-index .foot a, .t-index details.disc summary { display: inline-flex; align-items: center; min-height: 24px; }

.t-slip, .t-exhibit, .t-index { overflow-wrap: anywhere; }
.t-exhibit .intro, .t-exhibit .more, .t-exhibit .buybox, .t-index .buybox, .t-index .intro, .t-index .more { min-width: 0; }
.t-exhibit .sechead, .t-slip .listhead { flex-wrap: wrap; gap: 4px 16px; }
.t-exhibit .sechead h2, .t-exhibit .sechead span, .t-slip .listhead span, .t-exhibit .sechead { min-width: 0; }
/* Long content wraps inside its own column; nothing overflows at 320px. */
.t-slip .top-r, .t-slip .row > *, .t-exhibit .brand, .t-exhibit .card .body > *, .t-index .brand, .t-index a.row > * { min-width: 0; }
.t-slip h1.title, .t-slip h1.buy-title, .t-slip .row .name, .t-slip .bname, .t-slip .desc, .t-slip .included li, .t-slip .back, .t-slip .side, .t-slip .foot span,
.t-exhibit h1.title, .t-exhibit .buyhero h1, .t-exhibit .card h3, .t-exhibit .brand .bname, .t-exhibit .desc, .t-exhibit .get li, .t-exhibit .back, .t-exhibit .side, .t-exhibit .foot span,
.t-index h1.title, .t-index .head h1, .t-index .row .name, .t-index .brand b, .t-index .desc, .t-index .get li, .t-index .back, .t-index .side, .t-index .foot span { overflow-wrap: anywhere; }


/* Server-rendered storefront additions. Same theme tokens and rules. */
.t-slip .olist .row.off {
  display: grid; grid-template-columns: minmax(0, 1fr) auto; gap: 4px 24px;
  align-items: baseline; padding: 18px 0; border-bottom: 1px solid var(--rule-soft);
}
.t-slip .row.off .price { color: var(--muted); }
.t-exhibit .card.off {
  position: relative; display: block; background: var(--surface);
  border: 1px solid var(--rule); overflow: hidden;
}
.t-exhibit .card.off .imgwrap { overflow: hidden; }
.t-exhibit .card.off .img { width: 100%; aspect-ratio: 3 / 2; object-fit: cover; }
.t-exhibit .card.off .price { color: var(--muted); }
.t-exhibit .card.off .body {
  display: flex; justify-content: space-between; align-items: baseline;
  gap: 16px; padding: 16px 18px 18px;
}
.t-exhibit .card.off h3 {
  margin: 0; font-family: var(--display); font-weight: 400; font-size: 22px;
  line-height: 1.1; text-transform: uppercase; letter-spacing: .01em;
}
.t-exhibit .card.off .meta {
  margin: 6px 0 0; font-family: var(--mono); font-size: 11.5px;
  color: var(--muted); letter-spacing: .03em;
}
.t-index .list .row.off {
  display: grid; grid-template-columns: 56px minmax(0, 1fr) auto; gap: 16px;
  align-items: center; padding: 14px 16px; border-bottom: 1px solid var(--rule-soft);
}
.t-index .list .row.off:last-child { border-bottom: 0; }
.t-index .list .row.off.nothumb { grid-template-columns: minmax(0, 1fr) auto; }
.t-index .row.off .tag { margin-left: 0; margin-top: 4px; }
.t-index .row.off .p { color: var(--muted); }
.t-slip .blocked, .t-exhibit .blocked, .t-index .blocked { padding: 44px 0 8px; }
.t-slip .blocked h1 {
  font-family: var(--display); font-weight: 500; font-size: 34px;
  line-height: 1.08; margin: 0 0 10px;
}
.t-slip .blocked p { margin: 0; color: var(--ink2); font-size: 15px; max-width: 42ch; }
.t-slip .blocked a { display: inline-block; margin-top: 18px; }
.t-exhibit .blocked h1 {
  font-family: var(--display); font-weight: 400; text-transform: uppercase;
  font-size: clamp(34px, 5vw, 56px); line-height: 1; margin: 0 0 12px;
}
.t-exhibit .blocked p { margin: 0; color: var(--ink2); font-size: 16px; max-width: 48ch; }
.t-exhibit .blocked a { display: inline-flex; align-items: center; min-height: 24px; margin-top: 18px; font-family: var(--mono); font-size: 11.5px; letter-spacing: .1em; text-transform: uppercase; color: var(--accent); }
.t-index .blocked h1 {
  font-family: var(--display); font-weight: 800; font-size: 30px;
  line-height: 1.05; letter-spacing: -.02em; margin: 0 0 8px;
}
.t-index .blocked p { margin: 0; color: var(--ink2); font-size: 15px; max-width: 46ch; }
.t-index .blocked a { display: inline-flex; align-items: center; min-height: 24px; margin-top: 18px; color: var(--accent); }
.t-slip .blocked .back, .t-exhibit .blocked .back, .t-index .blocked .back { display: inline-flex; align-items: center; min-height: 24px; }
.t-slip .home .foot, .t-exhibit .foot, .t-index .foot { margin-top: 0; }
.t-slip .home .foot { margin-top: 22px; }
.t-exhibit .foot { margin-top: 44px; }
.t-index .foot { margin-top: 0; }
.t-slip .vblock, .t-slip .gblock, .t-exhibit .vblock, .t-exhibit .gblock, .t-index .vblock, .t-index .gblock { min-width: 0; }
`;
