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
  nameCell.appendChild(link);

  const countCell = document.createElement("td");
  countCell.textContent = entry.checkinCount.toLocaleString();

  row.append(nameCell, countCell);
  return row;
}

async function loadLeaderboard() {
  const status = document.getElementById("leaderboardStatus");

  try {
    // The API returns the entries already sorted by check-in count.
    const data = await fetchEntries("/top");
    if (data.length === 0) {
      status.textContent = "No check-ins yet!";
      return;
    }

    const rows = data.map((entry, i) => createLeaderboardRow(entry, i + 1));
    document.getElementById("leaderboardBody").append(...rows);
    document.getElementById("leaderboardTable").hidden = false;
    status.hidden = true;
  } catch (error) {
    console.error(error);
    status.textContent =
      "Couldn't load the leaderboard. Please try again later.";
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
  }
}

document
  .getElementById("searchForm")
  .addEventListener("submit", searchLeaderboard);

loadLeaderboard();
