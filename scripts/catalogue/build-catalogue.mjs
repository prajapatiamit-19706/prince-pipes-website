#!/usr/bin/env node
/**
 * Prince Pipes & Fittings — Product Catalogue generator.
 *
 * Builds a print-ready A4 catalogue from the site's own data (src/data/*.json)
 * and images (public/), styled to match the website theme, then renders it to
 * PDF with headless Chrome/Edge.
 *
 *   npm run catalogue
 *
 * Env overrides:
 *   CATALOGUE_BUILD_DIR  scratch dir for resized images / HTML / Chrome profile
 *                        (default: <os tmp>/ppf-catalogue-build)
 *   CHROME_PATH          path to chrome.exe / msedge.exe / chromium
 *   CATALOGUE_SKIP_PDF=1 only write the HTML (useful for layout debugging)
 */
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath, pathToFileURL } from 'node:url';
import sharp from 'sharp';

sharp.concurrency(1);
sharp.cache(false);

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, '../..');
const PUBLIC = path.join(ROOT, 'public');
const DATA = path.join(ROOT, 'src/data');
const BUILD = path.resolve(process.env.CATALOGUE_BUILD_DIR || path.join(os.tmpdir(), 'ppf-catalogue-build'));
const IMG_DIR = path.join(BUILD, 'img');
const OUTPUTS = [
  path.join(PUBLIC, 'catalogue_pdf', 'PPF CATALOGUE.pdf'),
  path.join(PUBLIC, 'PDFs', 'PPF CATALOGUE.pdf'),
];
const YEAR = new Date().getFullYear();

fs.mkdirSync(IMG_DIR, { recursive: true });

const readJSON = (f) => JSON.parse(fs.readFileSync(path.join(DATA, f), 'utf8'));
const catalog = readJSON('products.json').catalog;
const company = readJSON('company.json');
const about = readJSON('about-us-master.json');
const materialMaster = readJSON('materialMaster.json');
const quality = readJSON('quality.json').page;
const manufacturing = readJSON('manufacturing.json');
const machines = readJSON('machines.json');
const industries = readJSON('industries.json');
const categoriesMeta = readJSON('categories.json');

/* ------------------------------------------------------------------ helpers */

