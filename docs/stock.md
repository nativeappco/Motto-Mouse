# Stock

Shopify says 3, Rex says 1, and nobody knows why. This page is for that.

It reads one SKU in both Retail Express (Rex) and Shopify and lines them up: the stock each system holds right now, every movement that got it there, and the orders behind the sales and returns. Nothing on this page writes to either system.

## How to use it

1. Type a **SKU** (9166_8), a **style code** (9166_) or a **box number** (B6778). Rex also understands its own product ids and barcodes.
2. Hit **Audit**. A style or box shows its sizes as buttons, with Rex's available count on each. Pick a size.
3. Read top to bottom: stock now, Rex movements by outlet, Shopify orders, then the timeline.

## Stock now

One row per Rex outlet that holds any of the SKU, a Rex total, then one row per Shopify location.

- **On hand** is the physical count each system believes. Rex calls it stock on hand.
- **Available** is what can be sold. Rex: on hand minus allocated. Shopify: on hand minus committed.
- **Allocated** (Rex) and **committed** (Shopify) are units on orders that haven't shipped yet.
- **Transit in / out** are units on a transfer between Rex outlets. Shopify's **incoming** sits in the same column.

The line under the table says whether available matches, and by how much it doesn't. Green means both available and on hand agree.

## Rex movements by outlet

Everything Rex has ever logged for the SKU, summed per outlet: received on purchase orders, sold, returned, transferred in and out, and adjusted (stock takes, manual adjustments, anything else that changed the count). **Net** is where Rex's on hand should have ended up. If it doesn't equal the on hand above, something was changed without a movement.

Only the newest 2,000 movements are read. A note says so if there were more.

## Shopify orders

How many orders contain the SKU, how many units were sold, fulfilled and returned to stock, and how many were refunded without a restock or cancelled. Shopify has no movement log to read, so **Shopify inventory history** at the top opens the one in the Shopify admin.

## Timeline

Both systems in one list, newest first.

- **System** says where the event came from. Rex events are movements; Shopify events are an order being placed, fulfilled, refunded or cancelled.
- **Qty** is the change to on hand. Red is down, green is up.
- **Reference** is the Rex invoice, transfer or purchase order number, or the Shopify order (which opens in the admin). A Rex sale that came from Shopify also shows the Shopify order number, so the same sale can be matched up in both columns.
- **Rex allocations** (an order placed or cancelled, no stock change yet) are hidden until you tick the box. They explain why available moved when on hand didn't.

Use the dropdown to see one system at a time.

## Sharing the audit

**Copy report** puts the whole audit on the clipboard as text: stock table, outlet sums, order counts and the timeline. Paste it into Claude and ask it to find where the two systems diverge, or into an email to the warehouse. **Download .md** saves the same thing as a file.

## Rex explorer

Its own page, under **Settings → Rex explorer**. Pick any read-only Rex endpoint, add parameters as the [Rex API docs](https://developer.retailexpress.com.au/retail-express-api) write them, and see the JSON. Handy ones:

| Endpoint | Try | Shows |
| --- | --- | --- |
| `/products` | `plu=B6778` | Every size of a box, with prices and attributes |
| `/inventory` | `sku=9166_8` | Stock per outlet |
| `/inventorymovementlogs` | `plu=9166_8&order_by=created_on desc` | The movement log the audit is built from |
| `/orders` | `filter_by=order_number:eq:26-00122193` | One order's status, channel and Shopify reference |
| `/orderitems` | `order_number=26-00122193` | The lines on an order |
| `/transfers` | `filter_by=id:eq:35556` | A transfer between outlets |

Filters follow Rex's `field:operator:value` form, for example `filter_by=created_on:gte:2026-07-01`. Operators: eq, neq, lt, lte, gt, gte, in, notin, contains, startswith, endswith, isnull, isnotnull.

> Rex allows 300 requests a minute and 100,000 a day across everything that uses the key. The audit uses a handful per SKU.

## What it needs

- A Rex API key in the `REX_API_KEY` (or `REX_API`) setting (Rex: Settings, Integrations, API Management).
- Shopify scopes `read_inventory`, `read_locations`, `read_orders` and `read_all_orders` on the app version in the Dev Dashboard, then **Reconnect Shopify** on [Field mapping](mapping.md). Until then the Rex half works and the page says what's missing on the Shopify half.
- Optional: an `MCP_TOKEN` setting so [Claude](claude.md) can read the same data directly.
