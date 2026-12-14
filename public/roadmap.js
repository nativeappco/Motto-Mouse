// The Roadmap page: a board of Motto's open work by phase, a changelog of what's done, and a panel per item.
// Admins change items in the panel and drag cards; every write goes through /api/roadmap,
// which checks the session again. Changes show straight away and roll back if the server says no.

const FILTERS_KEY = "mouse.roadmap.filters";
const TAB_KEY = "mouse.roadmap.tab";
const $ = (sel) => document.querySelector(sel);

export function createRoadmap({ api, el, me }) {
  const rm = {
    loaded: false,
    canEdit: false,
    areas: [],
    phases: [],
    statuses: [],
    items: [],
    tab: localStorage.getItem(TAB_KEY) === "changelog" ? "changelog" : "board",
    openId: null,
  };
  const filters = { q: "", area: "", owner: "", status: "", ...readJson(FILTERS_KEY) };

  const phaseLabel = (key) => rm.phases.find((p) => p.key === key)?.label ?? key;
  const statusLabel = (key) => rm.statuses.find((s) => s.key === key)?.label ?? key;
  const byId = (id) => rm.items.find((i) => i.id === id);
  const inPhase = (phase) => rm.items.filter((i) => i.phase === phase).sort((a, b) => a.sort - b.sort || a.id.localeCompare(b.id));

  function message(text, isError = false) {
    const m = $("#rm-message");
    m.textContent = text;
    m.classList.toggle("status--error", isError);
  }

  // ---------- Loading ----------
  async function load() {
    if (drag) return;
    if (!rm.loaded) message("Loading…");
    try {
      const data = await api("/api/roadmap");
      Object.assign(rm, { areas: data.areas, phases: data.phases, statuses: data.statuses, items: data.items, canEdit: data.canEdit });
      rm.loaded = true;
      message("");
      fillFilters();
      render();
    } catch (err) {
      message(err.message, true);
    }
  }

  // Pick up other people's changes when coming back to the tab.
  document.addEventListener("visibilitychange", () => {
    if (document.visibilityState === "visible" && !$("#roadmap-view").hidden && !$("#rm-panel").open && !pending) load();
  });

  // ---------- Filters ----------
  function fillFilters() {
    const owners = [...new Set(rm.items.map((i) => i.owner).filter(Boolean).concat(filters.owner || []))].sort();
    const options = (select, all, values) => {
      select.replaceChildren(el("option", { value: "" }, all), ...values.map(([v, label]) => el("option", { value: v }, label)));
    };
    options($("#rm-area"), "All areas", rm.areas.map((a) => [a, a]));
    options($("#rm-owner"), "All owners", owners.map((o) => [o, o]));
    options($("#rm-status"), "All statuses", rm.statuses.map((s) => [s.key, s.label]));
    $("#rm-q").value = filters.q;
    $("#rm-area").value = filters.area;
    $("#rm-owner").value = filters.owner;
    $("#rm-status").value = filters.status;
  }

  for (const [id, key] of [["#rm-q", "q"], ["#rm-area", "area"], ["#rm-owner", "owner"], ["#rm-status", "status"]]) {
    $(id).addEventListener("input", (e) => {
      filters[key] = e.target.value;
      try {
        localStorage.setItem(FILTERS_KEY, JSON.stringify(filters));
      } catch {}
      render();
    });
  }

  function matches(item) {
    if (filters.area && item.area !== filters.area) return false;
    if (filters.owner && item.owner !== filters.owner) return false;
    if (filters.status && item.status !== filters.status) return false;
    const q = filters.q.trim().toLowerCase();
    if (q && !`${item.title} ${item.notes}`.toLowerCase().includes(q)) return false;
    return true;
  }

  // ---------- Tabs ----------
  for (const tab of document.querySelectorAll(".rm-tab")) {
    tab.addEventListener("click", () => {
      rm.tab = tab.dataset.tab;
      try {
        localStorage.setItem(TAB_KEY, rm.tab);
      } catch {}
      render();
    });
  }

  // ---------- Rendering ----------
  function render() {
    if (!rm.loaded) return;
    for (const tab of document.querySelectorAll(".rm-tab")) tab.setAttribute("aria-selected", String(tab.dataset.tab === rm.tab));
    $("#rm-board").hidden = rm.tab !== "board";
    $("#rm-changelog").hidden = rm.tab !== "changelog";
    renderStats();
    if (rm.tab === "board") renderBoard();
    else renderChangelog();
  }

  function renderStats() {
    const open = rm.items.filter((i) => i.status !== "done");
    const stats = [
      ["Open", open.filter((i) => i.phase !== "parked").length],
      ["Triage", open.filter((i) => i.phase === "triage").length],
      ["This Month", open.filter((i) => i.phase === "this_month").length],
      ["Waiting on Motto", open.filter((i) => i.status === "waiting").length],
    ];
    $("#rm-stats").replaceChildren(...stats.map(([label, n]) => el("div", { class: "rm-stat" }, [el("b", {}, String(n)), el("span", {}, label)])));
  }

  function pills(item, { phase = false } = {}) {
    return [
      item.urgent ? el("span", { class: "rm-pill rm-pill--urgent" }, "Urgent") : null,
      el("span", { class: `rm-pill rm-pill--${item.status}` }, statusLabel(item.status)),
      phase ? el("span", {}, phaseLabel(item.phase)) : null,
      item.area ? el("span", {}, item.area) : null,
      item.owner ? el("span", {}, item.owner) : null,
    ];
  }

  const count = (n, word) => (n ? el("span", {}, `${n} ${word}${n === 1 ? "" : "s"}`) : null);

  function card(item) {
    return el("button", { class: "rm-card", type: "button", "data-id": item.id }, [
      el("span", { class: "rm-card__title" }, item.title),
      el("span", { class: "rm-meta" }, [...pills(item), count(item.links.length, "link"), count(item.comments ?? 0, "comment")]),
    ]);
  }

  function renderBoard() {
    const columns = rm.phases.map((phase) => {
      const items = inPhase(phase.key).filter((i) => i.status !== "done" && matches(i));
      return el("section", { class: `rm-col rm-col--${phase.key}`, "data-phase": phase.key }, [
        el("h2", { class: "rm-col__head" }, [el("span", { class: "h5" }, phase.label), el("span", { class: "rm-col__count" }, String(items.length))]),
        el("div", { class: "rm-col__cards" }, items.length ? items.map(card) : el("p", { class: "rm-empty" }, "Nothing here")),
        rm.canEdit ? el("button", { class: "link-button rm-add", type: "button", "data-add": phase.key }, "Add item") : null,
      ]);
    });
    $("#rm-board").replaceChildren(...columns);
  }

  function renderChangelog() {
    const done = rm.items
      .filter((i) => i.status === "done" && matches(i))
      .sort((a, b) => (b.shipped_at ?? "").localeCompare(a.shipped_at ?? "") || a.title.localeCompare(b.title));
    if (!done.length) {
      $("#rm-changelog").replaceChildren(el("p", { class: "rm-empty" }, "Nothing shipped yet"));
      return;
    }
    const months = new Map();
    for (const item of done) {
      const key = item.shipped_at ? item.shipped_at.slice(0, 7) : "";
      if (!months.has(key)) months.set(key, []);
      months.get(key).push(item);
    }
    $("#rm-changelog").replaceChildren(
      ...[...months].map(([key, items]) =>
        el("section", { class: "rm-month" }, [
          el("h2", { class: "h5 rm-month__head" }, key ? monthLabel(key) : "No date"),
          el(
            "ul",
            { class: "rm-log" },
            items.map((item) =>
              el("li", {}, [
                el("button", { class: "rm-log__item", type: "button", "data-id": item.id }, [
                  el("span", { class: "rm-log__title" }, item.title),
                  el("span", { class: "rm-meta" }, [item.area ? el("span", {}, item.area) : null, item.owner ? el("span", {}, item.owner) : null, item.shipped_at ? el("span", {}, dayLabel(item.shipped_at)) : null]),
                ]),
              ])
            )
          ),
        ])
      )
    );
  }

  // ---------- Opening items ----------
  $("#rm-board").addEventListener("click", (e) => {
    if (suppressClick) return;
    const add = e.target.closest("[data-add]");
    if (add) return addItem(add.dataset.add);
    const c = e.target.closest(".rm-card");
    if (c) openPanel(c.dataset.id);
  });
  $("#rm-changelog").addEventListener("click", (e) => {
    const b = e.target.closest("[data-id]");
    if (b) openPanel(b.dataset.id);
  });

  async function addItem(phase) {
    const body = {
      title: "New item",
      phase,
      area: filters.area || null,
      owner: filters.owner || "",
      ...(filters.status && filters.status !== "done" ? { status: filters.status } : {}),
    };
    message("Adding…");
    try {
      const { item } = await api("/api/roadmap", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
      rm.items.push(item);
      message("");
      fillFilters();
      render();
      openPanel(item.id, { focusTitle: true });
    } catch (err) {
      message(err.message, true);
    }
  }

  // ---------- Panel ----------
  const panel = $("#rm-panel");
  let saveState = null; // the panel's "Saving… / Saved / error" line

  panel.addEventListener("click", (e) => {
    if (e.target === panel) closePanel(); // the backdrop
  });
  panel.addEventListener("cancel", (e) => {
    e.preventDefault();
    closePanel();
  });

  function closePanel() {
    // Blur first so a field being typed in fires its change and saves.
    if (panel.contains(document.activeElement)) document.activeElement.blur();
    panel.close();
    rm.openId = null;
  }

  function openPanel(id, { focusTitle = false } = {}) {
    const item = byId(id);
    if (!item) return;
    rm.openId = id;
    panel.replaceChildren(...(rm.canEdit ? editorPanel(item) : readerPanel(item)));
    if (!panel.open) panel.showModal();
    if (focusTitle) {
      const t = panel.querySelector("#rm-panel-title");
      t.focus();
      t.select();
    } else {
      panel.querySelector(".rm-panel__close").focus();
    }
  }

  function panelHead(title, extra = null) {
    return el("div", { class: "rm-panel__head" }, [
      title,
      extra,
      el("button", { class: "rm-panel__close", type: "button", "aria-label": "Close" }, "×"),
    ]);
  }
  panel.addEventListener("click", (e) => {
    if (e.target.closest(".rm-panel__close")) closePanel();
  });

  function readerPanel(item) {
    return [
      panelHead(el("h2", { class: "rm-panel__title", id: "rm-panel-title" }, item.title)),
      el("div", { class: "rm-panel__body" }, [
        el("div", { class: "rm-panel__tools" }, [el("div", { class: "rm-meta" }, pills(item, { phase: true })), copyButton(item)]),
        item.notes ? el("h3", { class: "h5 rm-panel__label" }, "Notes") : null,
        item.notes ? el("div", { class: "rm-notes-text" }, item.notes) : null,
        item.links.length ? el("h3", { class: "h5 rm-panel__label" }, "Links") : null,
        item.links.length ? el("ul", { class: "rm-links" }, item.links.map(linkItem)) : null,
        item.source ? el("h3", { class: "h5 rm-panel__label" }, "Source") : null,
        item.source ? el("p", { class: "rm-source" }, item.source) : null,
        discussion(item),
      ]),
    ];
  }

  function linkItem(l) {
    return el("li", {}, el("a", { href: l.url, target: "_blank", rel: "noopener noreferrer" }, l.label || l.url));
  }

  function editorPanel(item) {
    saveState = el("span", { class: "rm-save", role: "status", "aria-live": "polite" });
    const field = (label, control) => el("label", { class: "field" }, [el("span", { class: "field__label" }, label), control]);
    const select = (value, options) => {
      const s = el("select", {}, options.map(([v, l]) => el("option", { value: v }, l)));
      s.value = value ?? "";
      return s;
    };

    // Title: Enter saves instead of adding a line.
    const title = el("textarea", { class: "rm-panel__title rm-panel__title--edit", id: "rm-panel-title", rows: "1", "aria-label": "Title", maxlength: "300" });
    title.value = item.title;
    autoGrow(title);
    title.addEventListener("keydown", (e) => {
      if (e.key === "Enter") {
        e.preventDefault();
        title.blur();
      }
    });
    title.addEventListener("change", () => {
      const v = title.value.trim();
      if (!v) {
        title.value = item.title;
        return showSave("error", "Title can't be empty");
      }
      if (v !== item.title) save(item, { title: v });
    });

    const status = select(item.status, rm.statuses.map((s) => [s.key, s.label]));
    status.addEventListener("change", () => save(item, { status: status.value }));
    const phase = select(item.phase, rm.phases.map((p) => [p.key, p.label]));
    phase.addEventListener("change", () => {
      const sort = Math.max(0, ...inPhase(phase.value).map((i) => i.sort)) + 1;
      save(item, { phase: phase.value }, { sort });
    });
    const area = select(item.area, [["", "None"], ...rm.areas.map((a) => [a, a])]);
    area.addEventListener("change", () => save(item, { area: area.value || null }));

    const owners = [...new Set(rm.items.map((i) => i.owner).filter(Boolean))].sort();
    const owner = el("input", { list: "rm-owners", autocomplete: "off", maxlength: "80", value: item.owner });
    owner.addEventListener("change", () => {
      const v = owner.value.trim();
      if (v !== item.owner) save(item, { owner: v });
    });

    const urgent = el("input", { type: "checkbox" });
    urgent.checked = item.urgent;
    urgent.addEventListener("change", () => save(item, { urgent: urgent.checked }));

    // Notes: one free-text box, saved when you leave it.
    const notes = el("textarea", { class: "rm-notes-box", rows: "4", "aria-label": "Notes", maxlength: "20000" });
    notes.value = item.notes;
    autoGrow(notes);
    notes.addEventListener("change", () => {
      const v = notes.value.trim();
      if (v !== item.notes) save(item, { notes: v });
    });

    const source = el("input", { autocomplete: "off", maxlength: "200", value: item.source });
    source.addEventListener("change", () => {
      const v = source.value.trim();
      if (v !== item.source) save(item, { source: v });
    });

    return [
      panelHead(title, saveState),
      el("div", { class: "rm-panel__body" }, [
        el("div", { class: "rm-panel__tools" }, [copyButton(item)]),
        el("div", { class: "rm-grid" }, [
          field("Status", status),
          field("Phase", phase),
          field("Area", area),
          field("Owner", owner),
          el("datalist", { id: "rm-owners" }, owners.map((o) => el("option", { value: o }))),
        ]),
        el("label", { class: "check rm-urgent" }, [urgent, "Urgent"]),
        field("Notes", notes),
        el("h3", { class: "h5 rm-panel__label" }, "Links"),
        linksEditor(item),
        field("Source", source),
        discussion(item),
        deleteControl(item),
      ]),
    ];
  }

  // ---------- Discussion ----------
  // Comments load when an item opens. Anyone signed in can comment; the author or an admin can delete one.
  const commentsFor = new Map(); // item id -> Promise of its comments
  const loadComments = (id, fresh = false) => {
    if (fresh || !commentsFor.has(id)) {
      const p = api(`/api/roadmap/${encodeURIComponent(id)}/comments`).then((d) => d.comments);
      p.catch(() => commentsFor.delete(id));
      commentsFor.set(id, p);
    }
    return commentsFor.get(id);
  };
  const myEmail = () => me?.()?.user?.email ?? "";

  function discussion(item) {
    const list = el("ol", { class: "rm-comments" });
    const status = el("p", { class: "rm-comments__status", role: "status", "aria-live": "polite" });
    const box = el("textarea", { class: "rm-comment-box", rows: "2", "aria-label": "Add a comment", maxlength: "10000" });
    const post = el("button", { class: "button button--small", type: "button" }, "Comment");
    autoGrow(box);
    let comments = [];

    const say = (text, isError = false) => {
      status.textContent = text;
      status.classList.toggle("status--error", isError);
    };
    const draw = () => {
      list.replaceChildren(...comments.map(commentRow));
      list.hidden = !comments.length;
    };
    const setCount = () => {
      item.comments = comments.length;
      render();
    };

    function commentRow(c) {
      const canDelete = rm.canEdit || c.user_email === myEmail();
      const actions = el("span", { class: "rm-comment__actions" });
      const ask = () => {
        if (!canDelete) return actions.replaceChildren();
        const del = el("button", { class: "link-button", type: "button" }, "Delete");
        del.addEventListener("click", confirm);
        actions.replaceChildren(del);
      };
      const confirm = () => {
        const yes = el("button", { class: "link-button rm-comment__yes", type: "button" }, "Delete");
        const no = el("button", { class: "link-button", type: "button" }, "Cancel");
        no.addEventListener("click", ask);
        yes.addEventListener("click", async () => {
          yes.disabled = no.disabled = true;
          try {
            await api(`/api/roadmap/${encodeURIComponent(item.id)}/comments/${c.id}`, { method: "DELETE" });
            comments = comments.filter((x) => x !== c);
            commentsFor.set(item.id, Promise.resolve(comments));
            draw();
            setCount();
          } catch (err) {
            yes.disabled = no.disabled = false;
            say(err.message, true);
          }
        });
        actions.replaceChildren(el("span", {}, "Delete this comment?"), yes, no);
        no.focus();
      };
      ask();
      return el("li", { class: "rm-comment" }, [
        el("div", { class: "rm-comment__head" }, [
          el("b", {}, c.user_name),
          el("time", { datetime: c.at }, whenLabel(c.at)),
          actions,
        ]),
        el("div", { class: "rm-comment__body" }, c.body),
      ]);
    }

    async function send() {
      const body = box.value.trim();
      if (!body) return box.focus();
      post.disabled = box.disabled = true;
      say("Posting…");
      try {
        const { comment } = await api(`/api/roadmap/${encodeURIComponent(item.id)}/comments`, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ body }),
        });
        comments = [...comments, comment];
        commentsFor.set(item.id, Promise.resolve(comments));
        box.value = "";
        box.dispatchEvent(new Event("input"));
        say("");
        draw();
        setCount();
      } catch (err) {
        say(`Not posted: ${err.message}`, true);
      } finally {
        post.disabled = box.disabled = false;
        box.focus();
      }
    }
    post.addEventListener("click", send);
    // Cmd/Ctrl+Enter posts; Enter on its own starts a new line.
    box.addEventListener("keydown", (e) => {
      if (e.key === "Enter" && (e.metaKey || e.ctrlKey)) {
        e.preventDefault();
        send();
      }
    });

    list.hidden = true;
    say("Loading comments…");
    loadComments(item.id, true).then(
      (loaded) => {
        comments = loaded;
        say("");
        draw();
        if ((item.comments ?? 0) !== comments.length) setCount();
      },
      (err) => say(err.message, true)
    );

    return el("section", { class: "rm-discussion" }, [
      el("h3", { class: "h5 rm-panel__label" }, "Discussion"),
      list,
      status,
      el("div", { class: "rm-comment-form" }, [box, post]),
    ]);
  }

  // ---------- Copy as Markdown ----------
  // The whole item, ready to paste into Claude Code or anywhere else that reads Markdown.
  function copyButton(item) {
    const b = el("button", { class: "link-button rm-copy", type: "button" }, "Copy as Markdown");
    let timer;
    b.addEventListener("click", async () => {
      clearTimeout(timer);
      try {
        const comments = await loadComments(item.id).catch(() => []);
        await navigator.clipboard.writeText(toMarkdown(item, comments));
        b.textContent = "Copied";
      } catch {
        b.textContent = "Couldn't copy";
      }
      timer = setTimeout(() => (b.textContent = "Copy as Markdown"), 2000);
    });
    return b;
  }

  function toMarkdown(item, comments) {
    const lines = [`# ${item.title}`, ""];
    const facts = [
      ["Roadmap item", item.id],
      ["Status", statusLabel(item.status)],
      ["Phase", phaseLabel(item.phase)],
      ["Area", item.area],
      ["Owner", item.owner],
      ["Urgent", item.urgent ? "Yes" : null],
      ["Shipped", item.shipped_at ? dayLabel(item.shipped_at) : null],
      ["Source", item.source],
    ];
    for (const [k, v] of facts) if (v) lines.push(`- **${k}:** ${v}`);
    if (item.notes) lines.push("", "## Notes", "", item.notes);
    if (item.links.length) {
      lines.push("", "## Links", "", ...item.links.map((l) => `- [${(l.label || l.url).replace(/[[\]]/g, "\\$&")}](${l.url})`));
    }
    if (comments.length) {
      lines.push("", "## Discussion");
      for (const c of comments) {
        lines.push("", `**${c.user_name}**, ${whenLabel(c.at)}:`, "", ...c.body.split("\n").map((l) => `> ${l}`.trimEnd()));
      }
    }
    return `${lines.join("\n")}\n`;
  }

  // Links: label and URL per row. A row saves once it has a valid URL.
  function linksEditor(item) {
    const draft = item.links.map((l) => ({ ...l }));
    const wrap = el("div", { class: "rm-links-edit" });
    const commit = () => {
      for (const input of wrap.querySelectorAll("input[data-url]")) input.removeAttribute("aria-invalid");
      const bad = draft.findIndex((l) => l.url.trim() && !validUrl(l.url.trim()));
      if (bad >= 0) {
        wrap.querySelectorAll("input[data-url]")[bad]?.setAttribute("aria-invalid", "true");
        return showSave("error", "Links need a full URL starting with https://");
      }
      const links = draft.filter((l) => l.url.trim()).map((l) => ({ label: l.label.trim(), url: l.url.trim() }));
      if (JSON.stringify(links) !== JSON.stringify(item.links.map(({ label, url }) => ({ label, url })))) save(item, { links }, {}, () => wrap.reset());
    };
    const draw = (focus = -1) => {
      wrap.replaceChildren(
        el("div", { class: "rm-edit-list" }, draft.map((l, i) => {
          const label = el("input", { placeholder: "Label", "aria-label": `Link ${i + 1} label`, maxlength: "200", autocomplete: "off", value: l.label });
          const url = el("input", { type: "url", placeholder: "https://", "aria-label": `Link ${i + 1} URL`, maxlength: "2000", autocomplete: "off", "data-url": "", value: l.url });
          label.addEventListener("input", () => (l.label = label.value));
          url.addEventListener("input", () => (l.url = url.value));
          label.addEventListener("change", commit);
          url.addEventListener("change", commit);
          const remove = el("button", { class: "rm-icon", type: "button", "aria-label": `Remove link ${i + 1}` }, "×");
          remove.addEventListener("click", () => {
            draft.splice(i, 1);
            draw();
            commit();
          });
          const open = validUrl(l.url) ? el("a", { class: "rm-icon", href: l.url, target: "_blank", rel: "noopener noreferrer", "aria-label": `Open link ${i + 1}` }, "↗") : el("span", { class: "rm-icon" });
          return el("div", { class: "rm-link-row" }, [label, url, open, remove]);
        })),
        el("button", { class: "link-button", type: "button" }, "Add link")
      );
      wrap.lastChild.addEventListener("click", () => {
        draft.push({ label: "", url: "" });
        draw(draft.length - 1);
      });
      if (focus >= 0) wrap.querySelectorAll(".rm-link-row")[focus]?.querySelector("input").focus();
    };
    wrap.reset = () => {
      draft.splice(0, draft.length, ...item.links.map((l) => ({ ...l })));
      draw();
    };
    draw();
    return wrap;
  }

  function deleteControl(item) {
    const wrap = el("div", { class: "rm-delete" });
    const ask = () => {
      const start = el("button", { class: "link-button rm-delete__start", type: "button" }, "Delete item");
      start.addEventListener("click", confirm);
      wrap.replaceChildren(start);
    };
    const confirm = () => {
      const yes = el("button", { class: "button button--small rm-delete__yes", type: "button" }, "Delete");
      const no = el("button", { class: "button button--ghost button--small", type: "button" }, "Cancel");
      yes.addEventListener("click", async () => {
        yes.disabled = no.disabled = true;
        try {
          await api(`/api/roadmap/${encodeURIComponent(item.id)}`, { method: "DELETE" });
          rm.items = rm.items.filter((i) => i !== item);
          closePanel();
          fillFilters();
          render();
        } catch (err) {
          yes.disabled = no.disabled = false;
          showSave("error", err.message);
        }
      });
      no.addEventListener("click", ask);
      wrap.replaceChildren(el("span", {}, "Delete this item?"), yes, no);
      no.focus();
    };
    ask();
    return wrap;
  }

  function showSave(kind, text = "") {
    if (!saveState) return;
    saveState.className = `rm-save rm-save--${kind}`;
    saveState.textContent = kind === "saving" ? "Saving…" : kind === "saved" ? "Saved" : text;
  }

  // Saves one change: shows it at once, queues it behind earlier saves of the same item,
  // and puts the old values back if the server refuses. `local` holds fields only the server
  // sets (sort) that the board needs straight away; `onFail` redraws an editor after a rollback.
  const queues = new Map();
  let pending = 0;
  function save(item, patch, local = {}, onFail = null) {
    const before = Object.fromEntries(Object.keys({ ...patch, ...local }).map((k) => [k, item[k]]));
    Object.assign(item, patch, local);
    render();
    pending++;
    showSave("saving");
    const run = async () => {
      try {
        const { item: fresh } = await api(`/api/roadmap/${encodeURIComponent(item.id)}`, {
          method: "PATCH",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify(patch),
        });
        for (const k of [...Object.keys(patch), "sort", "phase", "shipped_at", "updated_at"]) item[k] = fresh[k];
        if (--pending === 0) showSave("saved");
        if ("owner" in patch) fillFilters();
        if (!drag) render();
      } catch (err) {
        pending--;
        for (const [k, v] of Object.entries(before)) if (JSON.stringify(item[k]) === JSON.stringify({ ...patch, ...local }[k])) item[k] = v;
        showSave("error", `Not saved: ${err.message}`);
        if (onFail) onFail();
        else if (rm.openId === item.id) syncPanelControls(item);
        render();
      }
    };
    const q = (queues.get(item.id) ?? Promise.resolve()).then(run);
    queues.set(item.id, q);
    return q;
  }

  // After a rollback, put the panel's single-value fields back to the item's values.
  function syncPanelControls(item) {
    const [status, phase, area] = panel.querySelectorAll(".rm-grid select");
    if (!status) return;
    status.value = item.status;
    phase.value = item.phase;
    area.value = item.area ?? "";
    panel.querySelector('input[list="rm-owners"]').value = item.owner;
    panel.querySelector(".rm-urgent input").checked = item.urgent;
    const notes = panel.querySelector(".rm-notes-box");
    notes.value = item.notes;
    autoGrow(notes);
    const title = panel.querySelector("#rm-panel-title");
    title.value = item.title;
    autoGrow(title);
  }

  // ---------- Drag and drop ----------
  // Pointer events, so it works with a mouse and on touch screens. A mouse drags once it moves a few pixels;
  // a finger has to press and hold first, so a swipe still scrolls the board.
  let drag = null;
  let press = null;
  let suppressClick = false;
  const board = $("#rm-board");

  board.addEventListener("pointerdown", (e) => {
    if (!rm.canEdit || drag || (e.pointerType === "mouse" && e.button !== 0)) return;
    const c = e.target.closest(".rm-card");
    if (!c) return;
    press = { card: c, x: e.clientX, y: e.clientY, id: e.pointerId, touch: e.pointerType !== "mouse", timer: null };
    if (press.touch) {
      press.timer = setTimeout(() => {
        if (press) startDrag(press.x, press.y);
      }, 350);
    }
  });

  window.addEventListener("pointermove", (e) => {
    if (drag) {
      if (e.pointerId !== drag.pointerId) return;
      drag.x = e.clientX;
      drag.y = e.clientY;
      if (Math.hypot(drag.x - drag.x0, drag.y - drag.y0) > 24) drag.moved = true;
      moveGhost();
      placeHolder();
      return;
    }
    if (!press || e.pointerId !== press.id) return;
    const dist = Math.hypot(e.clientX - press.x, e.clientY - press.y);
    if (press.touch) {
      if (dist > 8) cancelPress(); // a scroll, not a hold
      else Object.assign(press, { x: e.clientX, y: e.clientY });
    } else if (dist > 5) {
      startDrag(e.clientX, e.clientY);
    }
  });

  window.addEventListener("pointerup", (e) => {
    if (drag && e.pointerId === drag.pointerId) return endDrag(true);
    cancelPress();
  });
  window.addEventListener("pointercancel", () => {
    if (drag) endDrag(false);
    cancelPress();
  });
  window.addEventListener("keydown", (e) => {
    if (drag && e.key === "Escape") endDrag(false);
  });
  // While dragging on a touch screen, stop the page scrolling under the finger.
  document.addEventListener("touchmove", (e) => {
    if (drag) e.preventDefault();
  }, { passive: false });
  board.addEventListener("contextmenu", (e) => {
    if (press?.touch || drag) e.preventDefault();
  });

  function cancelPress() {
    if (press?.timer) clearTimeout(press.timer);
    press = null;
  }

  function startDrag(x, y) {
    const c = press.card;
    const rect = c.getBoundingClientRect();
    const item = byId(c.dataset.id);
    const ghost = c.cloneNode(true);
    ghost.classList.add("rm-card--ghost");
    ghost.style.width = `${rect.width}px`;
    document.body.append(ghost);
    const placeholder = el("div", { class: "rm-placeholder" });
    placeholder.style.height = `${rect.height}px`;
    c.after(placeholder);
    c.hidden = true;
    drag = {
      item, card: c, ghost, placeholder, pointerId: press.id,
      dx: x - rect.left, dy: y - rect.top, x, y, x0: x, y0: y, moved: false,
      from: { phase: item.phase, before: nextCardId(placeholder) },
      raf: requestAnimationFrame(autoScroll),
    };
    cancelPress();
    document.body.classList.add("rm-dragging");
    navigator.vibrate?.(10);
    moveGhost();
  }

  function moveGhost() {
    drag.ghost.style.transform = `translate(${drag.x - drag.dx}px, ${drag.y - drag.dy}px) rotate(1.5deg)`;
  }

  // Puts the placeholder where the card would land: in the column under the pointer, before the first card
  // whose middle is below it.
  function placeHolder() {
    const col = columnAt(drag.x);
    if (!col) return;
    const list = col.querySelector(".rm-col__cards");
    const cards = [...list.querySelectorAll(".rm-card:not([hidden])")];
    const before = cards.find((c) => {
      const r = c.getBoundingClientRect();
      return drag.y < r.top + r.height / 2;
    });
    list.querySelector(".rm-empty")?.remove();
    if (before) {
      if (drag.placeholder.nextElementSibling !== before) list.insertBefore(drag.placeholder, before);
    } else if (list.lastElementChild !== drag.placeholder) {
      list.append(drag.placeholder);
    }
  }

  function columnAt(x) {
    return [...board.querySelectorAll(".rm-col")].find((c) => {
      const r = c.getBoundingClientRect();
      return x >= r.left && x <= r.right;
    });
  }

  function nextCardId(node) {
    let n = node.nextElementSibling;
    while (n && (!n.classList.contains("rm-card") || n.hidden)) n = n.nextElementSibling;
    return n?.dataset.id ?? null;
  }

  // Near the board's sides, scroll it sideways; near the window's top or bottom, scroll the page.
  // Only once the card has moved, so picking one up near the edge doesn't scroll.
  function autoScroll() {
    if (!drag) return;
    if (!drag.moved) {
      drag.raf = requestAnimationFrame(autoScroll);
      return;
    }
    const r = board.getBoundingClientRect();
    const edge = Math.min(48, r.width * 0.08);
    if (drag.x < r.left + edge) board.scrollLeft -= 12;
    else if (drag.x > r.right - edge) board.scrollLeft += 12;
    if (drag.y < edge) window.scrollBy(0, -12);
    else if (drag.y > window.innerHeight - edge) window.scrollBy(0, 12);
    placeHolder();
    drag.raf = requestAnimationFrame(autoScroll);
  }

  async function endDrag(drop) {
    const d = drag;
    drag = null;
    cancelAnimationFrame(d.raf);
    document.body.classList.remove("rm-dragging");
    d.ghost.remove();
    // The click that follows a drag shouldn't open the panel.
    suppressClick = true;
    setTimeout(() => (suppressClick = false), 0);

    const col = d.placeholder.closest(".rm-col");
    const to = { phase: col?.dataset.phase, before: nextCardId(d.placeholder) };
    d.placeholder.remove();
    d.card.hidden = false;
    if (!drop || !to.phase || (to.phase === d.from.phase && to.before === d.from.before)) return render();

    // Show the new order straight away, the same way the server will work it out.
    const snapshot = rm.items.map((i) => ({ id: i.id, phase: i.phase, sort: i.sort }));
    const ids = inPhase(to.phase).filter((i) => i !== d.item).map((i) => i.id);
    const at = to.before ? ids.indexOf(to.before) : -1;
    ids.splice(at === -1 ? ids.length : at, 0, d.item.id);
    d.item.phase = to.phase;
    ids.forEach((id, i) => (byId(id).sort = i + 1));
    render();

    try {
      const { column } = await api(`/api/roadmap/${encodeURIComponent(d.item.id)}/move`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(to),
      });
      for (const r of column) Object.assign(byId(r.id) ?? {}, { phase: r.phase, sort: r.sort });
      message("");
    } catch (err) {
      for (const s of snapshot) Object.assign(byId(s.id) ?? {}, { phase: s.phase, sort: s.sort });
      message(`Not moved: ${err.message}`, true);
    }
    if (!drag) render();
  }

  return {
    open() {
      load();
    },
    reset() {
      Object.assign(rm, { loaded: false, items: [], canEdit: false, openId: null });
      if (panel.open) panel.close();
      $("#rm-board").replaceChildren();
      $("#rm-changelog").replaceChildren();
      $("#rm-stats").replaceChildren();
    },
  };
}

// ---------- Helpers ----------
function readJson(key) {
  try {
    return JSON.parse(localStorage.getItem(key) || "{}") ?? {};
  } catch {
    return {};
  }
}

function validUrl(s) {
  try {
    const u = new URL(s);
    return u.protocol === "https:" || u.protocol === "http:";
  } catch {
    return false;
  }
}

function autoGrow(box) {
  const fit = () => {
    box.style.height = "auto";
    box.style.height = `${box.scrollHeight + 2}px`;
  };
  box.addEventListener("input", fit);
  requestAnimationFrame(fit);
}

const monthLabel = (ym) => new Date(`${ym}-01T00:00:00`).toLocaleDateString("en-AU", { month: "long", year: "numeric" });
const dayLabel = (ymd) => new Date(`${ymd}T00:00:00`).toLocaleDateString("en-AU", { day: "numeric", month: "short" });
// "14 Dec, 10:02 am", with the year when it isn't this year.
function whenLabel(iso) {
  const d = new Date(iso);
  const opts = { day: "numeric", month: "short", hour: "numeric", minute: "2-digit" };
  if (d.getFullYear() !== new Date().getFullYear()) opts.year = "numeric";
  return d.toLocaleString("en-AU", opts);
}
