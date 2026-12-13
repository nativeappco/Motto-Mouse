# Roadmap

Motto's open work in one place, and everything that's shipped.

## The board

One column per phase: **Before Christmas**, **Extra day**, **January**, **Later** and **Parked**. The number next to each is how many items are showing in it.

Each card shows the item's status, its area, who owns it and how many links it has. **Urgent** items carry a red pill.

| Status | Colour |
| --- | --- |
| To do | Plain |
| In progress | Blue |
| Waiting on Motto | Yellow |
| Done | Green |

Click a card to open it: notes, links (they open in a new tab) and where the item came from.

On a phone, swipe sideways to move between columns.

## Filters

Search looks through titles and notes. Area, owner and status narrow it down further. Mouse remembers your filters on that browser.

## Changelog

Done items leave the board and move to **Changelog**, grouped by the month they were finished, newest first. The date is set when an item is marked done, and cleared if it's moved back.

## Editing

Only roadmap editors can change anything. Everyone else signed in to Mouse can see it all.

- **Change a field**: open the item and edit it. It saves as soon as you leave the field. *Saved* shows at the top of the panel, or what went wrong.
- **Add an item**: **Add item** at the bottom of a column. It starts in that column (and in the area, owner and status you've filtered by).
- **Move an item**: drag the card to another column or another spot in its column. On a phone, press and hold the card first. The **Phase** in the panel moves it too, to the bottom of the new column.
- **Notes**: one box per bullet. Enter starts a new bullet. The arrows reorder them.
- **Links**: a label and a full URL (starting https://).
- **Delete**: at the bottom of the panel, then confirm.

## Setting it up

These live in the Mouse site's environment variables on Netlify.

| Variable | What it does |
| --- | --- |
| `APP_USERS` | Extra logins beside the shared one, as `name:password` pairs separated by commas, e.g. `martin:a-long-password`. Passwords can't contain commas. |
| `ROADMAP_EDITORS` | Logins that can edit the roadmap, separated by commas, e.g. `martin`. |

Areas, phases and statuses are set in `netlify/lib/roadmap-config.mjs`. The items live in the `roadmap_items` table in Netlify Database. `roadmap-seed.json` holds the first 38: `node scripts/roadmap-seed.mjs` turns it into a migration, which adds missing items and never overwrites ones that have been changed since.
