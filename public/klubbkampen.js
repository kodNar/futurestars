const seasonEl   = document.getElementById("season");
const districtEl = document.getElementById("district");
const searchEl   = document.getElementById("search");
const tbody      = document.getElementById("results-body");
const statusEl   = document.getElementById("status");

let allClubs = [];
let debounce;

async function init() {
  const filters = await fetch("/api/filters").then(r => r.json());

  // Only season + district (no age group — we aggregate all)
  populate(seasonEl, filters.seasons);
  populate(districtEl, filters.districts);

  seasonEl.addEventListener("change", load);
  districtEl.addEventListener("change", load);
  searchEl.addEventListener("input", () => {
    clearTimeout(debounce);
    debounce = setTimeout(render, 150);
  });

  load();
}

function populate(select, options) {
  select.innerHTML = options.map(o => `<option value="${o.value}">${o.label}</option>`).join("");
}

async function load() {
  tbody.innerHTML = `<tr><td colspan="6" class="loading">Laddar — hämtar alla åldersklasser...</td></tr>`;
  statusEl.textContent = "";
  searchEl.value = "";

  const params = new URLSearchParams({ season: seasonEl.value, district: districtEl.value });

  try {
    const data = await fetch(`/api/klubbkampen?${params}`).then(r => r.json());
    if (data.error) throw new Error(data.error);
    allClubs = data.clubs;
    statusEl.textContent = `${allClubs.length} föreningar · Topp-${data.topN} snitt · ${data.season}`;
    render();
  } catch (err) {
    tbody.innerHTML = `<tr><td colspan="6" class="empty">Fel: ${err.message}</td></tr>`;
  }
}

function render() {
  const q = searchEl.value.toLowerCase().trim();
  const clubs = q ? allClubs.filter(c => c.club.toLowerCase().includes(q)) : allClubs;

  if (!clubs.length) {
    tbody.innerHTML = `<tr><td colspan="6" class="empty">Inga föreningar hittades</td></tr>`;
    return;
  }

  tbody.innerHTML = clubs.map((c, i) => {
    const rankClass = c.rank === 1 ? "rank-1" : c.rank === 2 ? "rank-2" : c.rank === 3 ? "rank-3" : "";
    const sizeBadge = sizeBadgeHtml(c.athletes);
    const classes   = c.ageClasses.slice(0, 4).join(", ") + (c.ageClasses.length > 4 ? "…" : "");

    return `
      <tr class="athlete-row" data-idx="${i}" onclick="toggle(this, ${i})">
        <td class="${rankClass}">${c.rank}</td>
        <td class="club-name">${esc(c.club)}${sizeBadge}</td>
        <td>${c.athletes}</td>
        <td class="score-cell">${c.score.toFixed(1)}</td>
        <td>${c.totalPoints}</td>
        <td style="color:var(--muted);font-size:12px">${esc(classes)}</td>
      </tr>
      <tr class="details-row" id="details-${i}">
        <td colspan="6">
          <div class="top-athletes">
            ${c.topAthletes.map(a =>
              `<span class="athlete-pill">
                ${esc(a.name)}
                <span class="pill-class">${esc(a.ageClass)}</span>
                <span class="pill-pts">${a.points}p</span>
              </span>`
            ).join("")}
          </div>
        </td>
      </tr>`;
  }).join("");

  if (q) statusEl.textContent = `${clubs.length} av ${allClubs.length} föreningar visas`;
}

function toggle(row, idx) {
  const details = document.getElementById(`details-${idx}`);
  const isOpen  = details.classList.contains("open");
  // close all
  document.querySelectorAll(".details-row.open").forEach(r => r.classList.remove("open"));
  document.querySelectorAll(".athlete-row.expanded").forEach(r => r.classList.remove("expanded"));
  if (!isOpen) {
    details.classList.add("open");
    row.classList.add("expanded");
  }
}

function sizeBadgeHtml(n) {
  if (n <= 5)  return `<span class="size-badge size-s">Liten</span>`;
  if (n <= 15) return `<span class="size-badge size-m">Medel</span>`;
  return             `<span class="size-badge size-l">Stor</span>`;
}

function esc(s) {
  return (s || "").replace(/&/g,"&amp;").replace(/</g,"&lt;").replace(/>/g,"&gt;");
}

init();
