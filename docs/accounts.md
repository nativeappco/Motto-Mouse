# Accounts and activity

Everyone signs in to Mouse with their own account. Anyone with a **motto.com.au** or **nativeappco.com** email address can create one. Other addresses are turned away.

## Creating an account

1. On the sign-in screen, choose **Create an account**.
2. Enter your name, your work email and a password of at least 8 characters.
3. Open the email from Mouse and click the link. That confirms the address and signs you in.

The link only works once. If it has expired, create the account again or use **Forgot password?**

**Forgot password?** emails a link that opens a form to choose a new password.

## Roles

| Role | Can do |
| --- | --- |
| **Team** | Everything in Mouse except the three things below. Every new account starts here. |
| **Admin** | Also edits the roadmap, and sees the **Users** and **Activity** pages, at the bottom of the **Settings** menu. |

martin@nativeappco.com is always an admin, and can't be changed or removed.

## Users

Admins only. Lists everyone with an account.

- **Role**: pick Team or Admin. It takes effect within a minute.
- **Remove**: deletes the account, after you confirm. They're signed out within a minute. Someone with an allowed address can still create a new account, so removing isn't a permanent block.
- **Email not confirmed**: they created an account but haven't clicked the link yet. They can't sign in until they do.

You can't change your own role or remove yourself.

## Activity

Admins only. A list of who did what, newest first, grouped by day. Filter by person or by area. **Load more** shows older entries.

It records:

- Sign-ups, sign-ins and sign-outs.
- Lookups and stock audits.
- Syncs to Shopify (real runs only, not dry runs), linking and unlinking products, and connecting Shopify.
- Saving mappings and settings.
- Starting, stopping and resuming backfills.
- Every roadmap change: added, edited, moved and deleted, and comments added or deleted.
- Changes on the Users page.

Mouse keeps the activity log for good. Nothing is deleted automatically.

## Setting it up

Accounts use Netlify Identity on the Mouse site. It has its own page in the Netlify dashboard: https://app.netlify.com/projects/motto-mouse/identity

1. **Enable Identity**.
2. **Registration**: set to **Open**. Mouse turns away other domains itself.
3. **Emails → Confirmation**: leave confirmation on, so nobody can use an address they don't own.

The activity log is the `activity_log` table in Netlify Database. Who can sign up, and who is always an admin, are set in `netlify/lib/access.mjs`.
