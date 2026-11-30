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
- Sub-Category is **Blogger** → Product Badges **2 for $230** (`any-2-for-230`)

Add a row per value. Values match whatever their case. Mouse checks each rule when you save: the value has to be one Shopify already knows, like an existing template, badge or subcategory choice.

## Templates

Template rules set the product page template, eg **blogger-shirt** for Blogger products. A rule only changes the default template or one another rule set. A template someone picked by hand, like a pre-order page, is left alone.

## Badges

Badge rules add a badge from the Product Badges list. Badges are only ever added. Mouse never removes one that's already on a product, including sale badges.

## Colour filter

The **COLOURWAY** mapping fills **Colour [filter]**, the field behind the colour filter and its swatches on the site. It uses Shopify's existing Color list (Black, Brown, Gold, Navy, Print, Stripe and so on), so the filter keeps working as it does now.

- Mouse matches the colourway to a colour by name, whatever the case. **GOLD** becomes **Gold**.
- Colours are only added, never removed.
- A colourway that isn't on the list, like **CHOC**, is skipped and the preview says why. To fill those, add a Rules row on COLOURWAY, eg **CHOC** → **brown**.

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
- **Related product group.** Links every colourway of a style so the product page can show its other colours. Mouse finds the group the style's other colourways are in and adds the product to it. Only a style with no group gets a new one. A product that's already in a group is never moved.

The style is the product's Master Product Title, or the box's REX Description if there isn't one.

<!-- TODO: this screenshot is from before the group fix went live. Retake after deploy. -->

## Save

Nothing applies until you hit **Save**. After that it's used on every sync, new products and re-syncs.

## Shopify connection

If Mouse's Shopify connection is missing a permission it needs, a notice at the top of Mapping names it. A store admin clicks **Reconnect Shopify** and approves. Until then, groups, badges and colours can't be written.
