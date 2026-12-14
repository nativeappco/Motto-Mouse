// Builds the help center at public/help/ from the Markdown in docs/.
// Run `npm run build:help` after editing docs/, then commit public/help/ with it.
// No dependencies: it handles the Markdown the docs use (headings, paragraphs, bold, italics, code,
// links, images, lists, tables, blockquotes and HTML comments, which are dropped).

import { copyFile, mkdir, readdir, readFile, rm, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

const root = fileURLToPath(new URL("..", import.meta.url));
const DOCS = join(root, "docs");
const OUT = join(root, "public", "help");

// Nav order, grouped as Mouse's header is: the everyday pages, the Shopify menu, the Settings menu.
// README.md becomes the help center's home page.
const PAGES = [
  { src: "README.md", out: "index.html", nav: "Getting started" },
  { src: "lookup.md", out: "lookup.html", group: "Everyday" },
  { src: "stock.md", out: "stock.html", group: "Everyday" },
  { src: "roadmap.md", out: "roadmap.html", group: "Everyday" },
  { src: "mapping.md", out: "mapping.html", group: "Shopify" },
  { src: "backfill.md", out: "backfill.html", group: "Shopify" },
  { src: "settings.md", out: "settings.html", group: "Settings" },
  { src: "claude.md", out: "claude.html", group: "Settings" },
  { src: "accounts.md", out: "accounts.html", group: "Settings" },
];
// The app's everyday pages, linked from the header as in Mouse. The menus' pages are in the sidebar.
const APP_PAGES = ["Lookup", "Stock", "Roadmap"];
const OUT_FOR = Object.fromEntries(PAGES.map((p) => [p.src, p.out]));

const escape = (s) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
const slug = (s) => s.toLowerCase().replace(/<[^>]+>/g, "").replace(/&\w+;/g, "").replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "");

// Links to other docs (lookup.md, mapping.md#rules) point at their built pages.
function href(url) {
  const [path, hash] = url.split("#");
  if (OUT_FOR[path]) return OUT_FOR[path] + (hash ? `#${hash}` : "");
  return url;
}

function inline(text) {
  const codes = [];
  let s = text.replace(/`([^`]+)`/g, (_, c) => `\u0000${codes.push(escape(c)) - 1}\u0000`);
  s = escape(s)
    .replace(/!\[([^\]]*)\]\(([^)\s]+)\)/g, (_, alt, src) => `<img src="${src}" alt="${alt}" loading="lazy">`)
    .replace(/\[([^\]]+)\]\(([^)\s]+)\)/g, (_, label, url) => {
      const external = /^https?:/.test(url);
      return `<a href="${href(url)}"${external ? ' target="_blank" rel="noopener"' : ""}>${label}</a>`;
    })
    .replace(/\*\*([^*]+)\*\*/g, "<strong>$1</strong>")
    .replace(/(^|[^*\w])\*([^*]+)\*(?!\w)/g, "$1<em>$2</em>");
  return s.replace(/\u0000(\d+)\u0000/g, (_, i) => `<code>${codes[i]}</code>`);
}

function figure(line, sizes) {
  const [, alt, src] = line.match(/^!\[([^\]]*)\]\(([^)\s]+)\)$/);
  const size = sizes[src.split("/").pop()];
  const dims = size ? ` width="${size.w}" height="${size.h}"` : "";
  return `<figure class="help-shot"><img src="${src}" alt="${escape(alt)}"${dims} loading="lazy"></figure>`;
}

function table(rows) {
  const cells = (r) => r.trim().replace(/^\||\|$/g, "").split("|").map((c) => inline(c.trim()));
  const [head, , ...body] = rows;
  return [
    '<div class="help-table"><table>',
    `<thead><tr>${cells(head).map((c) => `<th>${c}</th>`).join("")}</tr></thead>`,
    `<tbody>${body.map((r) => `<tr>${cells(r).map((c) => `<td>${c}</td>`).join("")}</tr>`).join("")}</tbody>`,
    "</table></div>",
  ].join("");
}

function render(md, sizes) {
  const lines = md.replace(/<!--[\s\S]*?-->/g, "").split("\n");
  const html = [];
  const toc = [];
  let title = "";
  for (let i = 0; i < lines.length; ) {
    const line = lines[i];
    const take = (re) => {
      const block = [];
      while (i < lines.length && re.test(lines[i])) block.push(lines[i++]);
      return block;
    };
    let m;
    if (!line.trim()) { i++; continue; }
    if ((m = line.match(/^(#{1,3})\s+(.*)$/))) {
      const level = m[1].length;
      const text = inline(m[2]);
      if (level === 1) {
        title = m[2];
        html.push(`<h1 class="h2">${text}</h1>`);
      } else {
        const id = slug(m[2]);
        if (level === 2) toc.push({ id, text });
        html.push(`<h${level} id="${id}" class="help-h${level}">${text}</h${level}>`);
      }
      i++;
    } else if (/^!\[[^\]]*\]\([^)\s]+\)$/.test(line.trim())) {
      html.push(figure(line.trim(), sizes));
      i++;
    } else if (line.startsWith("|")) {
      html.push(table(take(/^\|/)));
    } else if (/^\s*[-*]\s+/.test(line)) {
      html.push(`<ul>${take(/^\s*[-*]\s+/).map((l) => `<li>${inline(l.replace(/^\s*[-*]\s+/, ""))}</li>`).join("")}</ul>`);
    } else if (/^\s*\d+\.\s+/.test(line)) {
      html.push(`<ol>${take(/^\s*\d+\.\s+/).map((l) => `<li>${inline(l.replace(/^\s*\d+\.\s+/, ""))}</li>`).join("")}</ol>`);
    } else if (line.startsWith(">")) {
      const text = take(/^>/).map((l) => l.replace(/^>\s?/, "")).join(" ");
      html.push(`<p class="notice">${inline(text)}</p>`);
    } else {
      const para = take(/^(?!\s*$|#|\||>|\s*[-*]\s|\s*\d+\.\s|!\[)/);
      html.push(`<p>${inline(para.join(" "))}</p>`);
    }
  }
  // The first paragraph under the title is the page's intro.
  const intro = html.findIndex((h) => h.startsWith("<p>"));
  if (intro === 1) html[1] = html[1].replace("<p>", '<p class="help-lede">');
  return { title, toc, body: html.join("\n") };
}

function layout(page, pages, i) {
  const nav = pages
    .map((p, j) => {
      const current = j === i;
      const sub = current && p.toc.length
        ? `<ul class="help-nav__toc">${p.toc.map((t) => `<li><a href="#${t.id}">${t.text}</a></li>`).join("")}</ul>`
        : "";
      const heading = p.group && p.group !== pages[j - 1]?.group ? `<li class="help-nav__group">${escape(p.group)}</li>\n          ` : "";
      return `${heading}<li><a href="${p.out}"${current ? ' aria-current="page"' : ""}>${escape(p.nav)}</a>${sub}</li>`;
    })
    .join("\n          ");
  const prev = pages[i - 1];
  const next = pages[i + 1];
  const pager = [
    prev ? `<a class="help-pager__prev" href="${prev.out}"><span class="h5">Previous</span>${escape(prev.nav)}</a>` : "<span></span>",
    next ? `<a class="help-pager__next" href="${next.out}"><span class="h5">Next</span>${escape(next.nav)}</a>` : "<span></span>",
  ].join("\n        ");

  return `<!doctype html>
