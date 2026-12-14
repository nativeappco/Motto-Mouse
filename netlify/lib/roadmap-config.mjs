// The roadmap's areas, phases and statuses. Change them here: the page reads them from /api/roadmap,
// and the server only accepts these values. Renaming a phase or status key strands the rows that use
// the old one, so add a migration that updates them in the same change.

export const AREAS = ["Merchandising", "Pelican", "Mouse", "Product page", "Content and GEO", "Site", "Advice"];

// Board columns, in order.
export const PHASES = [
  { key: "before_christmas", label: "Before Christmas" },
  { key: "extra_day", label: "Extra day" },
  { key: "january", label: "January" },
  { key: "later", label: "Later" },
  { key: "parked", label: "Parked" },
];

// "done" items leave the board for the Changelog.
export const STATUSES = [
  { key: "todo", label: "To do" },
  { key: "doing", label: "In progress" },
  { key: "waiting", label: "Waiting on Motto" },
  { key: "done", label: "Done" },
];

export const DONE = "done";
