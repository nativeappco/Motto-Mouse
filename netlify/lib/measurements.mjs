// Turns the graded spec table read out of a tech pack into one line per point of measure: the base size's
// measurement and how it changes from size to size. Whatever writes customer copy from these lines only has
// to pick, relabel and order them, never work a number out.

// Column headings that are sizes: 8, 10 … 20, XS … XL, S/M, M/L, L/XL and one-size.
const LETTER = "(?:X{0,3}S|M|X{0,3}L)";
const ONE_SIZE = /^(?:ONE\s*SIZE|O\/S|OS|OSFA)$/;
const SIZE = new RegExp(`^(?:\\d{1,2}|${LETTER}|${LETTER}\\s*/\\s*${LETTER}|ONE\\s*SIZE|O/S|OS|OSFA)$`);

// Measurements are compared to this many cm, so 0.6 + 0.6 + 0.6 reads as a steady 0.6 grade.
const TOLERANCE = 0.051;

const sizeOf = (heading) => heading.toUpperCase().replace(/^SIZE\s+/, "").replace(/\s+/g, " ").trim();
const round = (n) => Math.round(n * 100) / 100;
const cm = (n) => `${round(n)}cm`;

function number(cell) {
  const m = /^(-?\d+(?:\.\d+)?)\s*(?:cm)?$/i.exec(String(cell ?? "").trim());
  return m ? Number(m[1]) : null;
}

// The Markdown tables in `markdown`, each with the "###" heading above it (if any) and its rows of cells.
function tables(markdown) {
  const out = [];
  let current = null;
  let heading = null;
  for (const line of markdown.split("\n")) {
    const text = line.trim();
    if (!text.startsWith("|")) {
      current = null;
      const h = /^#{3,}\s+(.+)$/.exec(text);
      if (h) heading = h[1].trim();
      continue;
    }
    const cells = text.replace(/^\||\|$/g, "").split("|").map((c) => c.trim());
    if (cells.every((c) => /^:?-+:?$/.test(c))) continue;
    if (!current) out.push((current = { heading, rows: [] }));
    current.rows.push(cells);
  }
  return out;
}

// "Size 8" for a numbered or lettered size; a combined size (S/M) reads better without the word.
const named = (size) => (size.includes("/") ? size : `Size ${size}`);

function line(label, sizes, values, printedGrade) {
  const present = sizes.map((size, i) => ({ size, value: values[i] })).filter((x) => x.value != null);
  if (present.length === 0) return null;
  if (sizes.length === 1 && ONE_SIZE.test(sizes[0])) return `${label}: ${cm(present[0].value)}`;

  const each = (sep, join) => present.map((x) => join(x)).join(sep);
  // Combined sizes are few and don't grade evenly, so each one is given.
  if (sizes.every((s) => s.includes("/"))) return `${label}: ${each(", ", (x) => `${cm(x.value)} for ${x.size}`)}`;

  const base = present.find((x) => x.size === "8") ?? present.find((x) => x.size === "S") ?? present[0];
  const steps = present.slice(1).map((x, i) => round(x.value - present[i].value));
  const steady = steps.every((s) => Math.abs(s - steps[0]) < TOLERANCE);
  // A size left blank in the middle of the run would make its neighbours look like a double step.
  const complete = present.length === sizes.length;
  const grade = steps.length === 0 ? printedGrade : steady && complete ? steps[0] : null;
  const agrees = printedGrade == null || grade == null || Math.abs(printedGrade - grade) < TOLERANCE;
  if (grade == null || !agrees) {
    const note = !agrees ? `the grade column says ${cm(printedGrade)}, the sizes don't follow it` : "the grade varies between sizes";
    return `${label}: ${each(", ", (x) => `${x.size} = ${cm(x.value)}`)} (${note})`;
  }
  const change = Math.abs(grade) < TOLERANCE ? "same in all sizes" : `${grade > 0 ? "+" : "-"}${cm(Math.abs(grade))} per size`;
  return `${label}: ${cm(base.value)} for ${named(base.size)}, ${change}`;
}

