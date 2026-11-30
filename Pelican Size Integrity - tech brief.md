# Pelican Size Integrity - tech brief

Nov 30, 2026 · @Martin

## Summary

Size integrity scores every sized product on how well it's stocked in the sizes people actually buy, then uses that score in merchandising jobs to push good size runs up and broken ones down.

v1 scope:

- Detect size groups from variant options and recommend a weighting per group (AI for grouping and size order, maths for the weights).
- Let the merchant edit weights, the units that count as a full size, and the broken threshold.
- Score each product from current inventory only. No inventory history.
- Add "Size integrity" as a sort level in rulesets, plus a "Demote broken size runs" rule.
- Dashboard showing full, thin and broken counts and a product table.

Design: [Pelican Size Integrity canvas](https://claude.ai/artifact/HRnHM2XcQQmqDfpJh2nk5E)

## Scoring maths

The score is a demand-weighted availability percentage from 0 to 100, worked out per product from its variants' current available inventory.

```latex
\text{score} = 100 \times \frac{\sum_i w_i \cdot \min\left(\frac{q_i}{T}, 1\right)}{\sum_i w_i}
```

- w = the weight for size i in the product's size group
- q = available inventory for that size, summed across all variants with that size (e.g. every colour of a size M) and across locations
- T = units that count as a full size (default 3, set by the merchant)
- Cap at 1 so a pile of one size can't hide missing core sizes
- Divide by the sum of weights so the score still works when weights don't add to exactly 100

Statuses:

| Status | Score |
| --- | --- |
| Full | 85 and above |
| Thin | from the broken threshold (default 60) up to 84 |
| Broken | below the broken threshold |

Worked example with weights S 20, M 35, L 30, XL 15 and T = 3:

| Product | S | M | L | XL | Score |
| --- | --- | --- | --- | --- | --- |
| A | 10 | 0 | 1 | 5 | 45 (Broken) |
| B | 5 | 5 | 5 | 5 | 100 (Full) |

Rules:

- Inventory not tracked on a variant counts as fully in stock.
- A product with no size option, or a single size like "One size", is skipped and has no score.
- Products with a negative inventory count count that size as 0.
- Recalculate when inventory changes (webhook `inventory_levels/update`) and on each merchandising job run.

## Size groups and AI weighting

Use AI to sort out messy size labels, and plain maths to set the weights.

1. **Find the size option.** Pick the variant option named like Size, Sizes, Taille, Größe or Talla. If a store uses another name, the merchant picks it in the turn-on modal.
2. **Collect distinct size value sets.** Group products by their set of size values plus product type, e.g. {XS, S, M, L, XL} on Tops.
3. **AI step (one call per store, on turn-on and when new size values appear).** Send the distinct value sets and product types to the LLM and ask for JSON back: group name, canonical size order, and a mapping of raw values to canonical sizes ("Med" to M, "8/10" kept as its own size, "US 9" to 9). Merge sets that are clearly the same range. Validate the JSON and fall back to the store's variant position order if it fails.
4. **Recommended weights (maths, no AI).** For each group, take units sold per size from the last 365 days of orders (line items, refunds removed). Blend with a bell curve over the size order:

```latex
w_i = \lambda \cdot \text{sales share}_i + (1 - \lambda) \cdot \text{bell}_i, \quad \lambda = \frac{n}{n + 75}
```

- n = units sold in the group. Thin sales lean on the bell curve, strong sales lean on the store's own data.
- Bell curve: a normal curve centred on the middle of the size order, standard deviation = size count ÷ 4, normalised to 100.
- To soften stockout bias, count only sales from each product's first 28 days after it was published.
- Round weights to whole numbers using largest remainder so they add to 100, with a floor of 2 per size.

The merchant can then edit any weight. Store whether each group is `recommended` or `custom`, and offer "Reset to recommended".

## Data storage

Everything lives in Shopify, in line with how the rest of Pelican stores data.

| What | Where | Type |
| --- | --- | --- |
| Settings: on/off, size option name, full-size units, broken threshold | Shop metafield `pelican.size_integrity_settings` | json |
| Size groups: name, canonical order, value mapping, weights, recommended weights, recommended or custom | Metaobject `pelican_size_group`, one entry per group | json fields + single line text |
| Product's group | Product metafield `pelican.size_group` | metaobject\_reference |
| Product's score | Product metafield `pelican.size_integrity_score` | number\_integer |
| Product's status | Product metafield `pelican.size_integrity_status` | single\_line\_text (full, thin, broken) |

Notes:

- Scores as product metafields mean merchants can use them in Flow and Liquid, not just Pelican jobs. Check whether smart collection conditions support these metafield types before promising that.
- Only write the score metafield when the value changes, to keep write volume down on busy stores.
- Metafield definitions should be created on turn-on with app-owned namespaces so merchants can't break them.

## Merchandising job integration

Size integrity plugs into the existing rulesets in two ways, and both can be used together.

**1. Sort level.** Add "Size integrity" to the sort options, usable at any of the 3 stacked levels (from the tiebreak work for O'Neill). Sorts by score, high to low. Products with no score sort last at that level.

**2. Demote rule.** New rule "Demote broken size runs":

- When score is below: defaults to the store threshold, can be overridden per ruleset
- Move to: Bottom, or Down N places (default 3)
- Applied after the sort levels, before pinned products. Pinned products are never moved.
- Down N places keeps the product's relative order among other demoted products

**Triggers.** Add "On inventory change" alongside Daily and Hourly. Debounce it: collect changed products for 10 minutes, then re-sort only collections containing them. Cap at one re-sort per collection per 30 minutes so big stock syncs don't hammer the API.

**MCP.** Expose the sort level and rule through the existing ruleset tools, and add a `get_size_integrity` tool returning groups, weights and broken products, so merchants can ask Claude or ChatGPT "which best sellers are broken in my core sizes?"

## UI

Build with Polaris web components, matching the [design canvas](https://claude.ai/artifact/HRnHM2XcQQmqDfpJh2nk5E). No helper text under headings, toggles or fields.

**Turn-on modal** ([artboard](https://claude.ai/artifact/HRnHM2XcQQmqDfpJh2nk5E#artboard-TurnOn))

- "AI recommended" badge and the number of size groups found
- Size option select
- One row per group: checkbox, group name, product count, mini bar chart of the recommended weights
- Chips showing full-size units and broken threshold defaults
- Buttons: Edit weights (goes to dashboard), Turn on

**Dashboard** ([artboard](https://claude.ai/artifact/HRnHM2XcQQmqDfpJh2nk5E#artboard-Main))

- Title with Active/Off badge, Turn off and Add to merchandising job buttons
- Three counts: full size runs, thin, broken size runs
- Size weighting: group pills, AI recommended or Custom badge, running total %, Reset to recommended, a bar plus number input per size, full-size units and broken threshold inputs
- Products table for the selected group: product, stock-by-size cells (green at or above full units, yellow below, red at 0), score, status badge. Sorted worst first by default with a sort toggle.
- Editing weights shows a save bar. On save, re-score the group in the background.

**Ruleset editor** ([artboard](https://claude.ai/artifact/HRnHM2XcQQmqDfpJh2nk5E#artboard-Ruleset))

- "Size integrity" in each sort level select, with a New badge for the first 30 days
- Size integrity section: Demote broken size runs switch, threshold input, Bottom / Down N places segmented control, link to size weighting
- "On inventory change" added to the schedule options
- Before/After preview for a chosen collection, with demoted products marked

Plan gating: everything on all paid plans; "On inventory change" trigger on Pro and Max, matching scheduled automation.

## Edge cases, out of scope and acceptance

**Edge cases**

- Size plus another option (colour): score each product across all its sizes, summing every colour per size. Split products per colour are scored on their own.
- Product missing some sizes in its group (never made in XXL): only score the sizes the product actually has, so it isn't penalised for a size it was never offered in.
- New size values after turn-on: put them in an "Unsorted" state and re-run the AI step on the next daily job.
- Products in two groups (unlikely): use the group with the most matching values.
- Bundles and gift cards: skip products with no size option.

**Out of scope for v1**

- Inventory history or stockout-corrected demand
- Size substitution (a half size up or down)
- Per-location or per-market scoring
- Buy or allocation recommendations

**Acceptance criteria**

- [ ] Turning on detects size groups and shows AI-recommended weights in under 60 seconds on a 5,000-product store
- [ ] Weights add to 100 after recommendation, and edits save and show as Custom
- [ ] The worked example in Scoring maths returns 45 and 100
- [ ] Score and status metafields update within 10 minutes of an inventory change
- [ ] Size integrity works as a sort level at any of the 3 levels
- [ ] The demote rule moves broken products to the bottom or down N places, and never moves pinned products
- [ ] The MCP can read size integrity data and set the sort level and demote rule

**Open questions**

- Plan gating: is the "On inventory change" trigger Pro and Max only, or every paid plan?
- Should Thin products get a lighter demote, or only Broken?
