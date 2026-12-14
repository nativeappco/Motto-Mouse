import { getStore } from "@netlify/blobs";
import { FILTER_HANDLES, normalise } from "./colours.mjs";
import { TABLE } from "./colour-table.mjs";

// Rex colour names added to Motto's colour sheet from the Mapping page ("TOILET" → Brown). Kept apart from
// colour-table.mjs, which is regenerated from the client's sheet, so a new sheet never loses them.
// Stored as { names: { "TOILET": { colours: ["brown"], addedBy, addedAt } } }.

const STORE = "settings";
const KEY = "colour-additions";
const MAX_NAME = 100;

const store = () => getStore({ name: STORE, consistency: "strong" });

export async function loadColourAdditions() {
  const saved = await store().get(KEY, { type: "json" });
  return saved?.names ?? {};
}

// Checks a name and its filter colours from the client. Returns { name, colours } or { error }.
export function validateAddition(name, colours) {
  const key = normalise(name);
  if (!key) return { error: "Enter a colour name" };
  if (key.length > MAX_NAME) return { error: `A colour name is at most ${MAX_NAME} characters` };
  if (TABLE[key]) return { error: `${key} is already on Motto's colour sheet` };
  if (!Array.isArray(colours) || !colours.length) return { error: "Pick at least one filter colour" };
  const unknown = colours.find((c) => !FILTER_HANDLES.includes(c));
  if (unknown) return { error: `“${unknown}” isn't one of the filter colours` };
  // In the sheet's order, without repeats, like the sheet's own entries.
  return { name: key, colours: FILTER_HANDLES.filter((h) => colours.includes(h)) };
}

export async function addColour(name, colours, who) {
  const names = await loadColourAdditions();
  names[name] = { colours, addedBy: who, addedAt: new Date().toISOString() };
  await store().setJSON(KEY, { names });
  return names[name];
}

// Returns false when the name wasn't an added one.
export async function removeColour(name) {
  const names = await loadColourAdditions();
  if (!names[name]) return false;
  delete names[name];
  await store().setJSON(KEY, { names });
  return true;
}