// Returns the lines as text, or null when `markdown` has no measurement table with size columns.
export function measurementLines(markdown) {
  const blocks = [];
  for (const table of tables(markdown ?? "")) {
    const [head, ...rows] = table.rows;
    const sizes = head.map(sizeOf);
    const sizeCols = sizes.flatMap((s, i) => (SIZE.test(s) ? [i] : []));
    if (sizeCols.length === 0) continue;
    const gradeCol = head.findIndex((h) => /grade/i.test(h));
    const titled = head.findIndex((h) => /point of measure|\bpom\b|measurement|description/i.test(h));
    const labelCol = titled >= 0 ? titled : head.findIndex((h, i) => !sizeCols.includes(i) && i !== gradeCol && !/^(ref|tol)/i.test(h));
    if (labelCol < 0) continue;

    const lines = rows.flatMap((cells) => {
      const label = cells[labelCol]?.trim();
      if (!label) return [];
      const text = line(label, sizeCols.map((i) => sizes[i]), sizeCols.map((i) => number(cells[i])), gradeCol >= 0 ? number(cells[gradeCol]) : null);
      return text ? [text] : [];
    });
    if (lines.length) blocks.push({ heading: table.heading, lines });
  }
  if (blocks.length === 0) return null;
  // Several tables (one per garment piece, say) keep their headings so the lines can be told apart.
  return blocks.map((b) => [...(blocks.length > 1 && b.heading ? [`${b.heading}:`] : []), ...b.lines].join("\n")).join("\n\n");
}

// ---------- Garment measurements (mmm.garment_measurements) ----------
// The same spec table as numbers the theme can lay out: one row per measurement a shopper uses, with a value
// for every size, so the product page can show the measurements of whichever size is picked. Shape:
//   { unit: "cm", base_size: "8", source: "techpack", sizes: ["8", "10", …],
//     rows: [{ key: "bust", label: "Bust", values: [94, 99, …] }, …] }
// Rows come in the order the product page's fit card wants for the kind of garment (it shows the first 4).
// The kind is worked out from the points of measure themselves: a rise or inside leg means pants, a bust and
// a hip a dress, a bust a top, a waist and hip without a bust a skirt.

export const GARMENT_LABELS = {
  bust: "Bust",
  waist: "Waist",
  hip: "Hip",
  shoulder: "Shoulder",
  front_length: "Front length",
  back_length: "Back length",
  sleeve: "Sleeve",
  hem: "Hem",
  bicep: "Bicep",
  inleg: "Inside leg",
  front_rise: "Front rise",
  back_rise: "Back rise",
  length: "Length",
  thigh: "Thigh",
  leg_opening: "Leg opening",
  waist_stretched: "Waist, stretched",
};

const GARMENT_ORDER = {
  top: ["bust", "shoulder", "front_length", "sleeve", "back_length", "waist", "hem", "bicep"],
  pant: ["waist", "hip", "inleg", "front_rise", "length", "thigh", "leg_opening", "back_rise", "waist_stretched"],
  skirt: ["waist", "hip", "length", "hem", "waist_stretched"],
  dress: ["bust", "waist", "hip", "front_length", "shoulder", "sleeve", "back_length", "hem"],
};

// Point of measure (as printed, upper case) -> key. Within a key, an earlier pattern is the better match, so
// "WAIST CIRCUMFERENCE - RELAXED" wins over a plain "WAIST CIRCUMFERENCE" on the same sheet.
// Built from the points of measure on Motto's tech packs (Dec 2026).
const POM = {
  bust: [/^BUST CIRCUMFERENCE AT UNDERARM$/, /^BUST CIRCUMFERENCE( AT UNDERARM)?$/, /^BUST CIRCUMFERENCE AT UNDERARM,/],
  waist: [
    /^WAIST CIRCUMFERENCE - RELAXED$/,
    /^WAIST CIRCUMFERENCE - ELASTIC RELAXED$/,
    /^WAIST - ELASTIC RELAXED$/,
    /^WAIST CIRCUMFERENCE,? \d+ ?CM (DOWN )?(BELOW|FROM) UNDERARM$/,
    /^WAIST CIRCUMFERENCE$/,
  ],
  waist_stretched: [/^WAIST CIRCUMFERENCE - MAXIMUM STRETCH$/, /^WAIST MUST STRETCH UP TO THIS MEASUREMENT$/],
  hip: [/^HIP CIRCUMFERENCE/],
  shoulder: [/^BACK SHOULDER WIDTH$/, /^SHOULDER WIDTH$/, /^BACK SHOULDER WIDTH/],
  front_length: [
    /^HPS TO FRONT HEM( LENGTH)?$/,
    /^HPS NECK TO FRONT HEM$/,
    /^BASE OF FRONT STRAP TO FRONT HEM$/,
    /^(TOP )?FRONT NECK TO HEM/,
    /^CENTRE FRONT LENGTH$/,
    /^CENTRE FRONT (NECK )?TO HEM/,
  ],
  back_length: [/^CENTRE BACK NECK TO HEM( LENGTH)?$/, /^HPS TO BACK HEM( LENGTH)?$/, /^HPS NECK TO BACK HEM$/, /^(TOP )?CENTRE BACK (NECK )?TO HEM/],
  sleeve: [/^SLEEVE LENGTH,? INCLUDING CUFF$/, /^SLEEVE LENGTH$/, /^SLEEVE LENGTH,? (FROM )?HPS( TO HEM)?$/],
  hem: [/^HEM CIRCUMFERENCE$/, /^HEM CIRCUMFERENCE,? (AT )?BOTTOM OF SIDE SEAMS?( ACROSS)?$/, /^HEM CIRCUMFERENCE, STRAIGHT ACROSS$/],
  bicep: [/^BICEP WIDTH AT UNDERARM$/, /^SLEEVE GIRTH AT UNDERARM$/],
  inleg: [/^INLEG LENGTH$/],
  front_rise: [/^FRONT RISE,? INC(LUDING|\.) WAISTBAND$/, /^FRONT RISE/],
  back_rise: [/^BACK RISE,? INC(LUDING|\.) WAISTBAND$/, /^BACK RISE/],
  length: [/^OUTLEG LENGTH/, /^CENTRE FRONT LENGTH( INCLUDING WAISTBAND)?$/, /^SIDE SEAM LENGTH$/],
  thigh: [/^THIGH CIRCUMFERENCE/],
  leg_opening: [/^LEG OPENING CIRCUMFERENCE/],
};

