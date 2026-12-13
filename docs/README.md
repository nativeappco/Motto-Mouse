# Getting started with Mouse

Mouse pulls product data out of Airtable and pushes it into Shopify, and lines Shopify's stock up against Retail Express. Six pages, six jobs:

| Page | What it does |
| --- | --- |
| [Lookup](lookup.md) | Find any product in Airtable and see if it's in Shopify |
| [Stock](stock.md) | Audit one SKU's stock, sales and movements in Rex and Shopify side by side |
| [Roadmap](roadmap.md) | Motto's open work by phase, and a changelog of what's shipped |
| [Mapping](mapping.md) | Decide which Airtable field lands in which Shopify field |
| [Backfill](backfill.md) | Check Shopify, fix old products in bulk |
| [Settings](settings.md) | Tech pack prompt and which fields Lookup shows |

Claude can read the stock data too, through Mouse's MCP server. [Connecting Claude](claude.md) explains how.

![Sign in](images/sign-in.jpg)

Everything here is behind a sign-in. Anyone with a motto.com.au or nativeappco.com email address can create an account: [Accounts and activity](accounts.md) explains how, and what admins can do.

## The golden rules

- **Lookup and Audit are read only.** Click away, nothing changes.
- **Re-sync is a dry run until you say otherwise.** Read the report before the real run.
- **Mapping changes hit every sync after you save.** Not just the next one.
- **Hand-made product groups are never touched.** Mouse leaves them alone.
