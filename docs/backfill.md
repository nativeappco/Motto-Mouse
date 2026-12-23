# Bulk jobs

In the **Shopify** menu. Field mapping looks after products going forward. Bulk jobs fix the thousands already sitting in Shopify.

![Bulk jobs page](images/backfill.jpg)

Three tools, use them in this order.

## 1. Audit Shopify

**Read only.** Scans every product and tells you what's what:

- How many use each theme template
- Which styles have colourways split across different groups (so swatches won't line up)
- What's missing or out of whack

![Audit report](images/backfill-audit.jpg)

Run it first. Re-sync won't start until the audit has recorded which group each style's colourways are in, so new colourways join the right one. Run it again after any big change, or after anyone moves products between groups by hand. It costs nothing.

## 2. Re-sync existing products

Pushes your current mappings onto products that already exist.

- Tick the fields to write: template, tags, badges, subcategories and so on. Rules are included. Tech pack fields are never re-synced, except **Garment measurements**.
- **Garment measurements** can be ticked to fill the How it fits card on products that already exist. It only uses tech packs Mouse has already read, so it costs nothing extra. A product whose tech pack hasn't been read yet is skipped, and the report says so. Sync that box on the Sync page to read it.
- **Colour [filter]** can be ticked too. It is written in full from each product's Rex colour name (see [Colour filter](mapping.md#colour-filter)), which is how the old Beige, Tan and Khaki entries get replaced across the catalogue.
- It works through every box with a REX Description, newest first. Only the newest box of each colourway is used.

- **Dry run is on by default.** It works out every change and gives you a CSV report, but writes nothing.
- Read the report. Check the conflicts list from the audit.
- Happy? Untick dry run and do the real run.
- **Stop** any time. **Resume** picks up where it left off.
- Only one job runs at a time.

The real run writes to live products. Always dry run first. Always.

## 3. Migrate old subcategories

Moves the values in the old subcategory fields (`custom.sub_categories`, `custom.subcategories`) into the new subcategory field. Both old fields are filled in for you; pick the new field, then run.

The translation comes from the Rules in [Field mapping](mapping.md#rules) that write to the new field. An old value that matches a rule's Airtable value becomes that rule's value. Values already in the new field are kept, the old fields aren't changed, and old values with no rule are listed in the report.

Waiting on Motto to confirm the final subcategory list before this one goes live.
