// Turns the client's CSV (filter colour, "REX colours", count) into netlify/lib/colour-table.mjs.
import { readFileSync, writeFileSync } from "node:fs";
const text = readFileSync(process.argv[2], "utf8");
// Minimal CSV parse with quoted fields.
const rows = [];
let row = [], cell = "", q = false;
for (let i = 0; i < text.length; i++) {
  const c = text[i];
  if (q) { if (c === '"') { if (text[i + 1] === '"') { cell += '"'; i++; } else q = false; } else cell += c; }
  else if (c === '"') q = true;
  else if (c === ",") { row.push(cell); cell = ""; }
  else if (c === "\n") { row.push(cell); rows.push(row); row = []; cell = ""; }
  else if (c !== "\r") cell += c;
}
if (cell || row.length) { row.push(cell); rows.push(row); }
const handle = (s) => s.trim().toLowerCase().replace(/[^a-z0-9]+/g, "-");
const filters = [];
const table = new Map();
for (const r of rows) {
  const name = r[0]?.trim();
  if (!name || name === "Motto Colour Filters" || !r[1]) continue;
  const h = handle(name);
  filters.push({ handle: h, label: name });
  const names = r[1].split(",").map((s) => s.trim().toUpperCase().replace(/\s+/g, " ")).filter(Boolean);
  if (names.length !== Number(r[2])) console.error(`${name}: ${names.length} names, sheet says ${r[2]}`);
  for (const n of names) { if (!table.has(n)) table.set(n, []); if (!table.get(n).includes(h)) table.get(n).push(h); }
}
const sorted = [...table].sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0));
let out = `// Generated from Motto's "Colour Filters - REX colours applied" sheet (December 2026) by scripts/colour-table.mjs.
// Don't edit by hand: put the new sheet in and run \`node scripts/colour-table.mjs <csv>\` instead.
// FILTERS are the filter colours, as Shopify's Color entries (handle) and as the sheet names them (label).
// TABLE maps each Rex colour name (upper case, single spaces) to its filter colours.

export const FILTERS = [
${filters.map((f) => `  ${JSON.stringify(f)},`).join("\n")}
];

export const TABLE = {
${sorted.map(([n, hs]) => `  ${JSON.stringify(n)}: ${JSON.stringify(hs)},`).join("\n")}
};
`;
writeFileSync(process.argv[3], out);
console.log(`${filters.length} filters, ${table.size} Rex colours`);