// Lining and one-side measurements aren't the garment a shopper wears.
const NOT_GARMENT = /\b(LINING|LEFT|RIGHT)\b/;

const tidy = (n) => Math.round(n * 10) / 10;

function kindOf(keys) {
  if (keys.has("inleg") || keys.has("front_rise") || keys.has("back_rise")) return "pant";
  if (keys.has("bust")) return keys.has("hip") ? "dress" : "top";
  if (keys.has("waist") && keys.has("hip")) return "skirt";
  return "top";
}

// One table's measurements: { sizes, base, rows: Map key -> values } or null if it has no size columns.
function garmentTable(table) {
  const [head, ...body] = table.rows;
  const sizes = head.map(sizeOf);
  const sizeCols = sizes.flatMap((s, i) => (SIZE.test(s) ? [i] : []));
  if (sizeCols.length === 0) return null;
  const gradeCol = head.findIndex((h) => /grade/i.test(h));
  const titled = head.findIndex((h) => /point of measure|\bpom\b|measurement|description/i.test(h));
  const labelCol = titled >= 0 ? titled : head.findIndex((h, i) => !sizeCols.includes(i) && i !== gradeCol && !/^(ref|tol)/i.test(h));
  if (labelCol < 0) return null;

  const names = sizeCols.map((i) => sizes[i]);
  const baseIndex = Math.max(0, names.indexOf("8") >= 0 ? names.indexOf("8") : names.indexOf("S"));
  const found = new Map(); // key -> { rank, values }
  for (const cells of body) {
    const label = (cells[labelCol] ?? "").replace(/\s+/g, " ").trim().toUpperCase();
    if (!label || NOT_GARMENT.test(label)) continue;
    let values = sizeCols.map((i) => number(cells[i]));
    if (values.every((v) => v == null)) continue;
    // A sheet that fills in only the base size and a grade: the other sizes follow the grade.
    const grade = gradeCol >= 0 ? number(cells[gradeCol]) : null;
    if (grade != null && values[baseIndex] != null) values = values.map((v, i) => v ?? values[baseIndex] + grade * (i - baseIndex));
    values = values.map((v) => (v == null ? null : tidy(v)));
    for (const [key, patterns] of Object.entries(POM)) {
      const rank = patterns.findIndex((p) => p.test(label));
      if (rank < 0) continue;
      if (!found.has(key) || rank < found.get(key).rank) found.set(key, { rank, values });
      break;
    }
  }
  return { sizes: names, base: names[baseIndex], found };
}

// Returns the object above, or null when the text has no spec table with at least 2 measurements a shopper uses.
export function garmentMeasurements(markdown) {
  let best = null;
  for (const table of tables(markdown ?? "")) {
    if (table.heading && NOT_GARMENT.test(table.heading.toUpperCase())) continue;
    const t = garmentTable(table);
    // Several tables (one per garment piece, say): the one with the most measurements a shopper uses.
    if (t && (!best || t.found.size > best.found.size)) best = t;
  }
  if (!best) return null;

  const kind = kindOf(new Set(best.found.keys()));
  // Pants and skirts measure their length down the centre front.
  if ((kind === "pant" || kind === "skirt") && best.found.has("front_length") && !best.found.has("length")) {
    best.found.set("length", best.found.get("front_length"));
    best.found.delete("front_length");
  }
  const keys = GARMENT_ORDER[kind].filter((k) => best.found.has(k));
  if (keys.length < 2) return null;
  return {
    unit: "cm",
    base_size: best.base,
    source: "techpack",
    sizes: best.sizes,
    rows: keys.map((key) => ({ key, label: GARMENT_LABELS[key], values: best.found.get(key).values })),
  };
}
