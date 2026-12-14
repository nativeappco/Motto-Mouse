import { FILTERS, TABLE } from "./colour-table.mjs";

// The colour filter: which of Motto's filter colours (Shopify's Color entries, custom.colour) a Rex colour name
// stands for. "CHOC/PINK" is Brown and Pink; "BLACK ANIMAL" is Black and Animal Print.
//
// A colour name the sheet lists (colour-table.mjs) gets exactly the sheet's colours, and so does one added to the
// sheet from the Mapping page (colour-additions.mjs, passed in as `added`). Any other, which Rex gains all the
// time, is read word by word: each word that names a colour or a pattern adds its filter colours
// (WORDS below), and short forms like BLK, BRWN and NVY are known. A name with no known word gets nothing, and
// the sync says so; it can then be added to the sheet on the Mapping page.

export { FILTERS };
export const COLOUR_METAOBJECT = "shopify--color-pattern";
export const FILTER_HANDLES = FILTERS.map((f) => f.handle);
export const filterLabel = (handle) => FILTERS.find((f) => f.handle === handle)?.label ?? handle;

// Words (after normalise) and the filter colours each stands for.
const WORDS = {
  // Black
  black: ["black"], blk: ["black"], b: ["black"], jet: ["black"],
  // White
  white: ["white"], wht: ["white"], wte: ["white"], wt: ["white"], w: ["white"], cloud: ["white"], chalk: ["white", "neutral"],
  cream: ["white", "neutral"], ivory: ["white", "neutral"], ivry: ["white", "neutral"], milk: ["white", "neutral"],
  pearl: ["white", "neutral"], vanilla: ["white", "neutral"],
  // Neutral
  neutral: ["neutral"], off: ["neutral"], almond: ["neutral"], beige: ["neutral"], bei: ["neutral"], bone: ["neutral"], ecru: ["neutral"],
  natural: ["neutral"], nude: ["neutral"], oatmeal: ["neutral"], oyster: ["neutral"], putty: ["neutral"], sand: ["neutral"],
  stone: ["neutral", "grey"], blush: ["neutral", "pink"], camel: ["neutral", "brown"], caramel: ["neutral", "brown"],
  latte: ["neutral", "brown"], mushroom: ["neutral", "brown"], tan: ["neutral", "brown"], taupe: ["neutral", "brown"],
  champagne: ["neutral", "gold"],
  // Brown
  brown: ["brown"], brwn: ["brown"], chestnut: ["brown"], choc: ["brown"], chocolate: ["brown"], cocoa: ["brown"],
  coffee: ["brown"], earth: ["brown"], espresso: ["brown"], mahogany: ["brown"], mocha: ["brown"], nutmeg: ["brown"],
  walnut: ["brown"], bronze: ["brown", "gold"], cinnamon: ["brown", "orange"], ginger: ["brown", "orange"],
  rust: ["brown", "orange"], sienna: ["brown", "orange"], spice: ["brown", "orange"], terra: ["brown", "orange"],
  terracotta: ["brown", "orange"],
  // Blue and navy
  blue: ["blue"], blu: ["blue"], cobalt: ["blue"], cornflower: ["blue"], cornflw: ["blue"], sky: ["blue"], duck: ["blue"],
  
  electric: ["blue"], ice: ["blue"], iris: ["blue", "purple"], marine: ["blue"], ocean: ["blue"], periwinkle: ["blue", "purple"],
  sapphire: ["blue"], slate: ["blue", "grey"], slt: ["blue"], steel: ["blue", "grey"], indigo: ["blue"], azure: ["blue"],
  aqua: ["blue", "green"], lagoon: ["blue", "green"], petrol: ["blue", "green"], teal: ["blue", "green"], turquoise: ["blue", "green"],
  navy: ["blue", "navy"], nvy: ["blue", "navy"], ink: ["blue", "navy"], midnight: ["blue", "navy"],
  // Green
  green: ["green"], grn: ["green"], apple: ["green"], avocado: ["green"], bottle: ["green"], emerald: ["green"], forest: ["green"],
  jade: ["green"], khaki: ["green"], kahki: ["green"], lime: ["green"], mint: ["green"], moss: ["green"], olive: ["green"],
  sage: ["green"], pine: ["green"], chartreuse: ["green", "yellow"],
  // Yellow
  yellow: ["yellow"], yelw: ["yellow"], ylw: ["yellow"], banana: ["yellow"], butter: ["yellow"], lemon: ["yellow"], mustard: ["yellow"],
  must: ["yellow"], ochre: ["yellow"], sunshine: ["yellow"], marigold: ["yellow", "orange"],
  // Orange
  orange: ["orange"], orng: ["orange"], orang: ["orange"], apricot: ["orange"], copper: ["orange", "gold"], fire: ["orange"],
  flame: ["orange"], tangello: ["orange"], tangelo: ["orange"], tangerine: ["orange"], coral: ["orange", "pink"],
  peach: ["orange", "pink"], brick: ["orange", "red"], tomato: ["orange", "red"],
  // Pink
  pink: ["pink"], barbie: ["pink"], floss: ["pink"], musk: ["pink"], peony: ["pink"], rose: ["pink"], rosehip: ["pink"],
  berry: ["pink", "purple"], fuchsia: ["pink", "purple"], magenta: ["pink", "purple"], mauve: ["pink", "purple"], orchid: ["pink", "purple"],
  cranberry: ["pink", "red"], lippy: ["pink", "red"], raspberry: ["pink", "red"], rouge: ["pink", "red"], watermelon: ["pink", "red"],
  // Purple
  purple: ["purple"], aubergine: ["purple"], lilac: ["purple"], plum: ["purple"], violet: ["purple"], lavender: ["purple"], wisteria: ["purple"],
  // Red
  red: ["red"], burgundy: ["red"], burgand: ["red"], cherry: ["red"], claret: ["red"], crimson: ["red"], merlot: ["red"],
  scarlet: ["red"], wine: ["red"],
  // Grey
  grey: ["grey"], gray: ["grey"], charcoal: ["grey"], charc: ["grey"], dove: ["grey"], marle: ["grey"], smoke: ["grey"],
  gunmetal: ["grey", "silver"], gun: ["grey", "silver"], metallicgrey: ["grey", "silver"], lurex: ["grey", "silver"],
  // Gold and silver
  gold: ["gold"], foil: ["gold"], plated: ["gold"], metals: ["gold", "silver"], silver: ["silver"], pewter: ["silver"],
  diamante: ["silver"], pave: ["silver"], metallic: ["silver"], chrome: ["silver"],
  // Denim
  denim: ["denim"], chambray: ["denim"], chambr: ["denim"], cham: ["denim"], wash: ["denim"], washed: ["denim"],
  // Animal print
  animal: ["animal-print"], anima: ["animal-print"], animalprint: ["animal-print"], cheetah: ["animal-print"], croc: ["animal-print"], leopard: ["animal-print"],
  snake: ["animal-print"], tortoise: ["animal-print"], zebra: ["animal-print"], giraffe: ["animal-print"], tiger: ["animal-print"],
  // Stripe (stripes and checks)
  stripe: ["stripe"], stripes: ["stripe"], strip: ["stripe"], striped: ["stripe"], pinstripe: ["stripe"], check: ["stripe"], checked: ["stripe"],
  gingham: ["stripe"], herringbone: ["stripe"], houndstooth: ["stripe"], lines: ["stripe"], plaid: ["stripe"], tartan: ["stripe"],
  // Print
  print: ["print"], abstract: ["print"], abs: ["print"], artwork: ["print"], assorted: ["print"], aztec: ["print"], boho: ["print"],
  bridle: ["print"], brushstroke: ["print"], butterfly: ["print"], camo: ["print"], chain: ["print"], chains: ["print"], coinspot: ["print"],
  deco: ["print"], diamond: ["print"], dotty: ["print"], floral: ["print"], geometric: ["print"], geometri: ["print"], hearts: ["print"],
  jacquard: ["print"], leaf: ["print"], marble: ["print"], mixed: ["print"], multi: ["print"], neon: ["print"], ornate: ["print"],
  paisley: ["print"], pasile: ["print"], paisle: ["print"], palms: ["print"], patchwork: ["print"], patchw: ["print"], patchwor: ["print"],
  patchwrk: ["print"], patchwk: ["print"], pattern: ["print"], pinspot: ["print"], rainbow: ["print"], scarf: ["print"], shapes: ["print"],
  sketch: ["print"], smuge: ["print"], speckle: ["print"], speckl: ["print"], spot: ["print"], spots: ["print"], spotty: ["print"],
  stars: ["print"], swirl: ["print"], swoosh: ["print"], tapestry: ["print"], tropical: ["print"], tyedye: ["print"], tiedye: ["print"],
  window: ["print"], zig: ["print"], zag: ["print"], zodiac: ["print"],
};

