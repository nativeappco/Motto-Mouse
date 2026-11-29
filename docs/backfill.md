# Backfill

Mapping looks after products going forward. Backfill fixes the thousands already sitting in Shopify.

![Backfill page](images/backfill.jpg)

Three tools, use them in this order.

## 1. Audit Shopify

**Read only.** Scans every product and tells you what's what:

- How many use each theme template
- Which styles have colourways split across different groups (so swatches won't line up)
- What's missing or out of whack

![Audit report](images/backfill-audit.jpg)

Run it first. Run it again after any big change. It costs nothing.

## 2. Re-sync existing products

Pushes your current mappings onto products that already exist.

- **Dry run is on by default.** It works out every change and gives you a CSV report, but writes nothing.
- Read the report. Check the conflicts list from the audit.
- Happy? Untick dry run and do the real run.
- **Stop** any time. **Resume** picks up where it left off.
- Only one job runs at a time.

The real run writes to live products. Always dry run first. Always.

## 3. Migrate old subcategories

Moves the old subcategory fields (`custom.sub_categories`, `custom.subcategories`) onto the new setup. The form is pre-filled with both fields, so you normally just hit run.

Waiting on Motto to confirm the final subcategory list before this one goes live.
