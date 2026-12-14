// Netlify Identity events. Only @motto.com.au and @nativeappco.com addresses can sign up or sign in: the sign-up
// form checks too, but Identity's own endpoint is public, so this is the check that counts. Registration is Open
// and email confirmation stays on, so an account proves its owner reads that inbox.

import { displayName, isAllowedEmail, roleFor } from "../lib/access.mjs";
import { logActivity } from "../lib/activity.mjs";

const who = (user) => ({ id: user.id, email: user.email, name: displayName(user.email, user.userMetadata) });

export default {
  userValidate(event) {
    if (!isAllowedEmail(event.user.email)) return event.deny();
  },

  // After the email is confirmed. Everyone starts as team, apart from the always-admin addresses.
  // A role reaches the user's token at their next sign-in or token refresh; Mouse itself reads it fresh within a minute.
  async userSignup(event) {
    if (!isAllowedEmail(event.user.email)) return event.deny();
    const role = roleFor(event.user.email ?? "", event.user.appMetadata?.roles);
    await logActivity(who(event.user), { area: "account", action: "sign-up", summary: "Created an account" });
    return { user: { ...event.user, appMetadata: { ...event.user.appMetadata, roles: [role] } } };
  },

  async userLogin(event) {
    if (!isAllowedEmail(event.user.email)) return event.deny();
    await logActivity(who(event.user), { area: "account", action: "sign-in", summary: "Signed in" });
  },
};