// "Black-Gold Stitch" → "BLACK-GOLD STITCH"; the sheet's names are kept this way too.
export const normalise = (s) => String(s ?? "").trim().toUpperCase().replace(/\s+/g, " ");

// Words that run together ("BLACKSPECKLE", "METALLICGREY") are split where a known word ends.
function split(word) {
  if (WORDS[word]) return [word];
  for (let i = word.length - 1; i >= 2; i--) {
    const head = word.slice(0, i);
    const tail = word.slice(i);
    if (WORDS[head] && WORDS[tail]) return [head, tail];
  }
  return [word];
}

// "Animal print" is one word (an animal print isn't a print).
const words = (name) => name.toLowerCase().replace(/animal[\s-]*print/g, "animalprint").split(/[^a-z0-9]+/).filter(Boolean).flatMap(split);

// The filter colours for one Rex colour name: { colours (handles), how: "table" | "added" | "words" | null }.
// `added` is the names added to the sheet in Mouse: { NAME: { colours } }.
export function filterColours(name, added = {}) {
  const key = normalise(name);
  if (!key) return { colours: [], how: null };
  if (TABLE[key]) return { colours: TABLE[key], how: "table" };
  if (added[key]) return { colours: added[key].colours, how: "added" };
  const colours = [];
  for (const w of words(key)) for (const c of WORDS[w] ?? []) if (!colours.includes(c)) colours.push(c);
  // In the sheet's order, so the same colours always come out the same way round.
  colours.sort((a, b) => FILTER_HANDLES.indexOf(a) - FILTER_HANDLES.indexOf(b));
  return { colours, how: colours.length ? "words" : null };
}

