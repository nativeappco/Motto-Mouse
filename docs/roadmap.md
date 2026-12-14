# Roadmap

Motto's open work in one place, and everything that's shipped.

## The board

One column per phase: **Triage**, **This Month**, **Next Month**, **Later** and **Parked**. New things land in Triage until they have a month. The number next to each is how many items are showing in it.

Each card shows the item's status, its area, who owns it, and how many links and comments it has. **Urgent** items carry a red pill.

| Status | Colour |
| --- | --- |
| To do | Plain |
| In progress | Blue |
| Waiting on Motto | Yellow |
| Done | Green |

Click a card to open it: notes, links (they open in a new tab), where the item came from, and the discussion.

On a phone, swipe sideways to move between columns.

## Filters

Search looks through titles and notes. Area, owner and status narrow it down further. Mouse remembers your filters on that browser.

## Changelog

Done items leave the board and move to **Changelog**, grouped by the month they were finished, newest first. The date is set when an item is marked done, and cleared if it's moved back.

## Discussion

Anyone signed in can comment on an item, at the bottom of its panel. Write your comment and press **Comment**, or Cmd+Enter (Ctrl+Enter on Windows). Enter on its own starts a new line.

You can delete your own comments. Admins can delete any comment. Comments show up on the [Activity](accounts.md#activity) page.

## Copy as Markdown

**Copy as Markdown** at the top of the panel copies the whole item: title, details, notes, links and the discussion. Paste it into Claude Code (or anywhere else) to start work on it.

## Editing

Only admins can change anything (see [roles](accounts.md#roles)). Everyone else signed in to Mouse can see it all. Every change is recorded on the [Activity](accounts.md#activity) page.

- **Change a field**: open the item and edit it. It saves as soon as you leave the field. *Saved* shows at the top of the panel, or what went wrong.
- **Add an item**: **Add item** at the bottom of a column. It starts in that column (and in the area, owner and status you've filtered by).
- **Move an item**: drag the card to another column or another spot in its column. On a phone, press and hold the card first. The **Phase** in the panel moves it too, to the bottom of the new column.
- **Notes**: one free-text box. Write it however you like; starting lines with `- ` makes a list in the Markdown copy.
- **Links**: a label and a full URL (starting https://).
- **Delete**: at the bottom of the panel, then confirm.

## Setting it up

Areas, phases and statuses are set in `netlify/lib/roadmap-config.mjs`. The items live in the `roadmap_items` table in Netlify Database. `roadmap-seed.json` holds the first 38: `node scripts/roadmap-seed.mjs` turns it into a migration, which adds missing items and never overwrites ones that have been changed since.
