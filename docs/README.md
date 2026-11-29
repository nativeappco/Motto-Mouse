# Getting started with Mouse

Mouse pulls product data out of Airtable and pushes it into Shopify. That's it. Four pages, four jobs:

| Page | What it does |
| --- | --- |
| [Lookup](lookup.md) | Find any product in Airtable and see if it's in Shopify |
| [Mapping](mapping.md) | Decide which Airtable field lands in which Shopify field |
| [Backfill](backfill.md) | Check Shopify, fix old products in bulk |
| [Settings](settings.md) | Tech pack prompt and which fields Lookup shows |

![Sign in](images/sign-in.jpg)

Sign in with your Mouse login. Everything here is behind it.

## The golden rules

- **Lookup and Audit are read only.** Click away, nothing changes.
- **Re-sync is a dry run until you say otherwise.** Read the report before the real run.
- **Mapping changes hit every sync after you save.** Not just the next one.
- **Hand-made product groups are never touched.** Mouse leaves them alone.
