// Admin pages: Users (everyone with an account, their role, removing access) and Activity (who did what).
// The server checks the role on every request too; these pages only show for admins.

const $ = (sel) => document.querySelector(sel);
const ROLE_LABELS = { admin: "Admin", team: "Team" };

export function createAdmin({ api, el, me }) {
  // ---------- Users ----------
  let users = [];
  let confirming = null; // id of the user whose Remove is asking to confirm

  function usersStatus(text, isError = false) {
    const s = $("#users-status");
    s.textContent = text;
    s.classList.toggle("status--error", isError);
  }

  async function openUsers() {
    if (!users.length) usersStatus("Loading…");
    try {
      ({ users } = await api("/api/users"));
      usersStatus(`${users.length} ${users.length === 1 ? "person" : "people"}`);
      renderUsers();
    } catch (err) {
      usersStatus(err.message, true);
    }
  }

  function renderUsers() {
    const myEmail = me()?.user.email;
    const rows = users.map((u) => {
      const self = u.email === myEmail;
      const role = el("select", { "aria-label": `Role for ${u.name}`, disabled: u.locked || self }, Object.entries(ROLE_LABELS).map(([v, l]) => el("option", { value: v }, l)));
      role.value = u.role;
      role.addEventListener("change", () => changeRole(u, role));

      let action;
      if (u.locked || self) {
        action = el("span", { class: "muted" }, u.locked ? "Always admin" : "You");
      } else if (confirming === u.id) {
        const yes = el("button", { class: "button button--small users__remove-yes", type: "button" }, "Remove");
        const no = el("button", { class: "button button--ghost button--small", type: "button" }, "Cancel");
        yes.addEventListener("click", () => remove(u, yes, no));
        no.addEventListener("click", () => {
          confirming = null;
          renderUsers();
        });
        action = el("span", { class: "users__confirm" }, [yes, no]);
        queueMicrotask(() => no.focus());
      } else {
        const start = el("button", { class: "link-button users__remove", type: "button" }, "Remove");
        start.addEventListener("click", () => {
          confirming = u.id;
          renderUsers();
        });
        action = start;
      }

      return el("tr", {}, [
        el("td", {}, [el("strong", {}, u.name), el("small", {}, u.email)]),
        el("td", {}, role),
        el("td", {}, u.status === "active" ? "Active" : el("span", { class: "muted" }, "Email not confirmed")),
        el("td", { class: "nowrap" }, u.lastSignInAt ? when(u.lastSignInAt) : el("span", { class: "muted" }, "Never")),
        el("td", { class: "users__action" }, action),
      ]);
    });
    $("#users-list").replaceChildren(
      el("table", { class: "users-table" }, [
        el("thead", {}, el("tr", {}, ["Person", "Role", "Status", "Last signed in", ""].map((h) => el("th", {}, h)))),
        el("tbody", {}, rows),
      ])
    );
  }

  async function changeRole(u, select) {
    const before = u.role;
    select.disabled = true;
    usersStatus(`Saving ${u.name}'s role…`);
    try {
      const { user } = await api(`/api/users/${encodeURIComponent(u.id)}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ role: select.value }),
      });
      Object.assign(u, user);
      usersStatus(`${u.name} is now ${ROLE_LABELS[u.role].toLowerCase()}. It applies within a minute.`);
    } catch (err) {
      u.role = before;
      usersStatus(err.message, true);
    }
    renderUsers();
  }

  async function remove(u, ...buttons) {
    for (const b of buttons) b.disabled = true;
    try {
      await api(`/api/users/${encodeURIComponent(u.id)}`, { method: "DELETE" });
      users = users.filter((x) => x !== u);
      confirming = null;
      usersStatus(`Removed ${u.name}. They're signed out within a minute.`);
    } catch (err) {
      usersStatus(err.message, true);
    }
    renderUsers();
  }

  // ---------- Activity ----------
  const activity = { rows: [], more: false, loading: false, filled: false };

  function activityStatus(text, isError = false) {
    const s = $("#activity-status");
    s.textContent = text;
    s.classList.toggle("status--error", isError);
  }

  for (const id of ["#activity-user", "#activity-area"]) $(id).addEventListener("change", () => loadActivity());
  $("#activity-more").addEventListener("click", () => loadActivity({ more: true }));

  function openActivity() {
    loadActivity();
  }

  async function loadActivity({ more = false } = {}) {
    if (activity.loading) return;
    activity.loading = true;
    const params = new URLSearchParams();
    if ($("#activity-user").value) params.set("user", $("#activity-user").value);
    if ($("#activity-area").value) params.set("area", $("#activity-area").value);
    if (more && activity.rows.length) params.set("before", activity.rows.at(-1).id);
    if (!activity.rows.length) activityStatus("Loading…");
    $("#activity-more").disabled = true;
    try {
      const data = await api(`/api/activity?${params}`);
      if (data.people) fillActivityFilters(data.people, data.areas);
      activity.rows = more ? activity.rows.concat(data.rows) : data.rows;
      activity.more = data.more;
      activityStatus(activity.rows.length ? "" : "Nothing yet");
      renderActivity();
    } catch (err) {
      activityStatus(err.message, true);
    } finally {
      activity.loading = false;
      $("#activity-more").disabled = false;
    }
  }

  function fillActivityFilters(people, areas) {
    const user = $("#activity-user");
    const area = $("#activity-area");
    const keepUser = user.value;
    const keepArea = area.value;
    user.replaceChildren(el("option", { value: "" }, "Everyone"), ...people.map((p) => el("option", { value: p.email }, p.name ? `${p.name} (${p.email})` : p.email)));
    area.replaceChildren(el("option", { value: "" }, "Everything"), ...Object.entries(areas).map(([k, l]) => el("option", { value: k }, l)));
    user.value = keepUser;
    area.value = keepArea;
  }

  // Grouped by day, newest first.
  function renderActivity() {
    const days = new Map();
    for (const r of activity.rows) {
      const day = new Date(r.at).toLocaleDateString("en-AU", { weekday: "long", day: "numeric", month: "long", year: "numeric" });
      if (!days.has(day)) days.set(day, []);
      days.get(day).push(r);
    }
    $("#activity-list").replaceChildren(
      ...[...days].map(([day, rows]) =>
        el("section", { class: "activity-day" }, [
          el("h2", { class: "h5 activity-day__head" }, day),
          el(
            "ol",
            { class: "activity-log" },
            rows.map((r) =>
              el("li", { class: "activity-row" }, [
                el("time", { class: "activity-row__time", datetime: r.at }, new Date(r.at).toLocaleTimeString("en-AU", { hour: "numeric", minute: "2-digit" })),
                el("span", { class: "activity-row__who", title: r.user_email }, r.user_name || r.user_email),
                el("span", { class: "activity-row__what" }, r.summary),
              ])
            )
          ),
        ])
      )
    );
    $("#activity-more").hidden = !activity.more;
  }

  return {
    openUsers,
    openActivity,
    reset() {
      users = [];
      confirming = null;
      activity.rows = [];
      $("#users-list").replaceChildren();
      $("#activity-list").replaceChildren();
      $("#activity-more").hidden = true;
    },
  };
}

function when(iso) {
  const d = new Date(iso);
  return d.toLocaleString("en-AU", { day: "numeric", month: "short", hour: "numeric", minute: "2-digit" });
}
