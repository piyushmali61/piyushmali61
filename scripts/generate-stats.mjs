// Generates assets/stats.svg, assets/languages.svg, assets/streak.svg, and
// assets/heatmap.svg from the GitHub GraphQL API (or MOCK JSON for offline builds).
// Runs daily in .github/workflows/profile-stats.yml. Zero dependencies.
//
//   GITHUB_TOKEN=... node scripts/generate-stats.mjs
//   MOCK=real_data.json node scripts/generate-stats.mjs
import { writeFileSync, mkdirSync, readFileSync, existsSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..");
const LOGIN = process.env.PROFILE_LOGIN || "piyushmali61";
const SANS = "'Segoe UI',-apple-system,BlinkMacSystemFont,'Helvetica Neue',Arial,sans-serif";
const C = {
  bg: "#0D1117",
  card: "#131522",
  border: "#2B2B45",
  accent: "#A78BFA",
  accent2: "#C084FC",
  purple: "#8B5CF6",
  text: "#F5F5FA",
  text2: "#B6BCD4",
  muted: "#8E94B2",
};

const QUERY = `query($login: String!) {
  user(login: $login) {
    followers { totalCount }
    issues { totalCount }
    pullRequests { totalCount }
    repositories(ownerAffiliations: OWNER, privacy: PUBLIC, isFork: false, first: 100) {
      totalCount
      nodes {
        stargazerCount
        languages(first: 12, orderBy: { field: SIZE, direction: DESC }) { edges { size node { name color } } }
      }
    }
    contributionsCollection {
      totalCommitContributions
      restrictedContributionsCount
      contributionCalendar {
        totalContributions
        weeks { contributionDays { date contributionCount weekday } }
      }
    }
  }
}`;

function loadArtB64(name) {
  const p = join(ROOT, "scripts", "art", name);
  if (!existsSync(p)) return null;
  return `data:image/png;base64,${readFileSync(p).toString("base64")}`;
}

async function fetchData() {
  if (process.env.MOCK) return JSON.parse(readFileSync(process.env.MOCK, "utf8"));
  const token = process.env.GITHUB_TOKEN;
  if (!token) throw new Error("GITHUB_TOKEN is not set");
  const res = await fetch("https://api.github.com/graphql", {
    method: "POST",
    headers: { Authorization: `bearer ${token}`, "Content-Type": "application/json", "User-Agent": "profile-stats" },
    body: JSON.stringify({ query: QUERY, variables: { login: LOGIN } }),
  });
  const json = await res.json();
  if (!res.ok || json.errors) throw new Error(`GitHub API error: ${res.status} ${JSON.stringify(json.errors ?? json)}`);
  return json.data.user;
}

function streaks(days) {
  let longest = 0, run = 0;
  for (const d of days) {
    run = (d.contributionCount > 0 || (d.level ?? 0) > 0) ? run + 1 : 0;
    if (run > longest) longest = run;
  }
  let current = 0;
  let i = days.length - 1;
  if (i >= 0 && days[i].contributionCount === 0 && (days[i].level ?? 0) === 0) i--;
  for (; i >= 0 && (days[i].contributionCount > 0 || (days[i].level ?? 0) > 0); i--) current++;
  return { current, longest };
}

const LANG_COLORS = {
  TypeScript: "#3178C6",
  JavaScript: "#F7DF1E",
  Kotlin: "#A97BFF",
  CSS: "#C084FC",
  HTML: "#F97316",
  Python: "#38BDF8",
};

function summarize(raw) {
  // Support both GraphQL shape and offline REST mock shape
  if (Array.isArray(raw.days)) {
    const entries = Object.entries(raw.languages).sort((a, b) => b[1] - a[1]);
    const total = entries.reduce((s, [, v]) => s + v, 0) || 1;
    const top = entries.slice(0, 5).map(([name, size]) => ({
      name,
      color: LANG_COLORS[name] || C.accent,
      pct: (size / total) * 100,
    }));
    const days = raw.days;
    const st = streaks(days);
    return {
      repos: raw.repos,
      commits: null,
      contributions: raw.contributions,
      issues: raw.issues,
      prs: raw.prs,
      stars: raw.stars,
      followers: raw.followers,
      current: st.current,
      longest: st.longest,
      top,
      days,
    };
  }
  const repos = raw.repositories.nodes;
  const stars = repos.reduce((s, r) => s + r.stargazerCount, 0);
  const langs = new Map();
  for (const r of repos) for (const e of r.languages.edges) {
    const cur = langs.get(e.node.name) || { size: 0, color: e.node.color || LANG_COLORS[e.node.name] || C.accent };
    cur.size += e.size;
    langs.set(e.node.name, cur);
  }
  const total = [...langs.values()].reduce((s, l) => s + l.size, 0) || 1;
  const top = [...langs.entries()].sort((a, b) => b[1].size - a[1].size).slice(0, 5)
    .map(([name, l]) => ({ name, color: l.color, pct: (l.size / total) * 100 }));
  const cc = raw.contributionsCollection;
  const days = cc.contributionCalendar.weeks.flatMap((w) => w.contributionDays);
  return {
    repos: raw.repositories.totalCount,
    commits: (cc.totalCommitContributions || 0) + (cc.restrictedContributionsCount || 0),
    contributions: cc.contributionCalendar.totalContributions,
    issues: raw.issues.totalCount,
    prs: raw.pullRequests.totalCount,
    stars,
    followers: raw.followers.totalCount,
    ...streaks(days),
    top,
    days,
  };
}

const esc = (s) => String(s).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
const fmt = (n) => Number(n).toLocaleString("en-US");

function buildStatsCard(s, totoroB64) {
  const W = 410, H = 196;
  const row2 = s.commits !== null
    ? ["Total Commits (12 mo)", fmt(s.commits)]
    : ["Contributions (12 mo)", fmt(s.contributions)];
  const rows = [
    ["Public Repositories", fmt(s.repos), "M4 6a2 2 0 0 1 2-2h12a2 2 0 0 1 2 2v12a2 2 0 0 1-2 2H6a2 2 0 0 1-2-2V6zm4 2v2h8V8H8zm0 4v2h8v-2H8z"],
    [row2[0], row2[1], "M12 2a10 10 0 1 0 10 10A10 10 0 0 0 12 2zm1 10.6l3.2 1.9-.9 1.5L11 13.5V7h2z"],
    ["Total Issues", fmt(s.issues), "M12 2a10 10 0 1 0 10 10A10 10 0 0 0 12 2zm0 15a1.2 1.2 0 1 1 1.2-1.2A1.2 1.2 0 0 1 12 17zm1-4h-2V7h2z"],
    ["Total Pull Requests", fmt(s.prs), "M6 3a3 3 0 1 0 1 5.83v6.34a3 3 0 1 0 2 0V8.83A3 3 0 0 0 6 3zm12 12a3 3 0 0 0-1-2.23V9a3 3 0 0 0-3-3h-2V4l-3 3 3 3V8h2a1 1 0 0 1 1 1v3.77A3 3 0 1 0 18 15z"],
    ["Stars Received", fmt(s.stars), "M12 2l3.09 6.26L22 9.27l-5 4.87L18.18 22 12 18.56 5.82 22 7 14.14 2 9.27l6.91-1.01z"],
  ];
  const rowSvg = rows.map(([label, val, icon], i) => {
    const y = 66 + i * 26.5;
    return `<g>
      <path transform="translate(22 ${y - 12}) scale(0.62)" fill="${C.accent}" d="${icon}"/>
      <text x="44" y="${y}" font-family="${SANS}" font-size="13.2" fill="#E2E5F2">${esc(label)}</text>
      <text x="242" y="${y}" font-family="${SANS}" font-size="13.5" font-weight="700" fill="${C.text}" text-anchor="end">${esc(val)}</text>
    </g>`;
  }).join("\n  ");

  const art = totoroB64
    ? `<ellipse cx="332" cy="172" rx="52" ry="12" fill="#22C55E" opacity="0.16"/>
       <image href="${totoroB64}" x="280" y="54" width="108" height="122" preserveAspectRatio="xMidYMid meet"/>`
    : "";

  return `<svg xmlns="http://www.w3.org/2000/svg" width="${W}" height="${H}" viewBox="0 0 ${W} ${H}" role="img" aria-label="Piyush Mali's GitHub Stats">
  <title>Piyush Mali's GitHub Stats</title>
  <defs>
    <radialGradient id="sglow" cx="82%" cy="68%" r="42%">
      <stop offset="0%" stop-color="#34D399" stop-opacity="0.18"/>
      <stop offset="100%" stop-color="#131522" stop-opacity="0"/>
    </radialGradient>
  </defs>
  <rect width="${W}" height="${H}" fill="${C.bg}"/>
  <rect x="1" y="1" width="${W - 2}" height="${H - 2}" rx="14" fill="${C.card}" stroke="${C.border}" stroke-width="1.4"/>
  <rect x="1" y="1" width="${W - 2}" height="${H - 2}" rx="14" fill="url(#sglow)"/>
  <text x="22" y="34" font-family="${SANS}" font-size="15.5" font-weight="700" fill="${C.accent2}">Piyush Mali's GitHub Stats</text>
  ${rowSvg}
  ${art}
</svg>\n`;
}

function buildLangCard(s) {
  const W = 330, H = 196;
  const maxPct = Math.max(...s.top.map((l) => l.pct), 1);
  const barW = 148;
  const rows = s.top.map((l, i) => {
    const y = 68 + i * 26.5;
    const fillW = Math.max(8, (l.pct / maxPct) * barW);
    return `<g>
      <circle cx="28" cy="${y - 4.5}" r="4.5" fill="${l.color}"/>
      <text x="41" y="${y}" font-family="${SANS}" font-size="13" fill="#E2E5F2">${esc(l.name)}</text>
      <rect x="128" y="${y - 9.5}" width="${barW}" height="9" rx="4.5" fill="#212238"/>
      <rect x="128" y="${y - 9.5}" width="${fillW.toFixed(1)}" height="9" rx="4.5" fill="url(#lgbar)"/>
      <text x="310" y="${y}" font-family="${SANS}" font-size="12.2" fill="#C4C9DF" text-anchor="end">${l.pct.toFixed(0)}%</text>
    </g>`;
  }).join("\n  ");

  return `<svg xmlns="http://www.w3.org/2000/svg" width="${W}" height="${H}" viewBox="0 0 ${W} ${H}" role="img" aria-label="Most Used Languages">
  <title>Most Used Languages</title>
  <defs>
    <linearGradient id="lgbar" x1="0" x2="1">
      <stop offset="0%" stop-color="#C084FC"/>
      <stop offset="100%" stop-color="#7C3AED"/>
    </linearGradient>
  </defs>
  <rect width="${W}" height="${H}" fill="${C.bg}"/>
  <rect x="1" y="1" width="${W - 2}" height="${H - 2}" rx="14" fill="${C.card}" stroke="${C.border}" stroke-width="1.4"/>
  <text x="22" y="34" font-family="${SANS}" font-size="15.5" font-weight="700" fill="${C.accent2}">Most Used Languages</text>
  ${rows}
</svg>\n`;
}

function buildStreakCard(s) {
  const W = 250, H = 196;
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${W}" height="${H}" viewBox="0 0 ${W} ${H}" role="img" aria-label="GitHub Streak: ${s.current} days">
  <title>GitHub Streak: ${s.current} days (longest ${s.longest} days)</title>
  <defs>
    <filter id="glow" x="-40%" y="-40%" width="180%" height="180%">
      <feGaussianBlur stdDeviation="5" result="blur"/>
      <feMerge><feMergeNode in="blur"/><feMergeNode in="SourceGraphic"/></feMerge>
    </filter>
    <linearGradient id="ring" x1="0" x2="1" y1="0" y2="1">
      <stop offset="0%" stop-color="#E879F9"/>
      <stop offset="50%" stop-color="#A855F7"/>
      <stop offset="100%" stop-color="#6366F1"/>
    </linearGradient>
    <clipPath id="sc"><rect x="1" y="1" width="${W - 2}" height="${H - 2}" rx="14"/></clipPath>
    <radialGradient id="clg" cx="50%" cy="62%" r="55%">
      <stop offset="0%" stop-color="#7C3AED" stop-opacity="0.34"/>
      <stop offset="100%" stop-color="#131522" stop-opacity="0"/>
    </radialGradient>
  </defs>
  <style>
    .rp{{animation:rp 3.4s ease-in-out infinite}}
    @keyframes rp{{0%,100%{{opacity:1}}50%{{opacity:.76}}}}
    @media (prefers-reduced-motion: reduce){{*{{animation:none!important}}}}
  </style>
  <rect width="${W}" height="${H}" fill="${C.bg}"/>
  <rect x="1" y="1" width="${W - 2}" height="${H - 2}" rx="14" fill="${C.card}" stroke="${C.border}" stroke-width="1.4"/>
  <g clip-path="url(#sc)">
    <rect width="${W}" height="${H}" fill="url(#clg)"/>
    <!-- Dreamy violet cloud silhouette -->
    <ellipse cx="38" cy="182" rx="68" ry="30" fill="#2E2656" opacity="0.65"/>
    <ellipse cx="128" cy="190" rx="84" ry="26" fill="#3B2D6D" opacity="0.58"/>
    <ellipse cx="218" cy="180" rx="68" ry="32" fill="#2A2250" opacity="0.72"/>
  </g>
  <text x="22" y="34" font-family="${SANS}" font-size="15.5" font-weight="700" fill="${C.accent2}">GitHub Streak</text>
  <g class="rp">
    <circle cx="125" cy="108" r="48" fill="#18172B" stroke="url(#ring)" stroke-width="5" filter="url(#glow)"/>
  </g>
  <circle cx="125" cy="108" r="44" fill="#151526" stroke="#2D2B4A" stroke-width="1"/>
  <text x="125" y="109" text-anchor="middle" font-family="${SANS}" font-size="31" font-weight="800" fill="${C.text}">${esc(s.current)}</text>
  <text x="125" y="128" text-anchor="middle" font-family="${SANS}" font-size="12.5" font-weight="500" fill="#C4C9DF">${s.current === 1 ? "Day" : "Days"}</text>
  <text x="125" y="182" text-anchor="middle" font-family="${SANS}" font-size="11" fill="#A7AECD">Longest: ${esc(s.longest)} days</text>
</svg>\n`;
}

function buildHeatmapCard(s, hillB64) {
  const W = 1000, H = 186;
  const LEVELS = ["#1C1D2E", "#4C1D95", "#6D28D9", "#9333EA", "#C084FC"];
  const cell = 11.5, gap = 3;
  const step = cell + gap;
  const startX = 48, startY = 60;

  // Group days into columns (weeks starting Sunday)
  const weeks = [];
  let cur = [];
  for (const d of s.days) {
    const dt = new Date(`${d.date}T00:00:00Z`);
    const dow = dt.getUTCDay();
    if (cur.length === 0 && dow > 0) {
      for (let k = 0; k < dow; k++) cur.push(null);
    }
    cur.push({ ...d, dow, month: dt.getUTCMonth() });
    if (cur.length === 7) {
      weeks.push(cur);
      cur = [];
    }
  }
  if (cur.length) weeks.push(cur);
  // Keep last 53 weeks at most (fits cleanly left of Totoro hill!)
  const visible = weeks.slice(-53);
  const maxCols = visible.length;

  const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
  let lastMonth = -1;
  const monthLabels = [];
  const rects = [];

  for (let w = 0; w < maxCols; w++) {
    const col = visible[w];
    const firstValid = col.find((c) => c !== null);
    if (firstValid && firstValid.month !== lastMonth) {
      if (w > 0 || maxCols < 53) {
        const mx = startX + w * step;
        if (mx < startX + 51 * step) {
          monthLabels.push(`<text x="${mx.toFixed(1)}" y="${startY - 9}" font-family="${SANS}" font-size="11.5" fill="#A1A7C2">${MONTHS[firstValid.month]}</text>`);
        }
      }
      lastMonth = firstValid.month;
    }
    for (let r = 0; r < 7; r++) {
      const day = col[r];
      if (!day) continue;
      let lvl = day.level ?? null;
      if (lvl === null) {
        const cnt = day.contributionCount;
        lvl = cnt === 0 ? 0 : cnt <= 2 ? 1 : cnt <= 5 ? 2 : cnt <= 10 ? 3 : 4;
      }
      const x = startX + w * step;
      const y = startY + r * step;
      rects.push(`<rect x="${x.toFixed(1)}" y="${y.toFixed(1)}" width="${cell}" height="${cell}" rx="2.5" fill="${LEVELS[Math.min(4, lvl)]}"/>`);
    }
  }

  const art = hillB64
    ? `<image href="${hillB64}" x="806" y="34" width="166" height="164" preserveAspectRatio="xMidYMax meet"/>`
    : "";

  return `<svg xmlns="http://www.w3.org/2000/svg" width="${W}" height="${H}" viewBox="0 0 ${W} ${H}" role="img" aria-label="${fmt(s.contributions)} contributions in the last year">
  <title>${fmt(s.contributions)} contributions in the last year</title>
  <defs>
    <clipPath id="hc"><rect x="1" y="1" width="${W - 2}" height="${H - 2}" rx="14"/></clipPath>
    <radialGradient id="mglow" cx="92%" cy="28%" r="16%">
      <stop offset="0%" stop-color="#FEF3C7" stop-opacity="0.28"/>
      <stop offset="100%" stop-color="#131522" stop-opacity="0"/>
    </radialGradient>
    <radialGradient id="hg" cx="88%" cy="82%" r="28%">
      <stop offset="0%" stop-color="#6D28D9" stop-opacity="0.20"/>
      <stop offset="100%" stop-color="#131522" stop-opacity="0"/>
    </radialGradient>
  </defs>
  <rect width="${W}" height="${H}" fill="${C.bg}"/>
  <rect x="1" y="1" width="${W - 2}" height="${H - 2}" rx="14" fill="${C.card}" stroke="${C.border}" stroke-width="1.4"/>
  <g clip-path="url(#hc)">
    <rect width="${W}" height="${H}" fill="url(#mglow)"/>
    <rect width="${W}" height="${H}" fill="url(#hg)"/>
    <!-- Subtle crescent moon -->
    <circle cx="944" cy="48" r="14" fill="#FEF3C7"/>
    <circle cx="937" cy="44" r="13" fill="#18192A"/>
    ${art}
  </g>
  <text x="20" y="30" font-family="${SANS}" font-size="14.5" font-weight="700" fill="${C.text}">${esc(fmt(s.contributions))} contributions in the last year</text>
  <text x="16" y="${(startY + 1 * step + 9).toFixed(1)}" font-family="${SANS}" font-size="11" fill="#A1A7C2">Mon</text>
  <text x="16" y="${(startY + 3 * step + 9).toFixed(1)}" font-family="${SANS}" font-size="11" fill="#A1A7C2">Wed</text>
  <text x="16" y="${(startY + 5 * step + 9).toFixed(1)}" font-family="${SANS}" font-size="11" fill="#A1A7C2">Fri</text>
  ${monthLabels.join("")}
  ${rects.join("")}
</svg>\n`;
}

async function main() {
  const s = summarize(await fetchData());
  const totoroB64 = loadArtB64("totoro_stats.png");
  const hillB64 = loadArtB64("totoro_hill.png");
  mkdirSync(join(ROOT, "assets"), { recursive: true });
  writeFileSync(join(ROOT, "assets/stats.svg"), buildStatsCard(s, totoroB64));
  writeFileSync(join(ROOT, "assets/languages.svg"), buildLangCard(s));
  writeFileSync(join(ROOT, "assets/streak.svg"), buildStreakCard(s));
  writeFileSync(join(ROOT, "assets/heatmap.svg"), buildHeatmapCard(s, hillB64));
  console.log("Generated all 4 cards:", JSON.stringify({
    repos: s.repos,
    commits: s.commits,
    contributions: s.contributions,
    issues: s.issues,
    prs: s.prs,
    stars: s.stars,
    current: s.current,
    longest: s.longest,
    top: s.top.map((l) => `${l.name} ${l.pct.toFixed(1)}%`),
  }));
}

main().catch((e) => { console.error(e.message); process.exit(1); });
