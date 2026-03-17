const seasonEl = document.getElementById("season");
const ageGroupEl = document.getElementById("ageGroup");
const districtEl = document.getElementById("district");
const searchEl = document.getElementById("search");
const tbody = document.getElementById("results-body");
const statusEl = document.getElementById("status");

let allRows = [];
let debounceTimer;

// Load filters then initial data
async function init() {
  const filters = await fetch("/api/filters").then((r) => r.json());

  populate(seasonEl, filters.seasons);
  populate(ageGroupEl, filters.ageGroups);
  populate(districtEl, filters.districts);

  seasonEl.addEventListener("change", loadAthletes);
  ageGroupEl.addEventListener("change", loadAthletes);
  districtEl.addEventListener("change", loadAthletes);
  searchEl.addEventListener("input", () => {
    clearTimeout(debounceTimer);
    debounceTimer = setTimeout(filterRows, 150);
  });

  loadAthletes();
}

function populate(select, options) {
  select.innerHTML = options
    .map((o) => `<option value="${o.value}">${o.label}</option>`)
    .join("");
}

async function loadAthletes() {
  tbody.innerHTML = `<tr><td colspan="11" class="loading">Laddar...</td></tr>`;
  statusEl.textContent = "";
  searchEl.value = "";

  const params = new URLSearchParams({
    season: seasonEl.value,
    ag: ageGroupEl.value,
    district: districtEl.value,
  });

  try {
    const data = await fetch(`/api/athletes?${params}`).then((r) => r.json());

    if (data.error) throw new Error(data.error);

    allRows = data.athletes;
    renderTable(allRows);
    statusEl.textContent = `${allRows.length} atleter hittades`;
  } catch (err) {
    tbody.innerHTML = `<tr><td colspan="11" class="empty">Fel: ${err.message}</td></tr>`;
    statusEl.textContent = "";
  }
}

function renderTable(athletes) {
  if (!athletes.length) {
    tbody.innerHTML = `<tr><td colspan="11" class="empty">Inga resultat hittades</td></tr>`;
    return;
  }

  tbody.innerHTML = athletes
    .map((a) => {
      const rankClass =
        a.rank === "1"
          ? "rank-1"
          : a.rank === "2"
          ? "rank-2"
          : a.rank === "3"
          ? "rank-3"
          : "";
      const stars = renderStars(a.stars);
      const idAttr = a.athleteId ? `data-id="${a.athleteId}"` : "";

      return `<tr ${idAttr} onclick="openAthlete(this)">
        <td class="${rankClass}">${a.rank}</td>
        <td>${escHtml(a.name)}</td>
        <td>${escHtml(a.club)}</td>
        <td>${escHtml(a.ageClass)}</td>
        <td>${escHtml(a.points)}</td>
        <td class="stars">${stars}</td>
        <td>${escHtml(a.events)}</td>
        <td>${escHtml(a.pts4)}</td>
        <td>${escHtml(a.pts3)}</td>
        <td>${escHtml(a.pts2)}</td>
        <td>${escHtml(a.pts1)}</td>
      </tr>`;
    })
    .join("");
}

function renderStars(val) {
  const n = parseInt(val, 10);
  if (!n || isNaN(n)) return val || "-";
  return "★".repeat(Math.min(n, 5)) + "☆".repeat(Math.max(0, 5 - n));
}

function filterRows() {
  const q = searchEl.value.toLowerCase().trim();
  const filtered = q
    ? allRows.filter(
        (a) =>
          a.name.toLowerCase().includes(q) ||
          a.club.toLowerCase().includes(q) ||
          a.ageClass.toLowerCase().includes(q)
      )
    : allRows;

  renderTable(filtered);
  statusEl.textContent = q
    ? `${filtered.length} av ${allRows.length} atleter visas`
    : `${allRows.length} atleter hittades`;
}

async function openAthlete(row) {
  const athletePath = row.dataset.id;
  if (!athletePath) return;

  const name = row.cells[1].textContent.trim();
  const club = row.cells[2].textContent.trim();
  document.getElementById("modal-name").textContent = `${name} — ${club}`;
  document.getElementById("modal-content").innerHTML =
    `<p class="modal-loading">Laddar resultat...</p>`;
  document.getElementById("modal").classList.remove("hidden");

  try {
    const data = await fetch(
      `/api/athlete?path=${encodeURIComponent(athletePath)}`
    ).then((r) => r.json());

    if (data.error) throw new Error(data.error);

    const achieved = data.events.filter((e) => e.achieved);
    const notAchieved = data.events.filter((e) => !e.achieved);

    document.getElementById("modal-content").innerHTML = `
      <p class="modal-summary">${achieved.length} grenar poängsatta</p>
      <table class="modal-table">
        <thead>
          <tr>
            <th>Gren</th>
            <th>Bästa resultat</th>
            <th>Poäng</th>
            <th>Kräver 4p</th>
            <th>Kräver 3p</th>
            <th>Kräver 2p</th>
          </tr>
        </thead>
        <tbody>
          ${data.events
            .map(
              (e) =>
                `<tr class="${e.achieved ? "row-achieved" : "row-not-achieved"}">
              <td>${escHtml(e.event)}</td>
              <td class="result-cell">${escHtml(e.result || "—")}</td>
              <td class="${e.achieved ? "pts-achieved" : "pts-none"}">${escHtml(e.points)}</td>
              <td>${escHtml(e.thresholds["4p"])}</td>
              <td>${escHtml(e.thresholds["3p"])}</td>
              <td>${escHtml(e.thresholds["2p"])}</td>
            </tr>`
            )
            .join("")}
        </tbody>
      </table>`;
  } catch (err) {
    document.getElementById("modal-content").innerHTML =
      `<p class="modal-loading">Fel: ${err.message}</p>`;
  }
}

function closeModal() {
  document.getElementById("modal").classList.add("hidden");
}

// Close modal on backdrop click
document.getElementById("modal").addEventListener("click", (e) => {
  if (e.target === e.currentTarget) closeModal();
});

// Close modal on Escape
document.addEventListener("keydown", (e) => {
  if (e.key === "Escape") closeModal();
});

function escHtml(str) {
  return (str || "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;");
}

init();
