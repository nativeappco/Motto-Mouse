# Claude

Mouse has an MCP server. Connect it to Claude once, and Claude can read the same stock data the [Stock](stock.md) page shows: Rex products, stock per outlet, the movement log, orders, and the full audit of a SKU against Shopify. Ask it questions in plain words and it works out which lookups to make.

It is read only. Nothing Claude does through Mouse can change Rex or Shopify.

## Connect it

You need the Mouse address and the **MCP token**. The token is the `MCP_TOKEN` setting on the site. Treat it like a password: anyone holding it can read everything in Rex.

**Claude on the web or the desktop app**

1. Open **Settings**, then **Connectors**, then **Add custom connector**.
2. Name it `Mouse`. For the URL, paste the Mouse address followed by `/mcp/` and the token, like `https://mouse.example.com/mcp/<token>`.
3. Leave the advanced settings empty and add it.
4. In a chat, open the tools menu (the + or sliders button) and switch Mouse on.

Custom connectors need a Pro, Max, Team or Enterprise plan. Connectors added on the web appear in the desktop app too.

**Claude Code**

```
claude mcp add --transport http mouse https://mouse.example.com/mcp --header "Authorization: Bearer <token>"
```

## What to ask

Claude sees one short line about Motto's SKU naming and outlets, so it understands questions like these straight away:

- "Audit 9166_10. Where do Rex and Shopify disagree, and which movement explains it?"
- "Show me every size of B6778 with stock per store."
- "What happened to 9166_8 at the Online Warehouse in October?"
- "Which of the last 20 sales of 9166_10 came from Shopify, and what were the Shopify order numbers?"
- "List the transfers out of Brighton this month." (Claude will reach for the Rex API directly.)

Ask it to show its working: it can quote the movement, the reference number and the date for every claim.

## The tools

| Tool | What it reads |
| --- | --- |
| `stock_audit` | The whole Stock page for one SKU: stock in both systems, Rex movements by outlet, Shopify orders and the merged timeline. As a report, or as data. |
| `rex_find_products` | Products by SKU, style code, box number, barcode or Rex id, each with stock per outlet |
| `rex_product` | One product by Rex id |
| `rex_stock` | One SKU's stock in every outlet: on hand, available, allocated, in transit, on order, faulty, bin |
| `rex_movements` | The movement log for a SKU, newest first, with the per-outlet sums |
| `rex_orders` | Rex orders by order number: channel, status, Shopify order number. No customer details. |
| `rex_outlets` | The stores and warehouses and their ids |
| `rex_endpoints` | Every read-only Rex endpoint `rex_query` may call |
| `rex_query` | Any read-only Rex endpoint with its own parameters, the same as the explorer at the bottom of the Stock page |

Only GET endpoints are allowed through `rex_query`; the server refuses anything else before it reaches Rex.

## Limits

- The movement log is read in pages of 250, newest first. `rex_movements` reads four pages unless asked for more; the audit reads eight.
- Rex allows 300 requests a minute and 100,000 a day across everything that uses the key. A question to Claude usually costs a few.
- A single tool call has about ten seconds to finish. The audit takes two or three.
- The Shopify half of `stock_audit` needs the scopes listed under [What it needs](stock.md#what-it-needs) on the Stock page. Until then Claude gets the Rex half and a note saying what's missing.

## Turning it off or changing the token

Remove the `MCP_TOKEN` setting from the site and redeploy, and the server answers every call with "off". To change the token, set a new one (`openssl rand -hex 32` makes a good one), redeploy, and update the connector in Claude. The old token stops working at once.