<html lang="en">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1">
  <title>${escape(page.nav)} · Motto Mouse help</title>
  <meta name="robots" content="noindex, nofollow, noarchive, nosnippet, noimageindex">
  <link rel="icon" href="/assets/favicon.jpg">
  <link rel="preconnect" href="https://fonts.googleapis.com">
  <link rel="preconnect" href="https://fonts.gstatic.com" crossorigin>
  <link href="https://fonts.googleapis.com/css2?family=Inter:ital,wght@0,400;0,700;1,400&display=swap" rel="stylesheet">
  <link rel="stylesheet" href="/styles.css">
  <link rel="stylesheet" href="/help/help.css">
</head>
<body>
  <!-- Generated by scripts/build-help.mjs from docs/${page.src}. Edit the Markdown, not this file. -->
  <header class="site-header">
    <a class="brand" href="/help/" aria-label="Motto Mouse help home">
      <img class="brand__mouse" src="/assets/motto-mouse-logo-sm.jpg" alt="" width="44" height="44">
      <img class="brand__logo" src="/assets/motto-logo.svg" alt="Motto">
      <span class="brand__product">Mouse help</span>
    </a>
    <nav class="header-actions">
      ${APP_PAGES.map((p) => `<a class="nav-link" href="/#/${p.toLowerCase()}">${p}</a>`).join("\n      ")}
      <a class="nav-link" href="/#/lookup">Open Mouse</a>
      <a class="nav-link" href="/help/" aria-current="page">Help</a>
    </nav>
  </header>

  <main class="help">
    <aside class="help-nav" aria-label="Help pages">
      <p class="h5 help-nav__heading">Help center</p>
      <ol>
          ${nav}
      </ol>
    </aside>

    <article class="help-article">
      ${page.body.split("\n").join("\n      ")}

      <nav class="help-pager" aria-label="Previous and next page">
        ${pager}
      </nav>
    </article>
  </main>

  <footer class="site-footer">
    <img class="site-footer__mouse" src="/assets/motto-mouse-logo-sm.jpg" alt="" width="32" height="32">
    <span>Motto Mouse &middot; Help for the Motto team</span>
  </footer>
</body>
</html>
`;
}

// JPEG width and height from the first start-of-frame marker, so images reserve their space.
function jpegSize(buf) {
  for (let i = 2; i < buf.length; ) {
    if (buf[i] !== 0xff) return null;
    const marker = buf[i + 1];
    const len = buf.readUInt16BE(i + 2);
    if (marker >= 0xc0 && marker <= 0xcf && ![0xc4, 0xc8, 0xcc].includes(marker)) {
      return { h: buf.readUInt16BE(i + 5), w: buf.readUInt16BE(i + 7) };
    }
    i += 2 + len;
  }
  return null;
}

async function main() {
  await rm(join(OUT, "images"), { recursive: true, force: true });
  await mkdir(join(OUT, "images"), { recursive: true });

  const sizes = {};
  for (const name of await readdir(join(DOCS, "images"))) {
    if (name.startsWith(".")) continue;
    const from = join(DOCS, "images", name);
    await copyFile(from, join(OUT, "images", name));
    if (/\.jpe?g$/i.test(name)) sizes[name] = jpegSize(await readFile(from));
  }

  const pages = [];
  for (const p of PAGES) {
    const { title, toc, body } = render(await readFile(join(DOCS, p.src), "utf8"), sizes);
    pages.push({ ...p, title, toc, body, nav: p.nav ?? title });
  }
  for (const [i, page] of pages.entries()) {
    await writeFile(join(OUT, page.out), layout(page, pages, i));
  }
  console.log(`Built ${pages.length} help pages and ${Object.keys(sizes).length} images into public/help/`);
}

await main();
