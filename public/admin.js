const loginPanel = document.querySelector("#login-panel");
const dashboard = document.querySelector("#dashboard");
const loginError = document.querySelector("#login-error");
const dashboardError = document.querySelector("#dashboard-error");
const reservationsList = document.querySelector("#reservations-list");
const tableList = document.querySelector("#tables-list");
const tableMessage = document.querySelector("#table-message");

async function api(url, options = {}) {
  const response = await fetch(url, {
    ...options,
    headers: { ...(options.body ? { "Content-Type": "application/json" } : {}), ...options.headers }
  });
  const result = response.status === 204 ? {} : await response.json();
  if (!response.ok) throw new Error(result.error || "The request failed.");
  return result;
}

function setAuthenticated(authenticated) {
  loginPanel.hidden = authenticated;
  dashboard.hidden = !authenticated;
  if (authenticated) refreshDashboard().catch(error => { dashboardError.textContent = error.message; });
}

async function checkSession() {
  try {
    const result = await api("/api/admin/session");
    setAuthenticated(result.authenticated);
  } catch {
    loginError.textContent = "Could not connect to the staff dashboard. Please reload.";
  }
}

document.querySelector("#login-form").addEventListener("submit", async event => {
  event.preventDefault();
  const loginForm = event.currentTarget;
  loginError.textContent = "";
  const submit = loginForm.querySelector("button");
  submit.disabled = true;
  try {
    const body = Object.fromEntries(new FormData(loginForm));
    await api("/api/admin/login", { method: "POST", body: JSON.stringify(body) });
    loginForm.reset();
    setAuthenticated(true);
  } catch (error) {
    loginError.textContent = error.message;
  } finally {
    submit.disabled = false;
  }
});

document.querySelector("#logout").addEventListener("click", async () => {
  try {
    await api("/api/admin/logout", { method: "POST" });
    setAuthenticated(false);
  } catch (error) {
    dashboardError.textContent = error.message;
  }
});

function renderTables(tables) {
  tableList.innerHTML = "";
  document.querySelector("#tables-empty").hidden = tables.length > 0;
  for (const table of tables) addTableRow(table.id, table.seats);
}

function addTableRow(id = "", seats = 2) {
  const row = document.createElement("div");
  row.className = "table-row";
  row.dataset.id = id;
  row.innerHTML = `<label class="field">Table <span class="table-number"></span><input class="table-name" disabled></label>
    <label class="field">Seats<input class="table-seats" type="number" min="1" max="20" value="${Number(seats)}" required></label>
    <button class="remove-table" type="button" aria-label="Remove table">×</button>`;
  row.querySelector(".table-number").textContent = id ? `#${id}` : "new";
  row.querySelector(".table-name").value = id ? `Table ${id}` : "New table";
  row.querySelector(".remove-table").addEventListener("click", () => row.remove());
  tableList.append(row);
  document.querySelector("#tables-empty").hidden = true;
}

document.querySelector("#add-table").addEventListener("click", () => addTableRow());
document.querySelector("#save-tables").addEventListener("click", async event => {
  tableMessage.textContent = "";
  const button = event.currentTarget;
  button.disabled = true;
  try {
    const tables = [...tableList.querySelectorAll(".table-row")].map(row => ({
      id: row.dataset.id ? Number(row.dataset.id) : null,
      seats: Number(row.querySelector(".table-seats").value)
    }));
    renderTables(await api("/api/admin/tables", { method: "PUT", body: JSON.stringify({ tables }) }));
    tableMessage.textContent = "Table setup saved.";
    refreshAvailabilityMessage();
  } catch (error) {
    tableMessage.textContent = error.message;
    tableMessage.style.color = "#a94332";
  } finally {
    button.disabled = false;
  }
});

async function refreshAvailabilityMessage() {
  try {
    const tables = await api("/api/admin/tables");
    if (!tables.length) tableMessage.textContent = "Add at least one table to accept online reservations.";
  } catch (error) {
    dashboardError.textContent = error.message;
  }
}

function escapeHtml(value) {
  return String(value).replace(/[&<>"']/g, char => ({
    "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;"
  })[char]);
}

function formatDate(value) {
  const [year, month, day] = value.split("-").map(Number);
  return new Intl.DateTimeFormat("en", { weekday: "short", day: "numeric", month: "short", year: "numeric" })
    .format(new Date(year, month - 1, day));
}

async function loadReservations() {
  const status = document.querySelector("#reservation-filter").value;
  const reservations = await api(`/api/admin/reservations?status=${encodeURIComponent(status)}`);
  if (!reservations.length) {
    reservationsList.innerHTML = `<p class="empty-note">No ${status === "all" ? "" : `${escapeHtml(status)} `}requests yet.</p>`;
    return;
  }
  reservationsList.innerHTML = reservations.map(item => {
    const menuItems = item.menu_items.length ? `<p><b>Menu preferences:</b> ${item.menu_items.map(escapeHtml).join(", ")}</p>` : "";
    const note = item.notes ? `<p><b>Guest note:</b> ${escapeHtml(item.notes)}</p>` : "";
    const actions = item.status === "pending"
      ? `<button data-action="confirmed" data-id="${escapeHtml(item.id)}">Confirm</button><button data-action="rejected" data-id="${escapeHtml(item.id)}">Decline</button>`
      : item.status === "confirmed" ? `<button data-action="cancelled" data-id="${escapeHtml(item.id)}">Cancel booking</button>` : "";
    return `<article class="reservation-row">
      <div class="reservation-info"><h3>${escapeHtml(item.name)}</h3>
        <p><b>${escapeHtml(formatDate(item.date))} · ${escapeHtml(item.start_time)}–${escapeHtml(item.end_time)}</b> · ${item.guests} guest${item.guests === 1 ? "" : "s"} · Table ${item.table_id}</p>
        <p><a href="tel:${escapeHtml(item.phone)}">${escapeHtml(item.phone)}</a> · <a href="mailto:${escapeHtml(item.email)}">${escapeHtml(item.email)}</a></p>
        ${menuItems}${note}</div>
      <div class="reservation-meta"><span class="status-pill" data-status="${escapeHtml(item.status)}">${escapeHtml(item.status)}</span><div class="reservation-actions">${actions}</div></div>
    </article>`;
  }).join("");
}

async function refreshDashboard() {
  dashboardError.textContent = "";
  const [tables] = await Promise.all([api("/api/admin/tables"), loadReservations()]);
  renderTables(tables);
  await refreshAvailabilityMessage();
}

document.querySelector("#reservation-filter").addEventListener("change", () => loadReservations().catch(error => {
  dashboardError.textContent = error.message;
}));
reservationsList.addEventListener("click", async event => {
  const button = event.target.closest("button[data-action]");
  if (!button) return;
  button.disabled = true;
  dashboardError.textContent = "";
  try {
    await api(`/api/admin/reservations/${encodeURIComponent(button.dataset.id)}`, {
      method: "PATCH", body: JSON.stringify({ status: button.dataset.action })
    });
    await loadReservations();
  } catch (error) {
    dashboardError.textContent = error.message;
    button.disabled = false;
  }
});

checkSession();
