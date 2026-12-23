# Field mapping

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

**Colour [filter]** is the field behind the colour filter on the site. Mouse fills it by itself, from the box's **REX Col Name** (or **COLOURWAY** if that's empty), with Motto's filter colours:

Animal Print, Black, Blue, Brown, Green, Neutral, Orange, Pink, Print, Purple, Red, White, Yellow, Denim, Gold, Silver, Grey, Stripe, Navy.

How a Rex colour name becomes filter colours:

- **On the colour sheet:** the 618 Rex colour names on Motto's "Colour Filters - REX colours applied" sheet get exactly the sheet's colours. **CHOC/PINK** is Brown and Pink. **BLACK ANIMAL** is Black and Animal Print.
- **Not on the sheet:** Mouse reads the name word by word. Every word that names a colour or a pattern counts, and short forms like BLK, BRWN, NVY and WHT are known. **PLUM STRIPE** is Purple and Stripe. **DUSTY ORCHID** is Pink and Purple. Run-together names like **NAVYSPECKLE** are split too.
- **Nothing recognised:** the field is left as it is and the preview says why. Add a Rules row on COLOURWAY that writes the colour to Colour [filter], eg **ZIGGY** → **purple**. Rules add to what the sheet gives; they don't replace it.

Check any name on the **Colour filter** page (**Shopify → Colour filter**): type it into the box and Mouse shows what it gets and where that came from.

Mouse writes the full list each time, so a product's filter colours are always those for its colourway. It only ever writes the colours above. To change what a name on the sheet gets, send an updated sheet and it's loaded into Mouse.

### Keeping Shopify's Color list clean

The filter colours are entries of Shopify's **Color** metaobject, which Colour [filter] picks from. Shopify also adds an entry whenever someone types a new colour into a product's **Category → Color** field, and the Colour [filter] picker lets staff add entries too, so the list can't be locked. What Mouse does instead:

- The Colour filter page lists any entries beyond the filter colours. Right now: Beige, Ivory, Khaki, Metallic, Natural, Pattern and Tan.
- Mouse never writes those, and a re-sync of Colour [filter] in [Bulk jobs](backfill.md) replaces them with the right colours on every product with a box.
- After that, delete them in Shopify (**Content → Metaobjects → Color**) so they can't be picked again, and check the filter in the theme shows the 19 colours.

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
- **Garment measurements** into `mmm.garment_measurements`. The tech pack's spec table as numbers for every size, which the product page's **How it fits** card shows for the size a shopper picks. Mouse keeps the measurements a shopper uses (bust, waist, hip, shoulder, lengths, sleeve, rise, inside leg and so on), gives them plain names (**HPS NECK TO FRONT HEM** is **Front length**) and puts them in the order the card wants for the garment: tops lead with bust, shoulder and length, pants with waist, hip and inside leg. Sizes the sheet leaves blank are filled from its grade column. Lining and left/right measurements are left out. A tech pack whose spec table has fewer than 2 of these measurements writes nothing, and the preview says so.
- **Related product group.** Links every colourway of a style so the product page can show its other colours. Mouse finds the group the style's other colourways are in and adds the product to it. Only a style with no group gets a new one. A product that's already in a group is never moved.

The style is the product's Master Product Title, or the box's REX Description if there isn't one.

<!-- TODO: this screenshot is from before the group fix went live. Retake after deploy. -->

## Save

Nothing applies until you hit **Save**. After that it's used on every sync, new products and re-syncs.

## Shopify connection

If Mouse's Shopify connection is missing a permission it needs, a notice at the top of Mapping names it. A store admin clicks **Reconnect Shopify** and approves. Until then, groups, badges and colours can't be written.
