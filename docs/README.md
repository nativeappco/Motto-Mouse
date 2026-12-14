# Getting started with Mouse

Mouse pulls product data out of Airtable and pushes it into Shopify, and lines Shopify's stock up against Retail Express.

The header has the everyday pages up front. Everything that changes what goes into Shopify sits in the **Shopify** menu, and set-and-forget settings, tools and admin pages sit in the **Settings** menu. Your name on the far right has **Sign out**.

| Where | Page | What it does |
| --- | --- | --- |
| Header | [Lookup](lookup.md) | Find any product in Airtable and see if it's in Shopify |
| Header | [Stock](stock.md) | Audit one SKU's stock, sales and movements in Rex and Shopify side by side |
| Header | [Roadmap](roadmap.md) | Motto's open work by phase, and a changelog of what's shipped |
| Shopify menu | [Field mapping](mapping.md) | Decide which Airtable field lands in which Shopify field |
| Shopify menu | [Colour filter](mapping.md#colour-filter) | See which filter colours a Rex colour name gets |
| Shopify menu | [Bulk jobs](backfill.md) | Check Shopify, fix old products in bulk |
| Settings menu | [Lookup fields](settings.md#lookup-fields) | Which Airtable fields Lookup shows |
| Settings menu | [Tech pack prompt](settings.md#tech-pack-pdf-prompt) | How Mouse reads tech pack PDFs |
| Settings menu | [Rex explorer](stock.md#rex-explorer) | Run any read-only Retail Express request and see the raw answer |
| Settings menu | [Connect Claude](claude.md) | Let Claude read the stock data through Mouse's MCP server |
| Settings menu, admins | [Users and Activity](accounts.md) | Who has an account, and who did what |

![Sign in](images/sign-in.jpg)

Everything here is behind a sign-in. Anyone with a motto.com.au or nativeappco.com email address can create an account: [Accounts and activity](accounts.md) explains how, and what admins can do.

## The golden rules

- **Lookup and Audit are read only.** Click away, nothing changes.
- **Re-sync is a dry run until you say otherwise.** Read the report before the real run.
- **Field mapping changes hit every sync after you save.** Not just the next one.
- **Hand-made product groups are never touched.** Mouse leaves them alone.
