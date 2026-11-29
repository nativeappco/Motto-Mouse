# Mapping

This is the brain. Each mapping says "take this Airtable field, put it in that Shopify field, like this."

![Mapping modes](images/mapping-modes.jpg)

## The four modes

| Mode | What happens | Use it for |
| --- | --- | --- |
| **Merge** | Adds to what's already there. Keeps the rest | Tags, badges, anything other people also add to |
| **Replace** | Wipes the Shopify value and writes the Airtable one | Fields Airtable owns outright |
| **New** | Only fills the field if it's empty in Shopify | Starting values staff can change later |
| **Rules** | "If this field equals X, set that field to Y" | Templates, badges, anything conditional |

Not sure? **Merge**. It can't wipe anyone's work.

## Rules

![Rules mode](images/mapping-rules.jpg)

Rules are the "if this, then that" mapping. Real examples running now:

- Fabric Tag is **Tencel Basic**, **Tencel/Linen** or **Tencel Denim** → theme template **tencel-template**
- Sub-Category is **Blogger** → theme template **blogger-shirt**
- Blogger → Product Badges **2 for $230** (once the new code is live; badges add only, they never remove one that's already there)

Add a row per value.

## Tag prefix

Set a prefix and Mouse stamps it on the front of every tag that mapping writes. Eg REX Description with prefix `ReviewGroup:` gives you `ReviewGroup:Euro Cleo Cargo Pant`.

Handy because it keeps Mouse's tags easy to spot, filter and clean up.

## JSON metafields

Some Shopify fields want structured data, not plain text. Set the mapping to JSON and Mouse sends it in that shape.

## Built-in mappings

![Built-in mappings](images/mapping-built-in.jpg)

These are wired in and you don't need to set them up:

- **Source data** (identity, fabric, sizing) into `mmm.source_*` metafields
- **Tech pack fields** into `techpack_*` metafields
- **Related product group.** Links every colourway of a style together so the product page can show the swatches. Mouse finds the style's existing group and adds the product to it, or creates a new one. Groups someone built by hand are never changed.

<!-- TODO: this screenshot is from before the group fix went live. Retake after deploy. -->

## Save

Nothing applies until you hit **Save**. After that it's used on every sync, new products and re-syncs.
