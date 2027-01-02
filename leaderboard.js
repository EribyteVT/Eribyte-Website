const CHECKIN_URL = "https://crud-stage.eri.bot/checkin";

async function fetchEntries(path) {
  const response = await fetch(CHECKIN_URL + path);
  if (!response.ok) {
    throw new Error(`Request for ${path} failed: ${response.status}`);
  }
  const { data } = await response.json();
  return data;
}

// Search results don't include a rank, so the rank cell is only added if given.
function createLeaderboardRow(entry, rank) {
  const row = document.createElement("tr");

  if (rank !== undefined) {
    const rankCell = document.createElement("td");
    rankCell.textContent = rank;
    row.append(rankCell);
  }

  // Names come from users, so only ever set them as text, never as HTML.
  const nameCell = document.createElement("td");
  const link = document.createElement("a");
  link.href = "https://www.twitch.tv/" + encodeURIComponent(entry.login);
  link.target = "_blank";
  link.rel = "noopener";
  link.textContent = entry.displayName || entry.login;
  link.title = link.textContent;
  // Lets the main page shrink long names to fit on one line.
  link.style.setProperty("--name-length", link.textContent.length);
  nameCell.appendChild(link);

  const countCell = document.createElement("td");
  countCell.textContent = entry.checkinCount.toLocaleString();

  row.append(nameCell, countCell);
  return row;
}

// On the main page the leaderboard has its own column, which gets filled with as
// many rows as fit on the screen. There's no column on narrow screens.
const sideColumn = document.querySelector(".sideLeaderboard");
const hasSideColumn = window.matchMedia("(min-width: 1280px)");
const DEFAULT_ROWS = 10;
const MAX_ROWS = 50;

function fitRows() {
  if (!sideColumn) {
    return;
  }
  const rows = [...document.getElementById("leaderboardBody").rows];
  rows.forEach((row, i) => {
    row.hidden = !hasSideColumn.matches && i >= DEFAULT_ROWS;
  });
  // The column fills the screen under the banner, and only grows if the rows don't fit.
  if (hasSideColumn.matches) {
    const banner = document.querySelector(".censusBanner");
    const available = window.innerHeight - (banner ? banner.offsetHeight : 0);
    // Heights are rounded, so allow a pixel of difference.
    while (rows.length > 1 && sideColumn.offsetHeight > available + 1) {
      rows.pop().hidden = true;
    }
  }
}

async function loadLeaderboard() {
  const status = document.getElementById("leaderboardStatus");

  try {
    // The API returns the entries already sorted by check-in count.
    const data = await fetchEntries(
      "/top?limit=" + (sideColumn ? MAX_ROWS : DEFAULT_ROWS)
    );
    if (data.length === 0) {
      status.textContent = "No check-ins yet!";
      return;
    }

    const rows = data.map((entry, i) => createLeaderboardRow(entry, i + 1));
    document.getElementById("leaderboardBody").append(...rows);
    document.getElementById("leaderboardTable").hidden = false;
    status.hidden = true;
    fitRows();
  } catch (error) {
    console.error(error);
    status.textContent =
      "Couldn't load the leaderboard. Please try again later.";
  }
}

// Bytes from everyone, not just the users shown.
async function loadTotal() {
  const total = document.getElementById("leaderboardTotal");
  if (!total) {
    return;
  }

  try {
    const bytes = await fetchEntries("/total");
    if (typeof bytes !== "number") {
      throw new Error("The total is missing");
    }
    total.textContent = `${bytes.toLocaleString()} total bytes`;
    total.hidden = false;
    fitRows();
  } catch (error) {
    // The leaderboard still works without it, so just leave it hidden.
    console.error(error);
  }
}

async function searchLeaderboard(event) {
  event.preventDefault();

  const login = document.getElementById("searchInput").value.trim();
  const button = document.getElementById("searchButton");
  const status = document.getElementById("searchStatus");
  const table = document.getElementById("searchTable");

  // Also stops Enter from submitting again, so searches can't overlap.
  button.disabled = true;
  table.hidden = true;
  status.hidden = false;
  status.textContent = "Searching...";

  try {
    // Fuzzy search: show everything returned, in the API's order.
    const data = await fetchEntries("/search/" + encodeURIComponent(login));
    // The search was cleared while waiting.
    if (document.getElementById("searchInput").value.trim() === "") {
      clearSearch();
      return;
    }
    if (data.length === 0) {
      status.textContent = `No users found for "${login}".`;
      return;
    }

    const rows = data.map((entry) => createLeaderboardRow(entry));
    document.getElementById("searchBody").replaceChildren(...rows);
    table.hidden = false;
    status.hidden = true;
  } catch (error) {
    console.error(error);
    status.textContent = "Couldn't search right now. Please try again later.";
  } finally {
    button.disabled = false;
    fitRows();
  }
}

function clearSearch() {
  document.getElementById("searchTable").hidden = true;
  document.getElementById("searchStatus").textContent = "";
  fitRows();
}

document
  .getElementById("searchForm")
  .addEventListener("submit", searchLeaderboard);
document.getElementById("searchInput").addEventListener("input", (event) => {
  if (event.target.value === "") {
    clearSearch();
  }
});
window.addEventListener("resize", fitRows);

loadLeaderboard();
loadTotal();
