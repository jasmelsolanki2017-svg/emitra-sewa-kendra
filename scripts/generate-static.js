const fs = require("fs");
const path = require("path");
const { execFileSync } = require("child_process");

const root = path.join(__dirname, "..");
const dataDir = path.join(root, "data");
const DB = (process.env.FIREBASE_URL || "https://my-website-73785-default-rtdb.asia-southeast1.firebasedatabase.app").replace(/\/+$/, "");
const SITE = "https://emitrawala.online";
const ADSENSE_SCRIPT = `<script async src="https://pagead2.googlesyndication.com/pagead/js/adsbygoogle.js?client=ca-pub-6630418041120530"
     crossorigin="anonymous"></script>`;
const esc = (v = "") => String(v).replace(/&/g,"&amp;").replace(/</g,"&lt;").replace(/>/g,"&gt;").replace(/"/g,"&quot;").replace(/'/g,"&#039;");
const slug = (id, item = {}) => String(item.premiumPostSlug || item.slug || "").trim() || `${String(item.title || "update").toLowerCase().replace(/[^a-z0-9]+/g,"-").replace(/^-|-$/g,"").slice(0,80)}-${String(id).replace(/[^a-z0-9]/gi,"").slice(-6).toLowerCase()}`;
const visible = (item = {}) => !["draft","hidden","deleted"].includes(String(item.postStatus || item.status || "published").toLowerCase()) && item.visible !== false;
const fetchJson = async (key) => {
  const response = await fetch(`${DB}/${key}.json`);
  if (!response.ok) throw new Error(`${key}: HTTP ${response.status}`);
  return response.json();
};
const rowsFrom = (data = {}) => Object.entries(data || {}).map(([id, item]) => ({ id, ...(item || {}) })).filter((item) => item.title && visible(item));
const href = (item) => `post/${encodeURIComponent(slug(item.sourceJobId || item.id, item))}/`;
const postTime = (item = {}) => {
  const raw = item.createdAt || item.publishedAt || item.updatedAt || 0;
  const numeric = Number(raw);
  if (Number.isFinite(numeric) && numeric > 0) return numeric;
  const parsed = new Date(raw).getTime();
  return Number.isFinite(parsed) ? parsed : 0;
};
const isNewPost = (item = {}) => {
  const createdTime = postTime({ createdAt:item.createdAt || item.publishedAt });
  return createdTime > 0 && createdTime <= Date.now() && Date.now() - createdTime < 3 * 24 * 60 * 60 * 1000;
};
const sortRows = (rows) => rows.sort((a,b) =>
  postTime(b) - postTime(a)
  || Number(a.displayOrder || 999999) - Number(b.displayOrder || 999999)
);
const DAY_MS = 24 * 60 * 60 * 1000;
const parsePostLastDate = (value = "") => {
  const text = String(value || "").trim();
  let match = text.match(/^(\d{1,2})[-/](\d{1,2})[-/](\d{4})(?:\b|$)/);
  if (match) {
    const day = Number(match[1]), month = Number(match[2]), year = Number(match[3]);
    const date = new Date(year, month - 1, day);
    return date.getFullYear() === year && date.getMonth() === month - 1 && date.getDate() === day ? date : null;
  }
  match = text.match(/^(\d{4})-(\d{1,2})-(\d{1,2})(?:\b|$)/);
  if (match) {
    const year = Number(match[1]), month = Number(match[2]), day = Number(match[3]);
    const date = new Date(year, month - 1, day);
    return date.getFullYear() === year && date.getMonth() === month - 1 && date.getDate() === day ? date : null;
  }
  match = text.match(/^(\d{1,2})\s+([a-z]+)\s+(\d{4})(?:\b|$)/i);
  if (!match) return null;
  const months = {january:0,jan:0,february:1,feb:1,march:2,mar:2,april:3,apr:3,may:4,june:5,jun:5,july:6,jul:6,august:7,aug:7,september:8,sep:8,sept:8,october:9,oct:9,november:10,nov:10,december:11,dec:11};
  const day = Number(match[1]), month = months[match[2].toLowerCase()], year = Number(match[3]);
  if (month === undefined) return null;
  const date = new Date(year, month, day);
  return date.getFullYear() === year && date.getMonth() === month && date.getDate() === day ? date : null;
};
const getPostLastDate = (item = {}) => {
  const importantDates = item.importantDates;
  const arrayLastDate = Array.isArray(importantDates)
    ? importantDates.find((row) => {
        const label = String(row?.label || row?.title || row?.name || "").toLowerCase();
        return /last\s*date/.test(label) && /(apply|application|online|form)/.test(label) && !/(fee|payment|correction)/.test(label);
      })?.value
    : "";
  const candidates = [
    item.lastDate,
    item.formLastDate,
    !Array.isArray(importantDates) && importantDates?.lastDate,
    !Array.isArray(importantDates) && importantDates?.applicationLastDate,
    item.applyLastDate,
    item.lastApplyDate,
    arrayLastDate
  ];
  return candidates.find((value) => parsePostLastDate(value)) || "";
};
const LAST_DATE_SOON_DAYS = 7;
const getLastDateUrgency = (item = {}, now = new Date()) => {
  const date = parsePostLastDate(getPostLastDate(item));
  if (!date) return null;
  const today = new Date(now.getFullYear(), now.getMonth(), now.getDate());
  const diffDays = Math.round((date - today) / DAY_MS);
  return diffDays >= 0 && diffDays <= LAST_DATE_SOON_DAYS ? { date, diffDays } : null;
};
const filterOpenApplications = (posts, now = new Date()) => {
  const today = new Date(now.getFullYear(), now.getMonth(), now.getDate());
  return posts.filter((item) => {
    const lastDate = parsePostLastDate(getPostLastDate(item));
    if (!lastDate) return true; // Keep records whose official deadline has not been supplied.
    return lastDate >= today; // The application deadline remains valid through the stated date.
  });
};
const sortPostsByLastDateUrgency = (posts, now = new Date()) => {
  const urgent = [], normal = [];
  sortRows([...posts]).forEach((item) => {
    const urgency = getLastDateUrgency(item, now);
    if (urgency) urgent.push({ item, urgency }); else normal.push(item);
  });
  urgent.sort((a,b) => a.urgency.date - b.urgency.date);
  return [...urgent.map(({ item }) => item), ...normal];
};
const urgencyBadge = (item) => {
  const urgency = getLastDateUrgency(item);
  if (!urgency) return "";
  const lastDate = getPostLastDate(item);
  return `<span class="last-date-urgent-badge" data-last-date="${esc(lastDate)}">${urgency.diffDays === 0 ? "Last Date Today" : "Last Date Soon"}</span>`;
};
const lightweightJob = (item = {}) => ({
  id:item.id || "",
  title:item.title || item.text || "Job Update",
  type:item.type || item.category || "Online Form",
  startDate:item.startDate || "",
  lastDate:getPostLastDate(item),
  qualification:typeof item.qualification === "string" ? item.qualification : "",
  location:item.location || "All India",
  applyLink:item.applyLink || "",
  slug:slug(item.sourceJobId || item.id, item),
  createdAt:item.createdAt || 0
});

const categoryMeta = {
  latestJob:["latest-jobs.html","All Latest Jobs"],
  admitCard:["admit-card.html","All Admit Card"],
  result:["result.html","All Result"],
  answerKey:["answer-key.html","All Answer Key"],
  syllabus:["syllabus.html","All Syllabus"],
  notification:["notification.html","All Notification"],
  admission:["admission.html","All Admission Form"]
};

const categoryDescription = (title = "") => `${title} updates, official links, important dates and latest information on E-MITRA WALA.`;
const categoryFooter = `<footer><p>© 2026 E-MITRA WALA | All Rights Reserved.</p><p>E-MITRA WALA is an independent information and e-Mitra service help website. We are not a government website.</p><p><a href="about.html">About</a> <a href="contact.html">Contact</a> <a href="privacy-policy.html">Privacy Policy</a> <a href="disclaimer.html">Disclaimer</a> <a href="terms-and-conditions.html">Terms</a></p></footer>`;
const categoryHtml = (target, title, rows) => {
  const url = `${SITE}/${categoryMeta[target][0]}`;
  const description = categoryDescription(title);
  return `<!DOCTYPE html><html lang="hi"><head><meta charset="UTF-8">${ADSENSE_SCRIPT}<meta name="viewport" content="width=device-width,initial-scale=1"><script src="/site-theme-init.js"></script><meta name="robots" content="index,follow,max-image-preview:large,max-snippet:-1,max-video-preview:-1"><title>${esc(title)} | E-MITRA WALA</title><meta name="description" content="${esc(description)}"><link rel="canonical" href="${url}"><meta property="og:type" content="website"><meta property="og:title" content="${esc(title)} | E-MITRA WALA"><meta property="og:description" content="${esc(description)}"><meta property="og:url" content="${url}"><link rel="icon" href="favicon.png"><link href="https://fonts.googleapis.com/css2?family=Poppins:wght@400;600;700;800;900&family=Noto+Sans+Devanagari:wght@400;600;700;800&display=swap" rel="stylesheet"><link rel="stylesheet" href="category-posts.css?v=20260622-urgent"><link rel="stylesheet" href="/site-theme.css"></head><body data-category-type="${esc(target)}"><div class="topbar"><div>E-MITRA WALA</div><div>${esc(title)}</div></div><header><h1 id="categoryTitle">${esc(title)}</h1>${rows.length ? `<p id="categoryDesc">${rows.length} published posts</p>` : ""}</header><nav><a href="/">Home</a><a href="latest-jobs.html">Latest Jobs</a><a href="admit-card.html">Admit Card</a><a href="result.html">Result</a><a href="answer-key.html">Answer Key</a><a href="syllabus.html">Syllabus</a><a href="current-affairs.html">Current Affairs</a><a href="tools.html">Tools</a><a href="useful-pages.html">Useful Pages</a><a href="about.html">About</a><a href="contact.html">Contact</a></nav><main>${rows.length ? `<div class="toolbar"><input id="categorySearch" type="search" placeholder="Search posts..."><span class="count" id="categoryCount">${rows.length} Posts</span></div><section class="post-list" id="categoryPostList"><ul>${rows.map((item)=>`<li data-search="${esc(`${item.title} ${item.type || ""} ${item.location || ""}`.toLowerCase())}"><a href="${href(item)}">${esc(item.title)}</a>${target === "latestJob" ? urgencyBadge(item) : ""}${getPostLastDate(item) ? `<span class="last-date-text"> | Last Date : ${esc(getPostLastDate(item))}</span>` : ""}</li>`).join("")}</ul></section>` : ""}</main>${categoryFooter}<script src="category-posts.js?v=20260618-static"></script><script src="/site-theme.js" defer></script></body></html>`;
};

const currentAffairsHtml = (rows) => {
  const cards = rows.map((item) => `<article class="card" data-search="${esc(`${item.title} ${item.shortInfo || ""}`.toLowerCase())}"><div class="meta"><span>${esc(item.type || "Current Affairs")}</span>${item.postDate ? `<span>${esc(item.postDate)}</span>` : ""}</div><h2><a href="${href(item)}">${esc(item.title)}</a></h2><p>${esc(item.shortInfo || item.metaDescription || "Important facts, questions, answers and explanations.")}</p><a class="read" href="${href(item)}">Read Article</a></article>`).join("");
  const source = fs.readFileSync(path.join(root, "current-affairs.html"), "utf8");
  return source
    .replace(/<div id="postList" class="grid">[\s\S]*?<\/div>\s*<\/main>/, `<div id="postList" class="grid">${cards}</div></main>`)
    .replace(/<script type="module">[\s\S]*?<\/script>/, `<script>(function(){const input=document.getElementById("searchInput"),cards=[...document.querySelectorAll("#postList .card")];if(!input)return;input.addEventListener("input",()=>{const q=input.value.trim().toLowerCase();cards.forEach(card=>card.hidden=!!q&&!card.dataset.search.includes(q));});})();</script>`);
};

const injectHomepageLists = (jobs, portal) => {
  const file = path.join(root, "index.html");
  let html = fs.readFileSync(file, "utf8");
  const configs = [
    ["homePortalNotificationList","notification"],
    ["homePortalAdmitCardList","admitCard"],
    ["homePortalResultList","result"],
    ["homePortalJobList","latestJob"],
    ["homePortalAnswerKeyList","answerKey"],
    ["homePortalSyllabusList","syllabus"],
    ["homePortalAdmissionList","admission"],
    ["homePortalCurrentAffairsList","currentAffairs"]
  ];
  configs.forEach(([listId,target]) => {
    const sourceRows = target === "latestJob"
      ? filterOpenApplications(jobs.filter((item) => !item.postTarget || item.postTarget === "latestJob"))
      : target === "currentAffairs"
        ? jobs.filter((item) => String(item.postTarget || item.advancedArticleData?.postTarget || "").toLowerCase().replace(/[^a-z]/g,"") === "currentaffairs")
        : rowsFrom(portal[target] || {}).concat(jobs.filter((item) => item.postTarget === target));
    const sortedRows = target === "latestJob" ? sortPostsByLastDateUrgency(sourceRows) : sortRows(sourceRows);
    const rows = [...new Map(sortedRows.map((item) => [slug(item.sourceJobId || item.id,item),item])).values()].slice(0,10);
    const listHtml = rows.length
      ? rows.map((item) => `<li><span class="post-title-line"><a href="${href(item)}">${esc(item.title)}</a>${target === "latestJob" ? urgencyBadge(item) : ""}${isNewPost(item) ? '<span class="home-new-post-badge">NEW</span>' : ""}</span></li>`).join("")
      : "";
    html = html.replace(new RegExp(`(<ul class="home-portal-list" id="${listId}">)[\\s\\S]*?(<\\/ul>)`), `$1${listHtml}$2`);
  });
  fs.writeFileSync(file, html, "utf8");
};

const injectHomepageNews = (updates, jobs = []) => {
  const file = path.join(root, "index.html");
  let html = fs.readFileSync(file, "utf8");
  const titleKey = (value = "") => String(value || "").replace(/\s+/g, " ").trim().toLowerCase();
  const jobForUpdateTitle = (item = {}) => {
    const title = titleKey(item.title);
    return title ? jobs.find((job) => titleKey(job.title) === title) : null;
  };
  const visibleRows = sortRows(rowsFrom(updates).filter((item) => item.visible === true && String(item.status || "published").toLowerCase() === "published"));
  const urgentRows = sortPostsByLastDateUrgency(
    filterOpenApplications(jobs.filter((item) => (!item.postTarget || item.postTarget === "latestJob") && getLastDateUrgency(item)))
  ).map((item) => {
    const urgency = getLastDateUrgency(item);
    return {
      ...item,
      text: `${urgency?.diffDays === 0 ? "Last Date Today" : "Last Date Soon"}: ${item.title}`,
      url: href(item),
      urgentLastDate: getPostLastDate(item)
    };
  });
  const seenUrls = new Set(urgentRows.map((item) => updateHrefValue(item.url)));
  const postRows = urgentRows.concat(visibleRows.filter((item) => {
    const raw = item.url || item.link || item.postUrl || "";
    return !seenUrls.has(updateHrefValue(raw));
  }));
  const rows = postRows;
  function updateHrefValue(value = "") {
    const raw = String(value || "").trim();
    if (/^https?:\/\//i.test(raw)) return raw;
    return raw ? `/${raw.replace(/^\/+/, "")}` : "";
  }
  const updateHref = (item) => {
    // An automatic update may retain an old slug after its post was changed.
    // A current post with the same title is the canonical destination.
    if (item.manual !== true) {
      const matchingJob = jobForUpdateTitle(item);
      if (matchingJob) return href(matchingJob);
    }
    const raw = String(item.url || item.link || item.postUrl || "").trim();
    if (/^https?:\/\//i.test(raw)) return raw;
    if (raw) return `/${raw.replace(/^\/+/, "")}`;
    return href(item);
  };
  const tickerGroups = [[], [], []];
  postRows.forEach((item, index) => tickerGroups[index % 3].push(item));
  const tickerRows = tickerGroups.map((group) => group.length
    ? `<div class="news-line"><span class="news-track multi-link-track">${group.map((item) => `<a class="news-link"${item.urgentLastDate ? ` data-urgent-last-date="${esc(item.urgentLastDate)}"` : ""} href="${esc(updateHref(item))}">${esc(item.text || item.title)}</a>`).join('<span class="news-separator" aria-hidden="true">•</span>')}</span></div>`
    : `<div class="news-line news-placeholder" aria-hidden="true"></div>`);
  const tickerHtml = tickerRows.join("");
  const modalHtml = rows.length
      ? rows.map((item)=>`<a class="news-item"${item.urgentLastDate ? ` data-urgent-last-date="${esc(item.urgentLastDate)}"` : ""} href="${esc(updateHref(item))}">${esc(item.text || item.title)}</a>`).join("")
    : "";
  html = html
    .replace(/(<div class="news-ticker-rows" id="newsTickerRows">)[\s\S]*?(<\/div>\s*<\/div>\s*<\/section>)/,
      `$1${tickerHtml}$2`)
    .replace(/(<div id="newsModalList">)[\s\S]*?(<\/div>\s*<\/section>\s*<\/div>)/,
      `$1${modalHtml}$2`);
  fs.writeFileSync(file, html, "utf8");
};

const injectHomepageImportantLinks = (links = []) => {
  const file = path.join(root, "index.html");
  let html = fs.readFileSync(file, "utf8");
  const linksHtml = links.length
    ? links.map((item) => `<a href="${esc(item.url)}" target="_blank" rel="noopener noreferrer">${esc(item.title)}</a>`).join("")
    : '<span class="important-links-empty">Abhi koi important link available nahi hai.</span>';
  const menuLinks = links.filter((item) => /^https?:\/\//i.test(String(item.url || "").trim()));
  const menuHtml = menuLinks.length
    ? menuLinks.map((item) => `<a href="${esc(item.url)}" target="_blank" rel="noopener noreferrer"><i class="fa-solid fa-arrow-up-right-from-square"></i> ${esc(item.title)}</a>`).join("")
    : '<div class="important-menu-empty"><i class="fa-solid fa-link-slash"></i> Abhi koi important link available nahi hai.</div>';
  html = html.replace(
    /(<!-- IMPORTANT_LINKS_HOME_START -->)[\s\S]*?(<!-- IMPORTANT_LINKS_HOME_END -->)/,
    `$1\n${linksHtml}\n$2`
  );
  html = html.replace(
    /(<!-- IMPORTANT_LINKS_MENU_START -->)[\s\S]*?(<!-- IMPORTANT_LINKS_MENU_END -->)/,
    `$1\n${menuHtml}\n$2`
  );
  fs.writeFileSync(file, html, "utf8");
};

async function main() {
  execFileSync(process.execPath, [path.join(__dirname, "generate-sitemap.js")], { cwd: root, stdio: "inherit" });
  const [jobsData, portalData, linksData, updatesData] = await Promise.all([fetchJson("LatestJobs"), fetchJson("portalItems").catch(()=>({})), fetchJson("importantLinks").catch(()=>({})), fetchJson("latestUpdates").catch(()=>({}))]);
  const jobs = rowsFrom(jobsData);
  const portal = portalData || {};
  for (const [target, [file, title]] of Object.entries(categoryMeta)) {
    const rows = target === "latestJob"
      ? filterOpenApplications(jobs.filter((item) => !item.postTarget || item.postTarget === "latestJob"))
      : rowsFrom(portal[target] || {}).concat(jobs.filter((item) => item.postTarget === target));
    const sorted = target === "latestJob" ? sortPostsByLastDateUrgency(rows) : sortRows(rows);
    const deduped = [...new Map(sorted.map((item) => [slug(item.sourceJobId || item.id, item), item])).values()];
    fs.writeFileSync(path.join(root, file), categoryHtml(target, title, deduped), "utf8");
    if (target === "latestJob") fs.writeFileSync(path.join(root, "top-online-form.html"), categoryHtml(target, title, deduped), "utf8");
  }
  const caRows = sortRows(jobs.filter((item) => String(item.postTarget || item.advancedArticleData?.postTarget || "").toLowerCase().replace(/[^a-z]/g,"") === "currentaffairs"));
  fs.writeFileSync(path.join(root, "current-affairs.html"), currentAffairsHtml(caRows), "utf8");
  fs.mkdirSync(dataDir, { recursive:true });
  const latestJobRows = sortPostsByLastDateUrgency(filterOpenApplications(jobs.filter((item) => !item.postTarget || item.postTarget === "latestJob")));
  fs.writeFileSync(path.join(dataDir, "latest-jobs-lite.json"), JSON.stringify(latestJobRows.map(lightweightJob)), "utf8");
  const publicUpdates = sortRows(rowsFrom(updatesData).filter((item) => item.visible === true && String(item.status || "published").toLowerCase() === "published"))
    .map((item) => ({ text:item.text || item.title || "Latest Update", url:item.url || item.link || item.postUrl || "", createdAt:item.createdAt || item.updatedAt || 0 }));
  fs.writeFileSync(path.join(dataDir, "latest-updates-lite.json"), JSON.stringify(publicUpdates), "utf8");
  const publicLinks = rowsFrom(linksData)
    .map((item) => ({ title:item.title || "Important Link", url:item.url || item.link || "#", displayOrder:item.displayOrder || 999999 }))
    .sort((a,b) => Number(a.displayOrder) - Number(b.displayOrder));
  fs.writeFileSync(path.join(dataDir, "important-links-lite.json"), JSON.stringify(publicLinks), "utf8");
  injectHomepageImportantLinks(publicLinks);
  const importantRows = rowsFrom(linksData).map((item) => ({...item, url:item.url || item.link || "#"}));
  const linksHtml = categoryHtml("latestJob", "Important Links", importantRows)
    .replace(/<section class="post-list" id="categoryPostList">[\s\S]*?<\/section>/,
      `<section class="post-list" id="categoryPostList"><ul>${importantRows.map((item)=>`<li data-search="${esc(item.title.toLowerCase())}"><a href="${esc(item.url)}" target="_blank" rel="noopener noreferrer">${esc(item.title)}</a></li>`).join("")}</ul></section>`);
  fs.writeFileSync(path.join(root, "important-links.html"), linksHtml, "utf8");
  injectHomepageLists(jobs, portal);
  injectHomepageNews(updatesData, jobs);
  execFileSync(process.execPath, [path.join(__dirname, "sync-constitution-data.js")], { cwd: root, stdio: "inherit" });
  console.log("Static public pages generated.");
}
main().catch((error) => { console.error(error); process.exit(1); });
