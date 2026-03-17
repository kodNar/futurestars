import express from "express";
import * as cheerio from "cheerio";

const app = express();
const PORT = process.env.PORT || 3000;
const BASE_URL = "https://www.friidrottsstatistik.se";

app.use(express.static("public"));

// Helper: fetch with Swedish user-agent
async function fetchPage(url) {
  const { default: fetch } = await import("node-fetch");
  const res = await fetch(url, {
    headers: {
      "User-Agent":
        "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 Chrome/120 Safari/537.36",
      Accept: "text/html,application/xhtml+xml",
      "Accept-Language": "sv-SE,sv;q=0.9",
    },
  });
  if (!res.ok) throw new Error(`HTTP ${res.status} for ${url}`);
  return res.text();
}

// GET /api/athletes — main ranking list
// Query params: season, ag, district
app.get("/api/athletes", async (req, res) => {
  const { season = "2025", ag = "", district = "" } = req.query;
  const params = new URLSearchParams({ season, ag, district, lang: "swe" });
  const url = `${BASE_URL}/futurestars.php?${params}`;

  try {
    const html = await fetchPage(url);
    const $ = cheerio.load(html);
    const athletes = [];

    // Only process rows that have a data-name attribute (athlete rows, not detail rows)
    $("#data-table tbody tr[data-name]").each((_, row) => {
      const cells = $(row).find("td");
      if (cells.length < 8) return;

      const nameCell = cells.eq(1);
      const nameLink = nameCell.find(".name-link");
      const name = nameLink.text().trim() || nameCell.text().trim();
      // data-sub looks like: /swe/futurestars/2025/athletes/men/419294/hammarby_if
      const dataSub = nameLink.attr("data-sub") || "";

      // Club is in a d-none d-lg-block div inside the 3rd td
      const club = cells.eq(2).find("div").text().trim() || cells.eq(2).text().trim();

      athletes.push({
        rank: cells.eq(0).text().trim(),
        name,
        athleteId: dataSub || null,
        club,
        ageClass: cells.eq(3).text().trim(),
        points: cells.eq(4).text().trim(),
        stars: cells.eq(5).text().trim(),
        events: cells.eq(6).text().trim(),
        pts4: cells.eq(7).text().trim(),
        pts3: cells.eq(8).text().trim(),
        pts2: cells.eq(9).text().trim(),
        pts1: cells.eq(10).text().trim(),
      });
    });

    // Extract available filter options from the page
    const seasons = [];
    $("select[name='season'] option, select option").each((_, el) => {
      const val = $(el).val();
      const text = $(el).text().trim();
      if (val && /^\d{4}$/.test(val)) seasons.push({ value: val, label: text });
    });

    res.json({ season, ag, district, count: athletes.length, athletes });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// GET /api/athlete — individual athlete results
// Query param: path (the data-sub value, e.g. /swe/futurestars/2025/athletes/men/419294/hammarby_if)
app.get("/api/athlete", async (req, res) => {
  const { path: athletePath } = req.query;
  if (!athletePath) return res.status(400).json({ error: "Missing path param" });

  const url = `${BASE_URL}/futurestarsres.php?url=${encodeURIComponent(athletePath)}`;

  try {
    const html = await fetchPage(url);
    const $ = cheerio.load(html);
    const events = [];

    $("table tr").each((_, row) => {
      const cells = $(row).find("td");
      if (cells.length < 3) return;

      const event = cells.eq(0).text().trim();
      const result = cells.eq(1).text().trim();
      const points = cells.eq(2).text().trim();

      if (!event) return;

      // Thresholds with color hints: text-danger = not achieved, text-success = achieved
      const threshold4 = cells.eq(3);
      const threshold3 = cells.eq(4);
      const threshold2 = cells.eq(5);

      events.push({
        event,
        result: result || null,
        points,
        achieved: points !== "-" && points !== "",
        thresholds: {
          "4p": threshold4.text().trim(),
          "3p": threshold3.text().trim(),
          "2p": threshold2.text().trim(),
        },
      });
    });

    res.json({ path: athletePath, events });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// GET /api/klubbkampen — club competition ranking
// Fetches all age groups, aggregates by club, scores by top-5 average
app.get("/api/klubbkampen", async (req, res) => {
  const { season = "2025", district = "" } = req.query;

  // All age groups we want to aggregate across
  const ageGroups = ["P17","F17","P16","F16","P15","F15","P14","F14","P13","F13","P12","F12"];

  try {
    // Fetch all age groups in parallel
    const pages = await Promise.all(
      ageGroups.map(ag => {
        const params = new URLSearchParams({ season, ag, district, lang: "swe" });
        return fetchPage(`${BASE_URL}/futurestars.php?${params}`);
      })
    );

    // Parse all athletes across all age groups
    const allAthletes = [];
    for (let i = 0; i < pages.length; i++) {
      const $ = cheerio.load(pages[i]);
      $("#data-table tbody tr[data-name]").each((_, row) => {
        const cells = $(row).find("td");
        if (cells.length < 8) return;
        const nameCell = cells.eq(1);
        const nameLink = nameCell.find(".name-link");
        const name = nameLink.text().trim();
        const club = cells.eq(2).find("div").text().trim() || cells.eq(2).text().trim();
        const pts = parseInt(cells.eq(4).text().trim(), 10) || 0;
        const ageClass = cells.eq(3).text().trim();
        if (!club || !name) return;
        allAthletes.push({ name, club, ageClass, points: pts });
      });
    }

    // Group by club
    const clubMap = new Map();
    for (const a of allAthletes) {
      if (!clubMap.has(a.club)) clubMap.set(a.club, []);
      clubMap.get(a.club).push(a);
    }

    // Score each club
    // System: average points of the club's top-5 athletes
    // This way a small club with 2 great athletes can beat a large club with many average athletes
    const TOP_N = 5;
    const clubs = [];
    for (const [club, athletes] of clubMap) {
      const sorted = athletes.slice().sort((a, b) => b.points - a.points);
      const top = sorted.slice(0, TOP_N);
      const topAvg = top.reduce((s, a) => s + a.points, 0) / top.length;
      const totalPoints = athletes.reduce((s, a) => s + a.points, 0);
      const ageClasses = [...new Set(athletes.map(a => a.ageClass))].sort();

      clubs.push({
        club,
        athletes: athletes.length,
        totalPoints,
        topAthletes: top.map(a => ({ name: a.name, ageClass: a.ageClass, points: a.points })),
        score: Math.round(topAvg * 10) / 10,   // 1 decimal
        ageClasses,
      });
    }

    // Minimum 2 athletes to qualify (prevents single-athlete clubs dominating)
    const qualified = clubs.filter(c => c.athletes >= 2);
    clubs.length = 0;
    clubs.push(...qualified);

    // Sort by score desc, break ties by total points
    clubs.sort((a, b) => b.score - a.score || b.totalPoints - a.totalPoints);

    // Add rank
    clubs.forEach((c, i) => { c.rank = i + 1; });

    res.json({ season, district, clubCount: clubs.length, topN: TOP_N, clubs });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// GET /api/filters — returns all available filter options
app.get("/api/filters", (req, res) => {
  res.json({
    seasons: [
      { value: "2026", label: "2026" },
      { value: "2025", label: "2025" },
      { value: "2024", label: "2024" },
      { value: "2023", label: "2023" },
    ],
    ageGroups: [
      { value: "", label: "Alla åldersklasser" },
      { value: "P17", label: "P17" },
      { value: "F17", label: "F17" },
      { value: "P16", label: "P16" },
      { value: "F16", label: "F16" },
      { value: "P15", label: "P15" },
      { value: "F15", label: "F15" },
      { value: "P14", label: "P14" },
      { value: "F14", label: "F14" },
      { value: "P13", label: "P13" },
      { value: "F13", label: "F13" },
      { value: "P12", label: "P12" },
      { value: "F12", label: "F12" },
    ],
    districts: [
      { value: "", label: "Hela Sverige" },
      { value: "norra-norrland", label: "Norra Norrland" },
      { value: "sodra-norrland", label: "Södra Norrland" },
      { value: "mittsvenska", label: "Mittsvenska" },
      { value: "sodra-svealand", label: "Södra Svealand" },
      { value: "gotland-stockholm", label: "Gotland-Stockholm" },
      { value: "vastsvenska", label: "Västsvenska" },
      { value: "ostsvenska", label: "Östsvenska" },
      { value: "goteborg", label: "Göteborg" },
      { value: "skane", label: "Skåne" },
    ],
  });
});

app.listen(PORT, () => {
  console.log(`FutureStars running at http://localhost:${PORT}`);
});