const esc = (v) =>
  String(v ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');

const isEmpty = (v) =>
  v == null || v === '' || (Array.isArray(v) && v.length === 0) ||
  (typeof v === 'object' && !Array.isArray(v) && Object.keys(v).length === 0);

function fmt(v) {
  if (Array.isArray(v)) return v.map(fmt).join(', ');
  if (v && typeof v === 'object') {
    // e.g. heatTreatment {type, cooling, condition, time, temperature[]}
    return Object.entries(v)
      .map(([k, x]) => `${humanize(k)}: ${fmt(x).replace(/, /g, ' / ')}`)
      .join(' · ');
  }
  return String(v);
}

const humanize = (k) =>
  k.replace(/([a-z])([A-Z0-9])/g, '$1 $2').replace(/^./, (c) => c.toUpperCase());

const SPEC_LABELS = {
  material: 'Material',
  grades: 'Grades',
  specifications: 'Specifications',
  materialStandards: 'Material Standards',
  UNS: 'UNS',
  sizeRange: 'Size Range',
  additionalSizes: 'Size Notes',
  tubeOD: 'Tube OD',
  schedule: 'Schedule',
  pressureClass: 'Pressure Class',
  pressureRatings: 'Pressure Rating',
  class: 'Class',
  pnRating: 'PN Rating',
  standards: 'Standards',
  connection: 'Connection',
  ends: 'Ends',
  threadType: 'Thread Type',
  faceType: 'Face Type',
  bendingRadius: 'Bending Radius',
  finish: 'Finish',
  finishAndCoatings: 'Finish & Coatings',
  coatings: 'Coatings',
  length: 'Length',
  manufacturing: 'Manufacturing',
  heatTreatment: 'Heat Treatment',
  specializations: 'Specialisations',
  productForms: 'Product Forms',
  otherGrades: 'Other Grades',
  materialOrigin: 'Material Origin',
  testing: 'Testing',
  packaging: 'Packaging',
  benefits: 'Benefits',
  applications: 'Applications',
};
const label = (k) => SPEC_LABELS[k] || humanize(k);

function specRows(spec, order, { skip = [] } = {}) {
  const keys = [...order.filter((k) => k in spec), ...Object.keys(spec).filter((k) => !order.includes(k))];
  return keys
    .filter((k) => !skip.includes(k) && !isEmpty(spec[k]))
    .map((k) => `<tr><th>${esc(label(k))}</th><td>${esc(fmt(spec[k]))}</td></tr>`)
    .join('');
}

const chips = (arr, cls = '') =>
  (arr || []).filter(Boolean).map((x) => `<span class="chip ${cls}">${esc(typeof x === 'object' ? fmt(x) : x)}</span>`).join('');

/* ------------------------------------------------------------------ images */

const imgCache = new Map();
/**
 * Resize a /public image into the build dir and return a file:// URL.
 * mode 'contain' pads onto white (product shots), 'cover' crops (banners).
 */
async function img(publicPath, w, h, mode = 'contain') {
  if (!publicPath) return null;
  const key = `${publicPath}|${w}|${h}|${mode}`;
  if (imgCache.has(key)) return imgCache.get(key);
  const src = path.join(PUBLIC, decodeURIComponent(publicPath).replace(/^\//, ''));
  if (!fs.existsSync(src)) {
    console.warn(`  ! missing image ${publicPath}`);
    imgCache.set(key, null);
    return null;
  }
  const name = `${imgCache.size.toString().padStart(3, '0')}-${path.basename(src).replace(/[^a-z0-9]+/gi, '-')}.jpg`;
  const out = path.join(IMG_DIR, name);
  if (!fs.existsSync(out) || fs.statSync(out).mtimeMs < fs.statSync(src).mtimeMs) {
    await sharp(src)
      .flatten({ background: '#ffffff' })
      .resize(w, h, { fit: mode, background: '#ffffff', withoutEnlargement: mode === 'contain' })
      .jpeg({ quality: 80, mozjpeg: true })
      .toFile(out);
  }
  const url = pathToFileURL(out).href;
  imgCache.set(key, url);
  return url;
}

async function pngAsset(publicPath, w) {
  const src = path.join(PUBLIC, publicPath);
  const out = path.join(IMG_DIR, `asset-${path.basename(src, path.extname(src))}-${w}.png`);
  if (!fs.existsSync(out)) await sharp(src).resize(w).png({ compressionLevel: 9 }).toFile(out);
  return pathToFileURL(out).href;
}

/* ------------------------------------------------------------------ fonts */

// The live site renders in Geist (next/font). Use the same files so the PDF matches.
const FONT_DIR = path.join(__dirname, 'fonts');
// next/font hashed file prefixes for Geist (latin, latin-ext) and Geist Mono (latin) in .next/static/media
const NEXT_FONT_PREFIX = {
  'Geist-latin.woff2': 'caa3a2e1cccd8315',
  'Geist-latin-ext.woff2': '7178b3e590c64307',
  'GeistMono-latin.woff2': '797e433ab948586e',
};
function ensureFonts() {
  fs.mkdirSync(FONT_DIR, { recursive: true });
  const media = path.join(ROOT, '.next/static/media');
  for (const [file, prefix] of Object.entries(NEXT_FONT_PREFIX)) {
    const dest = path.join(FONT_DIR, file);
    if (fs.existsSync(dest) || !fs.existsSync(media)) continue;
    const hit = fs.readdirSync(media).find((f) => f.startsWith(prefix) && f.endsWith('.woff2'));
    if (hit) fs.copyFileSync(path.join(media, hit), dest);
  }
}
ensureFonts();
function fontFaces() {
  const want = [
    { family: 'Geist', file: 'Geist-latin.woff2', range: 'U+0000-00FF,U+0131,U+0152-0153,U+02BB-02BC,U+02C6,U+02DA,U+02DC,U+0304,U+0308,U+0329,U+2000-206F,U+20AC,U+2122,U+2191,U+2193,U+2212,U+2215,U+FEFF,U+FFFD' },
    { family: 'Geist', file: 'Geist-latin-ext.woff2', range: 'U+0100-02BA,U+02BD-02C5,U+02C7-02CC,U+02CE-02D7,U+02DD-02FF,U+1E00-1EFF,U+2020,U+20A0-20AB,U+20AD-20C0,U+2113,U+2C60-2C7F,U+A720-A7FF' },
    { family: 'Geist Mono', file: 'GeistMono-latin.woff2', range: 'U+0000-00FF,U+2000-206F,U+2122,U+2212' },
  ];
  return want
    .filter((f) => {
      const ok = fs.existsSync(path.join(FONT_DIR, f.file));
      if (!ok) console.warn(`  ! font ${f.file} not found in ${FONT_DIR} — falling back to system font`);
      return ok;
    })
    .map(
      (f) =>
        `@font-face{font-family:'${f.family}';font-style:normal;font-weight:100 900;src:url('${pathToFileURL(path.join(FONT_DIR, f.file)).href}') format('woff2');unicode-range:${f.range}}`
    )
    .join('\n');
}

/* ------------------------------------------------------------------ data prep */

const allProducts = [];
for (const c of catalog.categories) {
  for (const s of c.subCategories || []) for (const p of s.products) allProducts.push({ ...p, _cat: c, _sub: s });
  for (const p of c.products) allProducts.push({ ...p, _cat: c, _sub: null });
}

const CAT_HERO = {
  'stainless-steel-pipe-fittings': '/api/images/stainless_steel_hero.webp',
  'carbon-steel-pipe-fittings': '/api/images/carbon_steel_hero.webp',
  'duplex-pipe-fittings': '/api/images/duplex_steel_hero.webp',
  'super-duplex-pipe-fittings': '/api/images/super_duplex_steel_hero.webp',
  'alloy-steel-pipe-fittings': '/api/images/alloy_steel_hero.webp',
  'inconel-625-pipe-fittings': '/api/images/inconel_hero.webp',
};
const MATERIAL_HERO = {
  'stainless-steel': '/api/images/stainless_steel_hero.webp',
  'carbon-steel': '/api/images/carbon_steel_hero.webp',
  'duplex-steel': '/api/images/duplex_steel_hero.webp',
  'super-duplex-steel': '/api/images/super_duplex_steel_hero.webp',
  'alloy-steel': '/api/images/alloy_steel_hero.webp',
  monel: '/api/images/monel_hero.webp',
  inconel: '/api/images/inconel_hero.webp',
  hastelloy: null,
};
const SUB_IMAGE = {
  'threaded-fittings': '/images/SS/threaded-fittings.webp',
  'buttweld-fittings': '/images/SS/buttweld-fittings.webp',
  flanges: '/images/SS/Flanges.webp',
  'forged-fittings': '/images/SS/Forged Fittings.webp',
  fasteners: '/images/SS/Fasteners.webp',
  'ferrule-fittings': '/images/SS/Ferrule-fittings.webp',
  'dairy-fittings': '/images/SS/dairy-fittings.webp',
};
const catMeta = Object.fromEntries(categoriesMeta.map((c) => [c.id, c]));

// Items shown on the website gallery that are not part of the structured catalogue.
const ALSO_SUPPLIED = [
  { title: 'Industrial Butterfly Valve', src: '/images/Gallery/Butterfly valve.webp', group: 'Valves' },
  { title: 'Non-Return Valve (NRV)', src: '/images/Gallery/Non return Valve.webp', group: 'Valves' },
  { title: 'Inline Flow Check Valve', src: '/images/Gallery/Non return Valve1.webp', group: 'Valves' },
  { title: 'Stainless Steel Pipe Adaptor', src: '/images/Gallery/Adaptor.webp', group: 'Couplings & Adaptors' },
  { title: 'Precision Pipe Coupling', src: '/images/Gallery/coupling.webp', group: 'Couplings & Adaptors' },
  { title: 'Threaded Barrel Nipple', src: '/images/Gallery/Barrel nipple.webp', group: 'Fittings' },
  { title: '45-Degree Lateral Tee', src: '/images/Gallery/Lateral tee.webp', group: 'Fittings' },
  { title: 'Hex Head Threaded Pipe Plug', src: '/images/Gallery/Plug.webp', group: 'Fittings' },
];

const chunk = (arr, n) => Array.from({ length: Math.ceil(arr.length / n) }, (_, i) => arr.slice(i * n, i * n + n));
const pad2 = (n) => String(n).padStart(2, '0');

/* ------------------------------------------------------------------ page model */

const pages = []; // { kind:'std'|'full', section, toc?, render(ctx) }
const toc = []; // { level, title, page }
const productPage = new Map(); // product id -> page number
const anchors = new Map(); // key -> page number

function addPage(p) {
  pages.push(p);
  const n = pages.length;
  if (p.toc) toc.push({ ...p.toc, page: n });
  if (p.anchor) anchors.set(p.anchor, n);
  for (const id of p.products || []) productPage.set(id, n);
  return n;
}

/* ------------------------------------------------------------------ CSS */

const CSS = `
${fontFaces()}
:root{
  --navy:#0f2747;--navy-2:#16375e;--navy-3:#1f4b7d;--blue:#0057b8;--sky:#dce9f7;--sky-2:#eef5fc;
  --amber:#ffb703;--surface:#f8fafc;--surface-2:#f1f5f9;--border:#e5e7eb;--border-2:#d1d5db;
  --text:#111827;--text-2:#475569;--muted:#94a3b8;
}
@page{size:210mm 297mm;margin:0}
*{box-sizing:border-box}
html{-webkit-print-color-adjust:exact;print-color-adjust:exact}
body{margin:0;background:#cbd5e1;font-family:'Geist',Arial,Helvetica,sans-serif;color:var(--text);font-size:8.4pt;line-height:1.45;-webkit-font-smoothing:antialiased}
@media screen{.page{margin:8mm auto;box-shadow:0 2mm 8mm rgba(15,39,71,.25)}}
.page{width:210mm;height:297mm;position:relative;overflow:hidden;background:#fff;break-after:page;page-break-after:always}
.page:last-child{break-after:auto;page-break-after:auto}
.mono{font-family:'Geist Mono',Consolas,monospace}
img{display:block}

/* chrome */
.hdr{position:absolute;top:0;left:0;right:0;height:17mm;padding:0 14mm;display:flex;align-items:center;justify-content:space-between;border-bottom:.25mm solid var(--border)}
.hdr::after{content:'';position:absolute;left:14mm;bottom:-.25mm;width:18mm;height:.7mm;background:var(--amber)}
.brand{display:flex;align-items:center;gap:2.2mm}
.brand img{height:10mm;width:10mm;object-fit:contain}
.brand .bn{font-weight:800;font-size:11pt;letter-spacing:.16em;color:var(--navy);line-height:1}
.brand .bs{display:block;font-size:5.2pt;letter-spacing:.34em;color:var(--text-2);margin-top:.9mm;font-weight:600}
.hdr .sect{font-size:6.4pt;letter-spacing:.26em;text-transform:uppercase;color:var(--text-2);font-weight:600;text-align:right}
.hdr .sect b{color:var(--navy)}
.body{position:absolute;top:23mm;left:14mm;right:14mm;bottom:19mm;overflow:hidden}
.ftr{position:absolute;bottom:0;left:0;right:0;height:13mm;padding:0 14mm;display:flex;align-items:center;justify-content:space-between;font-size:6.4pt;color:var(--text-2);border-top:.25mm solid var(--border);background:var(--surface)}
.ftr .fl{display:flex;gap:5mm;align-items:center}
.ftr .fl b{color:var(--navy);font-weight:700}
.ftr .pn{background:var(--navy);color:#fff;font-weight:700;min-width:9mm;height:6.5mm;padding:0 2mm;display:flex;align-items:center;justify-content:center;font-size:7.5pt;letter-spacing:.04em}

/* type */
.eyebrow{font-size:6.6pt;letter-spacing:.3em;text-transform:uppercase;color:var(--blue);font-weight:700;margin:0 0 1.8mm}
.h1{font-size:25pt;line-height:1.02;margin:0 0 3mm;color:var(--navy);font-weight:800;letter-spacing:-.015em;text-transform:uppercase}
.h2{font-size:15pt;line-height:1.1;margin:0 0 2.5mm;color:var(--navy);font-weight:800;letter-spacing:-.01em;text-transform:uppercase}
.h3{font-size:10pt;line-height:1.2;margin:0 0 1.5mm;color:var(--navy);font-weight:700}
.h4{font-size:6.4pt;letter-spacing:.24em;text-transform:uppercase;color:var(--text-2);font-weight:700;margin:0 0 1.6mm}
.rule{width:16mm;height:.9mm;background:var(--amber);margin:0 0 4mm}
.lead{font-size:9.6pt;line-height:1.55;color:var(--text-2);margin:0 0 4mm}
p{margin:0 0 2.4mm}
.muted{color:var(--text-2)}

/* blocks */
.chip{display:inline-block;border:.25mm solid var(--border-2);background:#fff;color:var(--navy);font-size:6.8pt;font-weight:600;padding:.7mm 2mm;margin:0 1.2mm 1.2mm 0;border-radius:4mm;line-height:1.3}
.chip.s{background:var(--sky-2);border-color:var(--sky)}
.chip.d{background:var(--navy);border-color:var(--navy);color:#fff}
.grid{display:grid;gap:4mm}
.g2{grid-template-columns:1fr 1fr}.g3{grid-template-columns:repeat(3,1fr)}.g4{grid-template-columns:repeat(4,1fr)}
.box{border:.25mm solid var(--border);background:#fff;padding:3.5mm}
.box.s{background:var(--surface);border-color:var(--border)}
.num{font-family:'Geist Mono',monospace;color:var(--blue);font-weight:700;font-size:7pt;letter-spacing:.1em}
.stat{border-left:.8mm solid var(--amber);padding:1mm 0 1mm 3mm}
.stat b{display:block;font-size:19pt;color:var(--navy);font-weight:800;line-height:1}
.stat span{font-size:6.4pt;letter-spacing:.22em;text-transform:uppercase;color:var(--text-2);font-weight:600}
ul.tick{list-style:none;margin:0;padding:0}
ul.tick li{position:relative;padding-left:4.2mm;margin:0 0 1.3mm}
ul.tick li::before{content:'';position:absolute;left:0;top:1.4mm;width:1.8mm;height:1.8mm;background:var(--amber);transform:rotate(45deg)}

/* tables */
table{width:100%;border-collapse:collapse}
table.spec th,table.spec td{text-align:left;vertical-align:top;padding:.95mm 2mm;border-bottom:.2mm solid var(--border);font-size:7.5pt;line-height:1.35}
table.spec th{width:31mm;color:var(--text-2);font-weight:600;font-size:6.6pt;letter-spacing:.08em;text-transform:uppercase;background:var(--surface)}
table.spec td{color:var(--text);font-weight:500}
table.spec tr:first-child th,table.spec tr:first-child td{border-top:.2mm solid var(--border)}
table.data th{background:var(--navy);color:#fff;font-size:6.4pt;letter-spacing:.12em;text-transform:uppercase;font-weight:700;padding:1.6mm 2mm;text-align:left}
table.data td{padding:1.3mm 2mm;border-bottom:.2mm solid var(--border);font-size:7.4pt;vertical-align:top}
table.data tr:nth-child(even) td{background:var(--surface)}
table.data td:first-child{font-weight:700;color:var(--navy)}

/* banner */
.banner{position:relative;height:62mm;overflow:hidden;background:var(--navy);margin-bottom:5mm}
.banner img{width:100%;height:100%;object-fit:cover;opacity:.55}
.banner .ov{position:absolute;inset:0;background:linear-gradient(90deg,rgba(15,39,71,.96) 0%,rgba(15,39,71,.82) 45%,rgba(15,39,71,.15) 100%);padding:8mm 9mm;display:flex;flex-direction:column;justify-content:flex-end;color:#fff}
.banner .eyebrow{color:var(--amber)}
.banner .h1{color:#fff;margin:0 0 2mm;max-width:120mm}
.banner .ind{font-family:'Geist Mono',monospace;font-size:7.5pt;color:#cfe0f5;letter-spacing:.06em}
.banner .tag{position:absolute;top:7mm;right:8mm;background:var(--amber);color:var(--navy);font-weight:800;font-size:7pt;letter-spacing:.2em;padding:1.4mm 3mm;text-transform:uppercase}
.banner.sm{height:44mm}

/* blueprint grid backgrounds */
.bp{background-color:var(--navy);background-image:linear-gradient(rgba(255,255,255,.05) .25mm,transparent .25mm),linear-gradient(90deg,rgba(255,255,255,.05) .25mm,transparent .25mm),linear-gradient(rgba(255,255,255,.025) .2mm,transparent .2mm),linear-gradient(90deg,rgba(255,255,255,.025) .2mm,transparent .2mm);background-size:20mm 20mm,20mm 20mm,5mm 5mm,5mm 5mm}

/* product: SS detail card */
.subband{display:flex;align-items:center;gap:4mm;background:var(--navy);color:#fff;padding:3mm 4mm;margin-bottom:4mm}
.subband img{width:22mm;height:15mm;object-fit:cover;background:#fff}
.subband .t{flex:1}
.subband .eyebrow{color:var(--amber);margin:0 0 .6mm}
.subband .n{font-size:13pt;font-weight:800;letter-spacing:.02em;text-transform:uppercase;line-height:1.05}
.subband .c{font-family:'Geist Mono',monospace;font-size:7pt;color:#cfe0f5}
.subcont{display:flex;align-items:center;justify-content:space-between;border-bottom:.6mm solid var(--navy);padding-bottom:1.6mm;margin-bottom:4mm}
.subcont .n{font-size:10pt;font-weight:800;color:var(--navy);text-transform:uppercase;letter-spacing:.04em}
.subcont .c{font-size:6.4pt;letter-spacing:.24em;text-transform:uppercase;color:var(--text-2);font-weight:600}
.pcards{display:flex;flex-direction:column;gap:3.5mm}
.pcard{display:grid;grid-template-columns:52mm 1fr;gap:5mm;border:.25mm solid var(--border);padding:3.5mm;background:#fff;position:relative}
.pcard::before{content:'';position:absolute;left:-.25mm;top:-.25mm;width:1.2mm;height:12mm;background:var(--amber)}
.pcard .im{background:var(--surface);border:.2mm solid var(--border);height:50mm;display:flex;align-items:center;justify-content:center;padding:2mm}
.pcard .im img{max-width:100%;max-height:100%;object-fit:contain;mix-blend-mode:multiply}
.pcard .nm{font-size:11.5pt;font-weight:800;color:var(--navy);line-height:1.1;margin:0 0 .8mm}
.pcard .ty{font-size:7.4pt;color:var(--blue);font-weight:600;margin:0 0 2.2mm}
.pcard .no{position:absolute;right:4mm;top:3.5mm}
.pcard table.spec th{width:30mm}

/* product: grid card */
.gcards{display:grid;grid-template-columns:1fr 1fr;gap:4mm}
.gcard{border:.25mm solid var(--border);background:#fff;display:flex;flex-direction:column;height:76mm;position:relative}
.gcard .im{height:43mm;background:var(--surface);display:flex;align-items:center;justify-content:center;padding:2.5mm;border-bottom:.2mm solid var(--border)}
.gcard .im img{max-width:100%;max-height:100%;object-fit:contain;mix-blend-mode:multiply}
.gcard .tx{padding:2.8mm 3.5mm;flex:1;display:flex;flex-direction:column}
.gcard .nm{font-size:9.6pt;font-weight:800;color:var(--navy);line-height:1.15;margin:0 0 .6mm}
.gcard .ty{font-size:7pt;color:var(--blue);font-weight:600;margin:0 0 1.6mm}
.gcard .kv{font-size:6.9pt;color:var(--text-2);line-height:1.4;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
.gcard .kv b{color:var(--text);font-weight:600}
.gcard .no{position:absolute;top:2.5mm;left:3mm;background:var(--navy);color:#fff;font-family:'Geist Mono',monospace;font-size:6.4pt;font-weight:700;padding:.6mm 1.6mm}

/* toc */
.toc-row{display:flex;align-items:baseline;gap:2mm;padding:1.05mm 0;border-bottom:.2mm solid var(--border)}
.toc-row .t{font-weight:600;color:var(--text)}
.toc-row.l0 .t{font-weight:800;color:var(--navy);text-transform:uppercase;letter-spacing:.04em;font-size:8.8pt}
.toc-row.l0{padding-top:2.2mm;border-bottom-color:var(--border-2)}
.toc-row.l1{padding-left:6mm;font-size:8pt}
.toc-row .d{flex:1;border-bottom:.3mm dotted var(--muted);transform:translateY(-1mm)}
.toc-row .p{font-family:'Geist Mono',monospace;font-weight:700;color:var(--navy);min-width:8mm;text-align:right}
.toc-row .i{font-family:'Geist Mono',monospace;color:var(--blue);font-weight:700;width:7mm;font-size:7pt}
`;

/* ------------------------------------------------------------------ assets */

const LOGO = await pngAsset('/logo/ppfLogo.webp', 900);
const ICON = await pngAsset('/logo/ppfIcon.webp', 240);
const MSME = await pngAsset('/logo/msme.jpg', 300);

const brand = () => `<div class="brand"><img src="${ICON}" alt=""><div><div class="bn">PRINCE</div><span class="bs">PIPES &amp; FITTINGS</span></div></div>`;

function std(section, inner, n, { fitBody = true } = {}) {
  return `<section class="page">
  <header class="hdr">${brand()}<div class="sect">${section}</div></header>
  <div class="body" ${fitBody ? `data-fit="body"` : ''}>${inner}</div>
  <footer class="ftr"><div class="fl"><b>ppfworks.in</b><span>${esc(company.email)}</span><span>${esc(company.phone)}</span></div><div class="fl"><span>Product Catalogue ${YEAR}</span><div class="pn">${pad2(n)}</div></div></footer>
</section>`;
}

/* ------------------------------------------------------------------ COVER */

const totalProducts = allProducts.length;
const coverShots = await Promise.all(
  ['ss-elbow', 'ss-weld-neck-flange', 'ss-tee', 'ss-hex-nipple'].map((id) => {
    const p = allProducts.find((x) => x.id === id);
    return img(p?.media?.primaryImage, 500, 500);
  })
);

addPage({
  kind: 'full',
  render: () => `<section class="page">
  <div style="position:absolute;inset:0 0 auto 0;height:168mm;background:#fff">
    <div style="position:absolute;top:12mm;left:14mm;right:14mm;display:flex;justify-content:space-between;align-items:center;font-size:6.6pt;letter-spacing:.3em;color:var(--text-2);font-weight:600;text-transform:uppercase">
      <span>Edition ${YEAR}</span><span>Mumbai · India</span>
    </div>
    <img src="${LOGO}" alt="Prince Pipes &amp; Fittings" style="position:absolute;left:50%;top:20mm;transform:translateX(-50%);width:98mm;height:98mm;object-fit:contain">
    <div style="position:absolute;left:0;right:0;top:122mm;text-align:center">
      <div class="eyebrow" style="margin-bottom:2.5mm">Industrial Piping Components</div>
      <div style="font-size:31pt;font-weight:800;color:var(--navy);letter-spacing:.08em;line-height:1">PRODUCT CATALOGUE</div>
      <div style="width:22mm;height:1mm;background:var(--amber);margin:4mm auto 0"></div>
    </div>
  </div>
  <div class="bp" style="position:absolute;left:0;right:0;bottom:0;height:129mm;color:#fff">
    <div style="position:absolute;top:-17mm;left:14mm;right:14mm;display:grid;grid-template-columns:repeat(4,1fr);gap:4mm">
      ${coverShots.map((u) => `<div style="background:#fff;height:38mm;border:.3mm solid var(--border);box-shadow:0 2mm 5mm rgba(15,39,71,.18);display:flex;align-items:center;justify-content:center;padding:2mm">${u ? `<img src="${u}" style="max-width:100%;max-height:100%;object-fit:contain">` : ''}</div>`).join('')}
    </div>
    <div style="position:absolute;top:36mm;left:14mm;right:14mm">
      <div style="font-size:12.5pt;font-weight:700;line-height:1.35;max-width:150mm">Stainless Steel, Carbon Steel, Duplex, Super Duplex, Alloy Steel &amp; Inconel 625 pipe fittings, flanges, forged fittings, fasteners and sanitary fittings.</div>
      <div style="display:grid;grid-template-columns:repeat(3,1fr);gap:3mm;margin-top:7mm">
        ${catalog.categories.map((c) => `<div style="border-left:.8mm solid var(--amber);padding:.6mm 0 .6mm 2.6mm"><div style="font-size:8pt;font-weight:700">${esc(c.name)}</div><div class="mono" style="font-size:6.6pt;color:#b8d3ef">${esc(catMeta[c.id]?.indicator || c.material)}</div></div>`).join('')}
      </div>
    </div>
    <div style="position:absolute;left:14mm;right:14mm;bottom:11mm;display:flex;justify-content:space-between;align-items:flex-end;border-top:.25mm solid rgba(255,255,255,.2);padding-top:4mm;font-size:7.4pt;line-height:1.6">
      <div><div style="font-weight:800;letter-spacing:.14em;font-size:8.5pt">PRINCE PIPES &amp; FITTINGS</div><div style="color:#b8d3ef">${esc(company.officeAddress)}</div></div>
      <div style="text-align:right"><div><b>${esc(company.phone)}</b></div><div style="color:#b8d3ef">${esc(company.email)} · ppfworks.in</div></div>
    </div>
  </div>
</section>`,
});

/* ------------------------------------------------------------------ ABOUT */

const nMaterials = materialMaster.materials.length;
addPage({
  kind: 'std',
  toc: { level: 0, title: 'About Prince Pipes & Fittings' },
  render: (n) =>
    std(
      'Company <b>Profile</b>',
      `
  <div class="eyebrow">${esc(about.hero.eyebrow)}</div>
  <div class="h1">${esc(about.hero.title)}</div>
  <div class="rule"></div>
  <p class="lead">${esc(about.hero.description)}</p>
  <div class="grid g4" style="margin:5mm 0 6mm">
    <div class="stat"><b>${esc(company.established)}</b><span>Established</span></div>
    <div class="stat"><b>${catalog.categories.length}</b><span>Product Categories</span></div>
    <div class="stat"><b>${totalProducts}+</b><span>Catalogued Products</span></div>
    <div class="stat"><b>${nMaterials}</b><span>Material Families</span></div>
  </div>
  <div class="grid g2" style="gap:6mm">
    <div>
      <div class="h4">${esc(about.story.sectionLabel)}</div>
      <div class="h3">${esc(about.story.title)}</div>
      ${about.story.paragraphs.slice(0, 3).map((t) => `<p class="muted">${esc(t)}</p>`).join('')}
      <div class="h4" style="margin-top:4mm">Product Portfolio</div>
      <div>${chips(about.productPortfolio.categories, 's')}</div>
    </div>
    <div>
      <div class="h4">What We Supply</div>
      <div class="grid g2" style="gap:2.5mm;margin-bottom:4mm">
        ${about.whatWeDo.capabilities.map((c, i) => `<div class="box s" style="padding:2.6mm 3mm"><div class="num">${pad2(i + 1)}</div><div style="font-weight:700;color:var(--navy);font-size:8.4pt">${esc(c.title)}</div></div>`).join('')}
      </div>
      <div class="h4">${esc(about.supplyAndService.title)}</div>
      <ul class="tick">${about.supplyAndService.strengths.map((s) => `<li>${esc(s)}</li>`).join('')}</ul>
    </div>
  </div>
  <div class="h4" style="margin-top:5mm">Why Choose PPF</div>
  <div class="grid g3" style="gap:3mm">
    ${about.whyChooseUs.map((w, i) => `<div class="box" style="padding:3mm"><div class="num">${pad2(i + 1)}</div><div style="font-weight:700;color:var(--navy);margin:.5mm 0 .8mm">${esc(w.title)}</div><div class="muted" style="font-size:7.4pt">${esc(w.description)}</div></div>`).join('')}
  </div>
  <div class="h4" style="margin-top:5mm">How We Work</div>
  <div class="grid g4" style="gap:0">
    ${about.supplyAndService.customerJourney.map((s, i) => `<div style="background:${i % 2 ? 'var(--navy-2)' : 'var(--navy)'};color:#fff;padding:3mm 3.5mm"><div class="mono" style="color:var(--amber);font-weight:700;font-size:7pt">STEP ${pad2(s.step)}</div><div style="font-weight:700;font-size:8.6pt;margin-top:.6mm">${esc(s.title)}</div></div>`).join('')}
  </div>
  <div style="display:flex;gap:5mm;align-items:center;margin-top:5mm;background:var(--surface);border:.25mm solid var(--border);padding:3mm 4mm">
    <img src="${MSME}" style="height:13mm;width:auto">
    <div style="flex:1"><div style="font-weight:700;color:var(--navy)">Udyam (MSME) Registered Enterprise · Make in India</div>
    <div class="muted" style="font-size:7.4pt">Office: ${esc(company.officeAddress)}<br>Works: ${esc(company.factoryAddress)}</div></div>
  </div>`,
      n
    ),
});

/* ------------------------------------------------------------------ CONTENTS (rendered later) */

addPage({ kind: 'std', anchor: 'contents', render: (n) => std('Table of <b>Contents</b>', renderToc(), n) });

/* ------------------------------------------------------------------ PRODUCT RANGE OVERVIEW */

const catImages = {};
for (const c of catalog.categories) catImages[c.id] = await img(catMeta[c.id]?.image || CAT_HERO[c.id], 700, 420, 'cover');

addPage({
  kind: 'std',
  toc: { level: 0, title: 'Product Range Overview' },
  render: (n) =>
    std(
      'Product <b>Range</b>',
      `
  <div class="eyebrow">Our Product Range</div>
  <div class="h1">Six Material Families.<br>One Reliable Source.</div>
  <div class="rule"></div>
  <p class="lead">PPF supplies pipe fittings, flanges, forged fittings, fasteners and sanitary fittings across stainless steel, carbon steel, duplex, super duplex, alloy steel and Inconel 625. Every product is available in a range of sizes, schedules and pressure ratings to international standards — share your specification and our team will match it.</p>
  <div class="grid g2" style="gap:4mm">
  ${catalog.categories
    .map((c, i) => {
      const count = (c.subCategories || []).reduce((a, s) => a + s.products.length, 0) + c.products.length;
      return `<div class="box" style="padding:0;display:flex;flex-direction:column">
        <div style="height:34mm;background:var(--navy);position:relative">${catImages[c.id] ? `<img src="${catImages[c.id]}" style="width:100%;height:100%;object-fit:cover">` : ''}
          <div class="mono" style="position:absolute;top:2.5mm;left:3mm;background:var(--amber);color:var(--navy);font-weight:800;font-size:6.6pt;padding:.6mm 1.8mm">${pad2(i + 1)}</div></div>
        <div style="padding:3mm 3.5mm">
          <div style="display:flex;justify-content:space-between;align-items:baseline"><div style="font-weight:800;color:var(--navy);font-size:9.6pt">${esc(c.name)}</div><div class="mono" style="font-size:6.8pt;color:var(--text-2)">p.${pad2(anchors.get('cat:' + c.id) || 0)}</div></div>
          <div class="mono" style="font-size:6.8pt;color:var(--blue);margin:.6mm 0 1.2mm">${esc(catMeta[c.id]?.indicator || '')} · ${count} products</div>
          <div class="muted" style="font-size:7.2pt;line-height:1.4">${esc(c.description)}</div>
        </div></div>`;
    })
    .join('')}
  </div>`,
      n
    ),
});

/* ------------------------------------------------------------------ STAINLESS STEEL (sub-categories, per-product spec cards) */

const SS_ORDER = ['grades', 'specifications', 'materialStandards', 'sizeRange', 'tubeOD', 'schedule', 'pressureClass', 'class', 'pnRating', 'standards', 'connection', 'threadType', 'faceType', 'finish', 'length', 'manufacturing'];
const GRID_SPEC_ORDER = ['specifications', 'grades', 'UNS', 'sizeRange', 'additionalSizes', 'schedule', 'pressureRatings', 'standards', 'ends', 'bendingRadius', 'manufacturing', 'heatTreatment', 'finish', 'finishAndCoatings', 'coatings', 'specializations', 'productForms', 'otherGrades', 'materialOrigin', 'testing', 'packaging', 'benefits', 'applications'];

let productNo = 0;
const productNoMap = new Map();
for (const p of allProducts) productNoMap.set(p.id, ++productNo);

for (const [ci, c] of catalog.categories.entries()) {
  const hero = await img(CAT_HERO[c.id], 1400, 520, 'cover');
  const prods = allProducts.filter((p) => p._cat.id === c.id);
  const indicator = catMeta[c.id]?.indicator || c.material;
  const sectionLabel = `${esc(c.name.replace(' Pipe Fittings', ''))} <b>Fittings</b>`;

  if (c.subCategories?.length) {
    /* ---- SS intro page */
    const ssMat = materialMaster.materials.find((m) => m.slug === 'stainless-steel');
    const subImgs = {};
    for (const s of c.subCategories) subImgs[s.id] = await img(SUB_IMAGE[s.id] || s.products[0]?.media?.primaryImage, 500, 340, 'cover');

    addPage({
      kind: 'std',
      anchor: 'cat:' + c.id,
      toc: { level: 0, title: c.name, idx: pad2(ci + 1) },
      render: (n) =>
        std(
          sectionLabel,
          `
    <div class="banner" style="height:50mm">${hero ? `<img src="${hero}">` : ''}<div class="tag">Category ${pad2(ci + 1)}</div>
      <div class="ov"><div class="eyebrow">Product Category</div><div class="h1">${esc(c.name)}</div><div class="ind">${esc(indicator)} · ${prods.length} products · ${c.subCategories.length} product families</div></div></div>
    <p class="lead">${esc(c.description)} ${esc(ssMat?.heroDescription || '')}</p>
    <div class="grid g3" style="gap:3.5mm;margin-bottom:5mm">
      ${c.subCategories
        .map(
          (s) => `<div class="box" style="padding:0">
        <div style="height:22mm;background:var(--surface)">${subImgs[s.id] ? `<img src="${subImgs[s.id]}" style="width:100%;height:100%;object-fit:cover">` : ''}</div>
        <div style="padding:2.4mm 3mm"><div style="display:flex;justify-content:space-between;align-items:baseline"><b style="color:var(--navy);font-size:8.6pt">${esc(s.name)}</b><span class="mono" style="font-size:6.6pt;color:var(--text-2)">p.${pad2(anchors.get('sub:' + s.id) || 0)}</span></div>
        <div class="muted" style="font-size:6.9pt;line-height:1.35;margin-top:.6mm">${esc(s.description)}</div></div></div>`
        )
        .join('')}
    </div>
    <div class="grid g2" style="gap:5mm">
      <div><div class="h4">Grades Supplied</div><div>${chips(['SS 304', 'SS 304L', 'SS 316', 'SS 316L', 'SS 321', 'SS 310', 'SS 347', '904L', '17-4PH'], 's')}</div></div>
      <div><div class="h4">Key Standards</div><div>${chips(['ASME B16.9', 'ASME B16.11', 'ASME B16.5', 'ASTM A403', 'ASTM A182', 'EN 1092-1', 'DIN', 'ISO 2852', 'ASME BPE'], 's')}</div></div>
    </div>`,
          n
        ),
    });

    /* ---- SS product pages: 3 detailed cards per page */
    for (const s of c.subCategories) {
      const pgs = chunk(s.products, 3);
      for (const [pi, group] of pgs.entries()) {
        const imgs = await Promise.all(group.map((p) => img(p.media?.primaryImage, 620, 620)));
        const subImg = subImgs[s.id];
        addPage({
          kind: 'std',
          anchor: pi === 0 ? 'sub:' + s.id : undefined,
          toc: pi === 0 ? { level: 1, title: s.name } : undefined,
          products: group.map((p) => p.id),
          render: (n) =>
            std(
              sectionLabel,
              `
      ${
        pi === 0
          ? `<div class="subband">${subImg ? `<img src="${subImg}">` : ''}<div class="t"><div class="eyebrow">${esc(c.name)}</div><div class="n">${esc(s.name)}</div></div><div class="c">${s.products.length} PRODUCTS</div></div>`
          : `<div class="subcont"><div class="n">${esc(s.name)}</div><div class="c">${esc(c.name)} · continued</div></div>`
      }
      <div class="pcards">
      ${group
        .map((p, i) => {
          const ts = { ...p.technicalSpecifications };
          delete ts.material;
          const rows =
            specRows(ts, SS_ORDER) +
            (p.testing?.length ? `<tr><th>Testing</th><td>${esc(p.testing.join(', '))}</td></tr>` : '') +
            (p.applications?.length ? `<tr><th>Applications</th><td>${esc(p.applications.join(', '))}</td></tr>` : '');
          return `<div class="pcard" data-fit="card ${esc(p.id)}">
          <div class="im">${imgs[i] ? `<img src="${imgs[i]}" alt="">` : ''}</div>
          <div><div class="mono no" style="font-size:6.6pt;color:var(--muted);font-weight:700">PPF · ${pad2(productNoMap.get(p.id))}</div>
            <div class="nm">${esc(p.name)}</div><div class="ty">${esc(p.type)}</div>
            <table class="spec">${rows}</table></div></div>`;
        })
        .join('')}
      </div>`,
              n
            ),
        });
      }
    }
    continue;
  }

  /* ---- Other categories: category spec sheet + product grid */
  const ts = { ...c.technicalSpecifications };
  delete ts.material;
  const ref = c.referenceData?.mechanicalProperties;
  const features = c.technical?.features || prods[0]?.features || [];
  const thumbs = await Promise.all(prods.map((p) => img(p.media?.primaryImage, 160, 110)));

  addPage({
    kind: 'std',
    anchor: 'cat:' + c.id,
    toc: { level: 0, title: c.name, idx: pad2(ci + 1) },
    render: (n) =>
      std(
        sectionLabel,
        `
    <div class="banner sm">${hero ? `<img src="${hero}">` : ''}<div class="tag">Category ${pad2(ci + 1)}</div>
      <div class="ov"><div class="eyebrow">Product Category</div><div class="h1">${esc(c.name)}</div><div class="ind">${esc(indicator)} · ${prods.length} products · see pages ${pad2(n + 1)}–${pad2(n + Math.ceil(prods.length / 6))}</div></div></div>
    <p class="lead" style="margin-bottom:3mm">${esc(c.description)}</p>
    ${features.length ? `<div style="margin-bottom:3mm">${chips(features, 'd')}</div>` : ''}
    <div class="h4">Technical Specifications — applicable to all ${esc(c.material.toLowerCase())} fittings in this section</div>
    <table class="spec">${specRows(ts, GRID_SPEC_ORDER)}</table>
    ${
      ref
        ? `<div class="h4" style="margin-top:4mm">Mechanical Properties — ${esc(ref.material)}</div>
      <table class="data"><tr><th>Density</th><th>Melting Point</th><th>Tensile Strength</th><th>Yield Strength (0.2% offset)</th><th>Elongation</th></tr>
      <tr><td>${esc(ref.density)}</td><td>${esc(ref.meltingPoint)}</td><td>${esc(ref.tensileStrength)}</td><td>${esc(ref.yieldStrength02Offset)}</td><td>${esc(ref.elongation)}</td></tr></table>`
        : ''
    }
    <div class="h4" style="margin-top:4.5mm">Products in This Section</div>
    <div class="grid g3" style="gap:2mm">
      ${prods
        .map(
          (p, i) => `<div style="display:flex;align-items:center;gap:2.2mm;border:.2mm solid var(--border);padding:1mm 1.6mm 1mm 1mm;height:11mm">
        <div style="width:13mm;height:9mm;background:var(--surface);flex:none;display:flex;align-items:center;justify-content:center">${thumbs[i] ? `<img src="${thumbs[i]}" style="max-width:100%;max-height:100%;mix-blend-mode:multiply">` : ''}</div>
        <div style="flex:1;min-width:0"><div style="font-weight:700;color:var(--navy);font-size:7pt;line-height:1.15;white-space:nowrap;overflow:hidden;text-overflow:ellipsis">${esc(p.name)}</div>
        <div class="mono" style="font-size:5.9pt;color:var(--text-2)">PPF · ${pad2(productNoMap.get(p.id))} &nbsp;·&nbsp; p.${pad2(productPage.get(p.id) || 0)}</div></div></div>`
        )
        .join('')}
    </div>`,
        n
      ),
  });

  const pgs = chunk(prods, 6);
  for (const [pi, group] of pgs.entries()) {
    const imgs = await Promise.all(group.map((p) => img(p.media?.primaryImage, 620, 420)));
    addPage({
      kind: 'std',
      products: group.map((p) => p.id),
      render: (n) =>
        std(
          sectionLabel,
          `
      <div class="subcont"><div class="n">${esc(c.name)}</div><div class="c">Products ${pi * 6 + 1}–${pi * 6 + group.length} of ${prods.length}</div></div>
      <div class="gcards">
      ${group
        .map((p, i) => {
          const t = p.technicalSpecifications || {};
          const conns = p.options?.connections || [];
          const spec = (t.specifications || t.grades || []).slice(0, 4);
          return `<div class="gcard" data-fit="gcard ${esc(p.id)}">
          <div class="no">PPF · ${pad2(productNoMap.get(p.id))}</div>
          <div class="im">${imgs[i] ? `<img src="${imgs[i]}" alt="">` : ''}</div>
          <div class="tx"><div class="nm">${esc(p.name)}</div><div class="ty">${esc(p.type)}</div>
            <div class="kv"><b>Size:</b> ${esc(t.sizeRange || '—')}</div>
            ${spec.length ? `<div class="kv"><b>Grade:</b> ${esc(spec.join(', '))}</div>` : ''}
            ${conns.length ? `<div class="kv"><b>Connection:</b> ${esc(conns.join(' / '))}</div>` : ''}
            ${t.schedule?.length ? `<div class="kv"><b>Schedule:</b> ${esc(t.schedule[0])} – ${esc(t.schedule[t.schedule.length - 1])}</div>` : ''}
          </div></div>`;
        })
        .join('')}
      </div>
      <div style="margin-top:4mm;font-size:7pt" class="muted">Full specifications, standards, testing and packaging for these products are listed on page ${pad2(anchors.get('cat:' + c.id) || 0)}.</div>`,
          n
        ),
    });
  }
}

/* ------------------------------------------------------------------ ALSO SUPPLIED */

const alsoImgs = await Promise.all(ALSO_SUPPLIED.map((a) => img(a.src, 520, 400)));
addPage({
  kind: 'std',
  toc: { level: 0, title: 'Valves, Couplings & Accessories' },
  render: (n) =>
    std(
      'Also <b>Supplied</b>',
      `
  <div class="eyebrow">Also Supplied</div>
  <div class="h1">Valves, Couplings &amp; Accessories</div>
  <div class="rule"></div>
  <p class="lead">Alongside our catalogued fitting ranges, PPF supplies valves, couplings, adaptors and related piping accessories to complete your requirement from a single source. Specifications, sizes and materials are confirmed against your enquiry.</p>
  <div class="grid g4" style="gap:3.5mm">
    ${ALSO_SUPPLIED.map(
      (a, i) => `<div class="box" style="padding:0"><div style="height:54mm;background:var(--surface);display:flex;align-items:center;justify-content:center;padding:2mm">${alsoImgs[i] ? `<img src="${alsoImgs[i]}" style="max-width:100%;max-height:100%;object-fit:contain;mix-blend-mode:multiply">` : ''}</div>
      <div style="padding:2.4mm 3mm;border-top:.2mm solid var(--border)"><div class="mono" style="font-size:6pt;color:var(--blue);letter-spacing:.14em;text-transform:uppercase">${esc(a.group)}</div><div style="font-weight:700;color:var(--navy);font-size:8pt;line-height:1.2;margin-top:.4mm">${esc(a.title)}</div></div></div>`
    ).join('')}
  </div>
  <div class="box s" style="margin-top:6mm;display:flex;justify-content:space-between;align-items:center;padding:4mm 5mm">
    <div><div style="font-weight:800;color:var(--navy);font-size:10pt">Specifications on request</div><div class="muted">Share material, size, pressure class and end connection — we will confirm availability and lead time.</div></div>
    <div style="text-align:right"><div style="font-weight:800;color:var(--navy)">${esc(company.phone)}</div><div class="muted">${esc(company.email)}</div></div>
  </div>`,
      n
    ),
});

/* ------------------------------------------------------------------ MATERIALS */

addPage({
  kind: 'std',
  anchor: 'materials',
  toc: { level: 0, title: 'Materials & Raw Materials' },
  render: (n) =>
    std(
      'Materials <b>Guide</b>',
      `
  <div class="eyebrow">Materials &amp; Raw Materials</div>
  <div class="h1">Material Selection Guide</div>
  <div class="rule"></div>
  <p class="lead">${esc(materialMaster.description || 'The right material determines service life. Our range covers stainless steels, carbon and alloy steels, duplex and super duplex stainless steels, and nickel alloys.')} Use the summary below to compare families, then refer to the individual material pages for grades, chemical composition and mechanical properties.</p>
  <table class="data">
    <tr><th style="width:27mm">Material</th><th style="width:38mm">Typical Grades</th><th>Key Properties</th><th style="width:20mm">Page</th></tr>
    ${materialMaster.materials
      .map((m) => {
        const grades = (m.grades || []).map((g) => (typeof g === 'string' ? g : g.commonName ? `${g.grade} (${g.commonName})` : g.grade)).slice(0, 5);
        return `<tr><td>${esc(m.name)}</td><td>${esc(grades.join(', '))}</td><td>${esc((m.keyProperties || []).slice(0, 3).join(', ') || (m.applications || []).slice(0, 3).join(', '))}</td><td class="mono">p.${pad2(anchors.get('mat:' + m.slug) || 0)}</td></tr>`;
      })
      .join('')}
  </table>
  <div class="grid g3" style="gap:3mm;margin-top:6mm">
    <div class="box s"><div class="num">01</div><div class="h3" style="margin-top:.6mm">Raw Material Inspection</div><div class="muted" style="font-size:7.4pt">${esc(manufacturing[0]?.description || '')}</div></div>
    <div class="box s"><div class="num">02</div><div class="h3" style="margin-top:.6mm">Documentation</div><div class="muted" style="font-size:7.4pt">Mill test certificates to EN 10204 3.1 / 3.2, PMI reports and heat charts can be supplied where specified.</div></div>
    <div class="box s"><div class="num">03</div><div class="h3" style="margin-top:.6mm">Material Origin</div><div class="muted" style="font-size:7.4pt">Material is sourced from Indian, European, Japanese, Korean and American mills depending on grade and project requirement.</div></div>
  </div>`,
      n
    ),
});

function compositionTable(comp) {
  if (!comp) return '';
  const entries = Object.entries(comp);
  const allObj = entries.every(([, v]) => v && typeof v === 'object' && !Array.isArray(v));
  if (!allObj) {
    return `<table class="spec">${entries.map(([k, v]) => `<tr><th>${esc(humanize(k))}</th><td>${esc(fmt(v))}</td></tr>`).join('')}</table>`;
  }
  const cols = [...new Set(entries.flatMap(([, v]) => Object.keys(v)))];
  return `<table class="data"><tr><th>Grade / Type</th>${cols.map((c) => `<th>${esc(humanize(c))}</th>`).join('')}</tr>
  ${entries.map(([k, v]) => `<tr><td>${esc(/^\d/.test(k) ? k : humanize(k))}</td>${cols.map((c) => `<td>${esc(v[c] ?? '—')}</td>`).join('')}</tr>`).join('')}</table>`;
}

function objTable(rows, first = 'grade') {
  if (!rows?.length) return '';
  const cols = [...new Set(rows.flatMap((r) => Object.keys(r)))];
  const ordered = [first, ...cols.filter((c) => c !== first)].filter((c) => cols.includes(c));
  return `<table class="data"><tr>${ordered.map((c) => `<th>${esc(humanize(c).replace(/02/, ' 0.2%'))}</th>`).join('')}</tr>
  ${rows.map((r) => `<tr>${ordered.map((c) => `<td>${esc(fmt(r[c] ?? '—'))}</td>`).join('')}</tr>`).join('')}</table>`;
}

for (const m of materialMaster.materials) {
  const hero = MATERIAL_HERO[m.slug] ? await img(MATERIAL_HERO[m.slug], 1400, 400, 'cover') : null;
  const grades = (m.grades || []).map((g) =>
    typeof g === 'string' ? g : [g.grade, g.commonName && `(${g.commonName})`, g.uns && `UNS ${g.uns}`, g.materialCode, g.type].filter(Boolean).join(' ')
  );
  const sizeRange = typeof m.sizeRange === 'object' && m.sizeRange ? Object.entries(m.sizeRange).map(([k, v]) => `${humanize(k)}: ${v}`) : m.sizeRange ? [m.sizeRange] : [];
  const stdList = m.typicalFittingStandards || m.typicalStandards || [];
  addPage({
    kind: 'std',
    anchor: 'mat:' + m.slug,
    toc: { level: 1, title: m.name },
    render: (n) =>
      std(
        `Materials · <b>${esc(m.name)}</b>`,
        `
    <div class="banner sm" ${hero ? '' : 'style="background:var(--navy)"'}>${hero ? `<img src="${hero}">` : '<div class="bp" style="position:absolute;inset:0"></div>'}
      <div class="ov"><div class="eyebrow">Material · ${esc(m.shortName)}</div><div class="h1">${esc(m.name)}</div><div class="ind">${esc((m.standards || []).join(' · '))}</div></div></div>
    <p class="lead" style="margin-bottom:2mm">${esc(m.heroDescription)}</p>
    <p class="muted">${esc(m.overview)}</p>
    <div class="grid g2" style="gap:5mm;margin:3mm 0 3.5mm">
      <div>
        ${m.keyProperties?.length ? `<div class="h4">Key Properties</div><ul class="tick">${m.keyProperties.map((k) => `<li>${esc(k)}</li>`).join('')}</ul>` : ''}
        ${m.materialTypes?.length ? `<div class="h4" style="margin-top:2.5mm">Material Types</div><div>${chips(m.materialTypes)}</div>` : ''}
      </div>
      <div>
        <div class="h4">Grades</div><div>${chips(grades, 's')}</div>
        ${sizeRange.length ? `<div class="h4" style="margin-top:2mm">Size Range</div><div style="font-size:7.6pt">${sizeRange.map(esc).join('<br>')}</div>` : ''}
        ${m.schedules?.length ? `<div class="h4" style="margin-top:2mm">Schedules</div><div>${chips(m.schedules)}</div>` : ''}
      </div>
    </div>
    ${m.composition ? `<div class="h4">Chemical Composition</div>${compositionTable(m.composition)}` : ''}
    ${m.mechanicalProperties?.length ? `<div class="h4" style="margin-top:3mm">Mechanical Properties</div>${objTable(m.mechanicalProperties)}` : ''}
    ${m.equivalents?.length ? `<div class="h4" style="margin-top:3mm">Equivalent Designations</div>${objTable(m.equivalents)}` : ''}
    ${m.gradeEquivalents?.length ? `<div class="h4" style="margin-top:3mm">Grade Equivalents</div>${objTable(m.gradeEquivalents)}` : ''}
    <div class="grid g2" style="gap:5mm;margin-top:3.5mm">
      <div>
        ${stdList.length ? `<div class="h4">Typical Standards</div><div>${chips(stdList, 's')}</div>` : ''}
        ${m.finishesAndCondition?.length ? `<div class="h4" style="margin-top:1.5mm">Finish &amp; Condition</div><div>${chips(m.finishesAndCondition)}</div>` : ''}
      </div>
      <div>
        <div class="h4">Product Forms</div><div>${chips(m.productForms)}</div>
        <div class="h4" style="margin-top:1.5mm">Applications</div><div>${chips(m.applications, 'd')}</div>
        ${m.documentation?.length || m.testingOptions?.length ? `<div class="h4" style="margin-top:1.5mm">Documentation &amp; Testing</div><div>${chips([...(m.documentation || []), ...(m.testingOptions || [])])}</div>` : ''}
      </div>
    </div>`,
        n
      ),
  });
}

/* ------------------------------------------------------------------ MANUFACTURING */

const mfgImgs = await Promise.all(manufacturing.map((s) => img(s.image, 700, 420, 'cover')));
addPage({
  kind: 'std',
  toc: { level: 0, title: 'Manufacturing & Facility' },
  render: (n) =>
    std(
      'Manufacturing <b>&amp; Facility</b>',
      `
  <div class="eyebrow">Manufacturing Journey</div>
  <div class="h1">From Raw Material to Dispatch</div>
  <div class="rule"></div>
  <div class="grid g2" style="gap:4mm">
    ${manufacturing
      .map(
        (s, i) => `<div class="box" style="padding:0"><div style="height:36mm;background:var(--navy);position:relative">${mfgImgs[i] ? `<img src="${mfgImgs[i]}" style="width:100%;height:100%;object-fit:cover">` : ''}
        <div class="mono" style="position:absolute;left:3mm;top:3mm;background:var(--amber);color:var(--navy);font-weight:800;font-size:7pt;padding:.6mm 1.8mm">STEP ${pad2(s.order)}</div></div>
        <div style="padding:3mm 3.5mm"><div style="display:flex;justify-content:space-between;align-items:baseline"><div class="h3" style="margin:0">${esc(s.title)}</div><span class="chip s" style="margin:0">${esc(s.qualityFocus)}</span></div>
        <div class="muted" style="font-size:7.4pt;margin-top:1.2mm">${esc(s.description)}</div></div></div>`
      )
      .join('')}
  </div>
  <div class="h4" style="margin-top:6mm">Production Machinery</div>
  <div class="grid g4" style="gap:2.5mm">
    ${machines.manufacturing.map((x) => `<div class="box s" style="padding:2.6mm"><div class="mono" style="font-size:5.8pt;color:var(--blue);letter-spacing:.12em;text-transform:uppercase">${esc(x.category)}</div><div style="font-weight:700;color:var(--navy);font-size:7.8pt;line-height:1.2;margin:.6mm 0 .8mm">${esc(x.name)}</div><div class="muted" style="font-size:6.6pt;line-height:1.35">${esc(x.purpose)}</div></div>`).join('')}
  </div>`,
      n
    ),
});

/* ------------------------------------------------------------------ QUALITY */

addPage({
  kind: 'std',
  toc: { level: 0, title: 'Quality, Testing & Standards' },
  render: (n) =>
    std(
      'Quality <b>Assurance</b>',
      `
  <div class="eyebrow">${esc(quality.hero.eyebrow)}</div>
  <div class="h1">${esc(quality.hero.title)}</div>
  <div class="rule"></div>
  <p class="lead">${esc(quality.hero.description)}</p>
  <div class="h4">${esc(quality.qualityFramework.title)}</div>
  <div class="grid" style="grid-template-columns:repeat(5,1fr);gap:2.5mm;margin-bottom:5mm">
    ${quality.qualityFramework.items.map((x) => `<div class="box s" style="padding:2.6mm;border-top:.8mm solid var(--navy)"><div class="num">${esc(x.number)}</div><div style="font-weight:700;color:var(--navy);font-size:7.8pt;margin:.4mm 0 .8mm">${esc(x.title)}</div><div class="muted" style="font-size:6.6pt;line-height:1.35">${esc(x.description)}</div></div>`).join('')}
  </div>
  <div class="grid g2" style="gap:5mm">
    <div>
      <div class="h4">Inspection &amp; Testing</div>
      <table class="spec">${quality.inspectionTesting.tests.map((t) => `<tr><th>${esc(t.title)}</th><td>${esc(t.description)}</td></tr>`).join('')}</table>
      <div class="h4" style="margin-top:4mm">Testing Equipment</div>
      <ul class="tick" style="font-size:7.4pt">${machines.testing.map((t) => `<li><b style="color:var(--navy)">${esc(t.name)}</b> — <span class="muted">${esc(t.category)}</span></li>`).join('')}</ul>
    </div>
    <div>
      <div class="h4">Applicable Standards</div>
      <table class="data"><tr><th style="width:24mm">Code</th><th>Scope</th></tr>${quality.standards.standards.map((s) => `<tr><td>${esc(s.code)}</td><td>${esc(s.name)}</td></tr>`).join('')}</table>
      <div class="h4" style="margin-top:4mm">${esc(quality.packaging.title)}</div>
      <div class="grid g3" style="gap:2mm">${quality.packaging.options.map((o) => `<div class="box s" style="padding:2.4mm"><div style="font-weight:700;color:var(--navy);font-size:7.8pt">${esc(o.title)}</div><div class="muted" style="font-size:6.5pt;line-height:1.35">${esc(o.description)}</div></div>`).join('')}</div>
    </div>
  </div>`,
      n
    ),
});

/* ------------------------------------------------------------------ INDUSTRIES + INDEX */

addPage({
  kind: 'std',
  toc: { level: 0, title: 'Industries Served' },
  render: (n) =>
    std(
      'Industries <b>Served</b>',
      `
  <div class="eyebrow">Industries</div>
  <div class="h1">Trusted Across Critical Industries</div>
  <div class="rule"></div>
  <p class="lead">${esc(quality.applications.description)}</p>
  <div class="grid g2" style="gap:3.5mm">
    ${industries.map((x, i) => `<div class="box" style="display:flex;gap:3.5mm;padding:3.5mm"><div class="mono" style="font-size:15pt;font-weight:800;color:var(--sky);line-height:1">${pad2(i + 1)}</div><div><div class="h3" style="margin-bottom:.6mm">${esc(x.name)}</div><div class="muted" style="font-size:7.4pt;margin-bottom:1.4mm">${esc(x.description)}</div>${chips(x.applications, 's')}</div></div>`).join('')}
  </div>
  <div class="bp" style="margin-top:6mm;color:#fff;padding:6mm 7mm;display:flex;justify-content:space-between;align-items:center">
    <div><div class="eyebrow" style="color:var(--amber)">${esc(quality.cta.eyebrow)}</div><div style="font-size:14pt;font-weight:800;text-transform:uppercase">${esc(quality.cta.title)}</div><div style="color:#b8d3ef;font-size:8pt;margin-top:1mm">${esc(quality.cta.description)}</div></div>
    <div style="background:var(--amber);color:var(--navy);font-weight:800;padding:3mm 5mm;font-size:8.5pt;letter-spacing:.08em;white-space:nowrap">REQUEST A QUOTE</div>
  </div>`,
      n
    ),
});

addPage({
  kind: 'std',
  toc: { level: 0, title: 'Product Index (A–Z)' },
  render: (n) => {
    const rows = [...allProducts].sort((a, b) => a.name.localeCompare(b.name));
    const half = Math.ceil(rows.length / 2);
    const col = (list) =>
      `<table class="spec" style="font-size:7pt">${list
        .map((p) => `<tr><td style="padding:.8mm 1.5mm;font-size:7pt"><span class="mono" style="color:var(--muted);font-size:6pt">${pad2(productNoMap.get(p.id))}</span>&nbsp; ${esc(p.name)}</td><td class="mono" style="padding:.8mm 1.5mm;width:9mm;text-align:right;font-weight:700;color:var(--navy);font-size:7pt">${pad2(productPage.get(p.id) || 0)}</td></tr>`)
        .join('')}</table>`;
    return std(
      'Product <b>Index</b>',
      `<div class="eyebrow">Index</div><div class="h2">Product Index A–Z</div><div class="rule" style="margin-bottom:3mm"></div>
       <div class="grid g2" style="gap:6mm">${col(rows.slice(0, half))}${col(rows.slice(half))}</div>`,
      n
    );
  },
});

/* ------------------------------------------------------------------ BACK COVER */

addPage({
  kind: 'full',
  render: () => `<section class="page bp" style="color:#fff">
  <div style="position:absolute;top:30mm;left:0;right:0;display:flex;flex-direction:column;align-items:center">
    <div style="background:#fff;padding:5mm;border-radius:2mm"><img src="${LOGO}" style="width:62mm;height:62mm;object-fit:contain"></div>
    <div class="eyebrow" style="color:var(--amber);margin-top:9mm">Get in Touch</div>
    <div style="font-size:22pt;font-weight:800;text-transform:uppercase;letter-spacing:.02em;text-align:center;line-height:1.1">${esc(about.cta.title)}</div>
    <div style="color:#b8d3ef;font-size:9.5pt;margin-top:2.5mm;text-align:center;max-width:140mm">${esc(about.cta.description)} We respond with availability, pricing and lead time.</div>
  </div>
  <div style="position:absolute;left:14mm;right:14mm;top:170mm;display:grid;grid-template-columns:1fr 1fr;gap:5mm">
    ${[
      ['Call', company.phone],
      ['WhatsApp', company.whatsapp],
      ['Email', company.email],
      ['Website', 'www.ppfworks.in'],
    ]
      .map(([k, v]) => `<div style="border:.25mm solid rgba(255,255,255,.22);padding:4mm 5mm;background:rgba(255,255,255,.04)"><div class="eyebrow" style="color:var(--amber);margin:0 0 1mm">${k}</div><div style="font-size:12pt;font-weight:700">${esc(v)}</div></div>`)
      .join('')}
    <div style="border:.25mm solid rgba(255,255,255,.22);padding:4mm 5mm;background:rgba(255,255,255,.04)"><div class="eyebrow" style="color:var(--amber);margin:0 0 1mm">Office</div><div style="font-size:8.6pt;line-height:1.5">${esc(company.officeAddress)}</div></div>
    <div style="border:.25mm solid rgba(255,255,255,.22);padding:4mm 5mm;background:rgba(255,255,255,.04)"><div class="eyebrow" style="color:var(--amber);margin:0 0 1mm">Works</div><div style="font-size:8.6pt;line-height:1.5">${esc(company.factoryAddress)}</div></div>
  </div>
  <div style="position:absolute;left:14mm;right:14mm;bottom:12mm;border-top:.25mm solid rgba(255,255,255,.2);padding-top:4mm;display:flex;justify-content:space-between;font-size:6.6pt;color:#8fb7e3">
    <span>© ${YEAR} Prince Pipes &amp; Fittings. All rights reserved.</span>
    <span>Specifications are indicative and subject to change; please confirm with our team before ordering.</span>
  </div>
</section>`,
});

/* ------------------------------------------------------------------ TOC render */

function renderToc() {
  return `<div class="eyebrow">Contents</div><div class="h1">Inside This Catalogue</div><div class="rule"></div>
  <div class="grid" style="grid-template-columns:1.25fr 1fr;gap:8mm">
    <div>${toc
      .map(
        (t) => `<div class="toc-row l${t.level}">${t.level === 0 ? `<span class="i">${t.idx || ''}</span>` : ''}<span class="t">${esc(t.title)}</span><span class="d"></span><span class="p">${pad2(t.page)}</span></div>`
      )
      .join('')}</div>
    <div>
      <div class="box s" style="padding:4.5mm">
        <div class="h4">How to Use This Catalogue</div>
        <ul class="tick" style="font-size:7.6pt">
          <li>Stainless steel products are shown individually with their own grades, sizes, standards and connections.</li>
          <li>Carbon steel, duplex, super duplex, alloy steel and Inconel ranges open with a full specification sheet that applies to every product in that section.</li>
          <li>Each product carries a <b class="mono">PPF · NN</b> reference — quote it in your enquiry for faster processing.</li>
          <li>Material pages list grades, chemical composition and mechanical properties.</li>
          <li>Use the A–Z product index at the back to locate any item quickly.</li>
        </ul>
      </div>
      <div class="bp" style="margin-top:5mm;padding:5mm;color:#fff">
        <div class="eyebrow" style="color:var(--amber)">Quick Enquiry</div>
        <div style="font-size:11pt;font-weight:800">${esc(company.phone)}</div>
        <div style="color:#b8d3ef;font-size:7.6pt;margin-top:.6mm">WhatsApp ${esc(company.whatsapp)}<br>${esc(company.email)} · ppfworks.in</div>
      </div>
    </div>
  </div>`;
}

/* ------------------------------------------------------------------ assemble */

const FIT_SCRIPT = `<script>
(async()=>{try{await document.fonts.ready}catch(e){}
const bad=[];document.querySelectorAll('.page').forEach((p,i)=>{p.querySelectorAll('[data-fit]').forEach(el=>{if(el.scrollHeight>el.clientHeight+2)bad.push((i+1)+':'+el.dataset.fit+':'+(el.scrollHeight-el.clientHeight))})});
document.body.setAttribute('data-overflow',bad.join('|')||'none');})();
</script>`;

const html = `<!doctype html><html lang="en"><head><meta charset="utf-8"><title>Prince Pipes &amp; Fittings — Product Catalogue ${YEAR}</title>
<meta name="author" content="Prince Pipes &amp; Fittings"><meta name="description" content="Product catalogue: stainless steel, carbon steel, duplex, super duplex, alloy steel and Inconel 625 pipe fittings, flanges and fasteners.">
<style>${CSS}</style></head><body>
${pages.map((p, i) => p.render(i + 1)).join('\n')}
${FIT_SCRIPT}
</body></html>`;

const htmlPath = path.join(BUILD, 'catalogue.html');
fs.writeFileSync(htmlPath, html);
console.log(`✓ HTML: ${htmlPath} (${pages.length} pages, ${totalProducts} products)`);

/* ------------------------------------------------------------------ render PDF */

if (process.env.CATALOGUE_SKIP_PDF === '1') process.exit(0);

function findChrome() {
  const c = [
    process.env.CHROME_PATH,
    'C:/Program Files/Google/Chrome/Application/chrome.exe',
    'C:/Program Files (x86)/Google/Chrome/Application/chrome.exe',
    'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe',
    'C:/Program Files/Microsoft/Edge/Application/msedge.exe',
    '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
    '/usr/bin/google-chrome',
    '/usr/bin/chromium',
    '/usr/bin/chromium-browser',
  ].filter(Boolean);
  const hit = c.find((p) => fs.existsSync(p));
  if (!hit) throw new Error('Chrome/Edge not found — set CHROME_PATH');
  return hit;
}

const chrome = findChrome();
const profile = path.join(BUILD, 'chrome-profile');
const chromeEnv = { ...process.env, TEMP: BUILD, TMP: BUILD, TMPDIR: BUILD };
const baseArgs = [
  '--headless=new',
  '--disable-gpu',
  '--no-first-run',
  '--no-default-browser-check',
  '--disable-extensions',
  '--allow-file-access-from-files',
  `--user-data-dir=${profile}`,
  '--virtual-time-budget=20000',
];
const fileUrl = pathToFileURL(htmlPath).href;

// 1) layout check
const dom = spawnSync(chrome, [...baseArgs, '--dump-dom', fileUrl], { env: chromeEnv, encoding: 'utf8', maxBuffer: 64 * 1024 * 1024, timeout: 180000 });
const m = /data-overflow="([^"]*)"/.exec(dom.stdout || '');
if (!m) {
  console.warn('! could not verify layout (no data-overflow marker)', dom.stderr?.slice(0, 500));
} else if (m[1] !== 'none') {
  console.error(`✗ Overflowing content detected (page:element:px):\n  ${m[1].split('|').join('\n  ')}`);
  if (process.env.CATALOGUE_ALLOW_OVERFLOW !== '1') process.exit(2);
} else {
  console.log('✓ Layout check: no overflow');
}

// Optional: CATALOGUE_PREVIEW="1,3,6" (or "all") → PNG screenshots of those pages, then stop.
if (process.env.CATALOGUE_PREVIEW) {
  const want = process.env.CATALOGUE_PREVIEW === 'all' ? pages.map((_, i) => i + 1) : process.env.CATALOGUE_PREVIEW.split(',').map(Number);
  const prevDir = path.join(BUILD, 'preview');
  fs.mkdirSync(prevDir, { recursive: true });
  for (const n of want) {
    const f = path.join(prevDir, `page-${pad2(n)}.html`);
    fs.writeFileSync(f, `<!doctype html><html><head><meta charset="utf-8"><style>${CSS}.page{margin:0!important;box-shadow:none!important}body{background:#fff}</style></head><body>${pages[n - 1].render(n)}</body></html>`);
    spawnSync(chrome, [...baseArgs, '--hide-scrollbars', '--window-size=794,1123', '--force-device-scale-factor=1.4', `--screenshot=${path.join(prevDir, `page-${pad2(n)}.png`)}`, pathToFileURL(f).href], { env: chromeEnv, timeout: 120000 });
  }
  console.log(`✓ Previews in ${prevDir}`);
  process.exit(0);
}

// 2) print
const pdfTmp = path.join(BUILD, 'catalogue.pdf');
if (fs.existsSync(pdfTmp)) fs.rmSync(pdfTmp);
const pr = spawnSync(chrome, [...baseArgs, '--no-pdf-header-footer', `--print-to-pdf=${pdfTmp}`, fileUrl], { env: chromeEnv, encoding: 'utf8', timeout: 300000 });
if (!fs.existsSync(pdfTmp)) {
  console.error('✗ PDF not produced', pr.stderr?.slice(0, 1000));
  process.exit(1);
}
for (const out of OUTPUTS) {
  fs.mkdirSync(path.dirname(out), { recursive: true });
  fs.copyFileSync(pdfTmp, out);
  console.log(`✓ PDF: ${path.relative(ROOT, out)} (${(fs.statSync(out).size / 1024 / 1024).toFixed(2)} MB)`);
}
