// Signing in, creating an account and resetting a password, with Netlify Identity.
// Identity keeps the session and its access token (in the nf_jwt cookie, refreshed in the background);
// /api/session says who that is to Mouse and what they can do. Anyone with an email at one of the allowed
// domains can create an account; Identity emails them a link to confirm the address first.

import * as identity from "./vendor/netlify-identity.js";

const $ = (sel) => document.querySelector(sel);
const TOKEN_IN_HASH = /(?:^|[#&])(confirmation|recovery|invite|email_change)_token=/;

export function createAuth({ onSignedIn, onShow }) {
  let allowedDomains = [];
  let inviteToken = null;

  // ---------- Screens ----------
  function showAuth(name, { error = "", notice = "" } = {}) {
    onShow();
    for (const node of document.querySelectorAll("[data-auth]")) node.hidden = node.dataset.auth !== name;
    $("#auth-intro").hidden = name === "notice";
    const form = document.querySelector(`form[data-auth="${name}"]`);
    if (form) {
      const err = form.querySelector(".form-error");
      err.textContent = error;
      err.hidden = !error;
      form.querySelector("input")?.focus();
    }
    if (name === "notice") $("#auth-notice").textContent = notice;
    if (name === "signup") {
      $("#auth-intro").textContent = `For ${allowedDomains.map((d) => `@${d}`).join(" and ")} email addresses.`;
    } else if (name === "reset") {
      $("#auth-intro").textContent = inviteToken ? "Choose a password for your account." : "Choose a new password.";
    } else {
      $("#auth-intro").textContent = "Product data for the Motto team. Sign in to continue.";
    }
  }

  for (const b of document.querySelectorAll("[data-show]")) {
    b.addEventListener("click", () => {
      // Carry the email across, so it isn't typed twice.
      const email = document.querySelector("form[data-auth]:not([hidden]) input[name=email]")?.value;
      showAuth(b.dataset.show);
      const next = document.querySelector(`form[data-auth="${b.dataset.show}"] input[name=email]`);
      if (next && email && !next.value) next.value = email;
    });
  }

  function formError(form, message) {
    const err = form.querySelector(".form-error");
    err.textContent = message;
    err.hidden = !message;
  }

  // Runs a form's action with its button disabled, showing any error in the form.
  function onSubmit(id, action) {
    $(id).addEventListener("submit", async (e) => {
      e.preventDefault();
      const form = e.currentTarget;
      const button = form.querySelector("button[type=submit]");
      formError(form, "");
      if (!form.checkValidity()) {
        const bad = form.querySelector(":invalid");
        bad?.focus();
        return formError(form, invalidMessage(bad));
      }
      button.disabled = true;
      try {
        await action(Object.fromEntries(new FormData(form)), form);
      } catch (err) {
        formError(form, friendly(err));
      } finally {
        button.disabled = false;
      }
    });
  }

  const allowed = (email) => allowedDomains.includes(String(email).trim().toLowerCase().split("@")[1]);
  const domainsText = () => allowedDomains.map((d) => `@${d}`).join(" or ");

  onSubmit("#login-form", async ({ email, password }, form) => {
    await identity.login(email.trim(), password);
    form.reset();
    await enter();
  });

  onSubmit("#signup-form", async ({ name, email, password }, form) => {
    email = email.trim();
    if (!allowed(email)) throw new Error(`Use your ${domainsText()} email address.`);
    const user = await identity.signup(email, password, { full_name: name.trim() });
    form.reset();
    // With email confirmation on (as it should be), there's no session until the link is opened.
    if (user?.confirmedAt) return enter();
    showAuth("notice", { notice: `Nearly there. Open the link we've sent to ${email} to confirm it's yours, then you're in.` });
  });

  onSubmit("#forgot-form", async ({ email }, form) => {
    email = email.trim();
    await identity.requestPasswordRecovery(email);
    form.reset();
    showAuth("notice", { notice: `If ${email} has a Mouse account, a link to reset its password is on its way.` });
  });

  onSubmit("#reset-form", async ({ password }, form) => {
    if (inviteToken) await identity.acceptInvite(inviteToken, password);
    else await identity.updateUser({ password });
    inviteToken = null;
    form.reset();
    await enter();
  });

  // ---------- Session ----------
  async function fetchSession() {
    const res = await fetch("/api/session", { credentials: "same-origin" });
    const data = await res.json().catch(() => ({}));
    if (res.ok && data.authenticated) return data;
    if (data.allowedDomains) allowedDomains = data.allowedDomains;
    return null;
  }

  async function enter() {
    const session = await fetchSession();
    if (!session) {
      // Signed in to Identity but turned away by Mouse: an email outside the allowed domains.
      await identity.logout().catch(() => {});
      return showAuth("signin", { error: `Mouse is for ${domainsText()} email addresses.` });
    }
    clearTokenFromUrl();
    onSignedIn(session);
  }

  function clearTokenFromUrl() {
    if (TOKEN_IN_HASH.test(location.hash)) history.replaceState(null, "", `${location.pathname}#/lookup`);
  }

  /** On page load: finish a link from an Identity email if there is one, then pick up any session. */
  async function start() {
    if (TOKEN_IN_HASH.test(location.hash)) {
      try {
        const result = await identity.handleAuthCallback();
        if (result?.type === "invite") {
          inviteToken = result.token;
          clearTokenFromUrl();
          return showAuth("reset");
        }
        if (result?.type === "recovery") {
          clearTokenFromUrl();
          return showAuth("reset");
        }
      } catch (err) {
        clearTokenFromUrl();
        await fetchSession();
        return showAuth("signin", { error: `That link didn't work: ${friendly(err)} Links can only be used once.` });
      }
    }
    // Restarts Identity's background token refresh, and renews the token if it ran out while the tab was closed.
    await identity.getUser().catch(() => null);
    await refresh();
    const session = await fetchSession();
    if (session) {
      clearTokenFromUrl();
      return onSignedIn(session);
    }
    showAuth("signin");
  }

  /** Renews the access token if it's close to running out. True if there's a session to carry on with. */
  async function refresh() {
    try {
      return !!(await identity.refreshSession()) || !!(await identity.getUser());
    } catch {
      return false;
    }
  }

  async function signOut() {
    await fetch("/api/logout", { method: "POST", credentials: "same-origin" }).catch(() => {});
    await identity.logout().catch(() => {});
    showAuth("signin");
  }

  return { start, refresh, signOut, showAuth };
}

function invalidMessage(input) {
  if (!input) return "";
  if (input.validity.valueMissing) return `Enter your ${input.closest("label")?.querySelector(".field__label")?.textContent.toLowerCase() ?? "details"}.`;
  if (input.validity.typeMismatch) return "Enter a full email address.";
  if (input.validity.tooShort) return `Use at least ${input.minLength} characters for the password.`;
  return input.validationMessage;
}

// Identity's errors, in Mouse's words.
function friendly(err) {
  const msg = String(err?.message ?? err ?? "");
  const status = err?.status;
  if (err?.name === "MissingIdentityError") return "Sign-in isn't switched on for this site yet.";
  if (status === 429 || /rate limit/i.test(msg)) return "Too many emails to that address. Check your inbox, or try again in 15 minutes.";
  if (/not confirmed/i.test(msg)) return "Confirm your email first: open the link we sent to your inbox.";
  if (/already (been )?registered|already exists/i.test(msg)) return "There's already an account for that email. Sign in, or reset the password.";
  if (/password/i.test(msg) && /(short|length|characters)/i.test(msg)) return "Use a longer password.";
  if (/invalid_grant|invalid.*(password|email)|no user/i.test(msg)) return "That email and password don't match.";
  if (/expired|invalid.*token|not found/i.test(msg)) return "The link has expired or was already used.";
  if (status === 401 || status === 403 || status === 422) return "That email can't be used for Mouse.";
  return msg || "Something went wrong. Try again.";
}