// The filter colours for a cell's colour names (a lookup can hold several): { colours, found: [{ name, colours, how }] }.
export function filterColoursFor(names, added = {}) {
  const found = names.map((name) => ({ name: normalise(name), ...filterColours(name, added) }));
  const colours = [];
  for (const f of found) for (const c of f.colours) if (!colours.includes(c)) colours.push(c);
  return { colours, found };
}

// Where the colour filter stands in Shopify, for the Mapping page: the filter colours and whether each is an
// entry of the Color list, and the entries of that list Mouse never writes (to be retired in Shopify).
export function describeColours(definitions) {
  const def = definitions?.product.find((d) => d.namespace === "custom" && d.key === "colour") ?? null;
  const entries = def?.choices ?? null;
  return {
    filters: FILTERS.map((f) => ({ ...f, inShopify: entries ? entries.includes(f.handle) : null })),
    extras: entries ? entries.filter((h) => !FILTER_HANDLES.includes(h)).map((h) => ({ handle: h, label: def.choiceLabels?.[h] ?? h })) : [],
    names: Object.keys(TABLE).length,
  };
}

// The whole sheet for the Mapping page: the client's names and those added in Mouse, in name order.
// [{ name, colours, how: "table" | "added", addedBy?, addedAt? }]
export function colourSheet(added = {}) {
  const rows = [
    ...Object.entries(TABLE).map(([name, colours]) => ({ name, colours, how: "table" })),
    ...Object.entries(added).filter(([name]) => !TABLE[name]).map(([name, a]) => ({ name, colours: a.colours, how: "added", addedBy: a.addedBy, addedAt: a.addedAt })),
  ];
  return rows.sort((a, b) => a.name.localeCompare(b.name));
}
