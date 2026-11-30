const form = document.querySelector("#booking-form");
const availability = document.querySelector("#availability");
const submitButton = document.querySelector(".submit-booking");
const menuOptions = document.querySelector("#menu-options");

document.querySelector("#year").textContent = new Date().getFullYear();
const navToggle = document.querySelector(".menu-toggle");
navToggle.addEventListener("click", () => {
  const expanded = navToggle.getAttribute("aria-expanded") === "true";
  navToggle.setAttribute("aria-expanded", String(!expanded));
  navToggle.setAttribute("aria-label", expanded ? "Open navigation" : "Close navigation");
  document.querySelector("#primary-nav").classList.toggle("is-open", !expanded);
});
document.querySelectorAll("#primary-nav a").forEach(link => link.addEventListener("click", () => {
  navToggle.setAttribute("aria-expanded", "false");
  document.querySelector("#primary-nav").classList.remove("is-open");
}));

function escapeHtml(value) {
  const node = document.createElement("span");
  node.textContent = value;
  return node.innerHTML;
}

async function loadMenu() {
  const response = await fetch("/api/menu");
  if (!response.ok) throw new Error("The menu could not be loaded.");
  const items = await response.json();
  menuOptions.innerHTML = items.map(item => `<label><input type="checkbox" name="menuItems" value="${escapeHtml(item.id)}"><span>${escapeHtml(item.name)}</span></label>`).join("");
  const requestedMenuItem = new URLSearchParams(window.location.search).get("menuItem");
  if (requestedMenuItem) {
    const selectedOption = [...menuOptions.querySelectorAll('input[name="menuItems"]')]
      .find(input => input.value === requestedMenuItem);
    if (selectedOption) {
      selectedOption.checked = true;
      selectedOption.dispatchEvent(new Event("change", { bubbles: true }));
    }
  }
}

menuOptions.addEventListener("change", event => {
  if (!(event.target instanceof HTMLInputElement) || event.target.name !== "menuItems") return;
  const selected = menuOptions.querySelectorAll('input[name="menuItems"]:checked');
  if (selected.length > 8) event.target.checked = false;
  const atLimit = menuOptions.querySelectorAll('input[name="menuItems"]:checked').length >= 8;
  menuOptions.querySelectorAll('input[name="menuItems"]').forEach(input => {
    input.disabled = atLimit && !input.checked;
  });
});

function timeOptions(select, includeBlank = true) {
  if (includeBlank) select.innerHTML = `<option value="">Choose time</option>`;
  for (let minutes = 12 * 60; minutes <= 21 * 60; minutes += 30) {
    const hour = String(Math.floor(minutes / 60)).padStart(2, "0");
    const minute = String(minutes % 60).padStart(2, "0");
    select.add(new Option(`${hour}:${minute}`, `${hour}:${minute}`));
  }
}

const guestSelect = form.elements.guests;
for (let guestCount = 1; guestCount <= 20; guestCount++) {
  guestSelect.add(new Option(`${guestCount} ${guestCount === 1 ? "guest" : "guests"}`, String(guestCount)));
}
timeOptions(form.elements.startTime);
timeOptions(form.elements.endTime);
const now = new Date();
const localToday = new Date(now.getTime() - now.getTimezoneOffset() * 60_000).toISOString().slice(0, 10);
form.elements.date.min = localToday;

function selectedMenuItems() {
  return [...form.querySelectorAll('input[name="menuItems"]:checked')].map(input => input.value);
}

let availabilityTimer;
async function checkAvailability() {
  clearTimeout(availabilityTimer);
  const { date, guests, startTime, endTime } = form.elements;
  if (!date.value || !guests.value || !startTime.value || !endTime.value) {
    availability.textContent = "Choose a date, time and party size to check availability.";
    availability.removeAttribute("data-state");
    submitButton.disabled = false;
    return;
  }
  availabilityTimer = setTimeout(async () => {
    availability.textContent = "Checking the table…";
    availability.removeAttribute("data-state");
    try {
      const query = new URLSearchParams({ date: date.value, guests: guests.value, startTime: startTime.value, endTime: endTime.value });
      const response = await fetch(`/api/availability?${query}`);
      const result = await response.json();
      if (!response.ok) throw new Error(result.error || "Could not check availability.");
      availability.textContent = result.message;
      availability.dataset.state = result.available ? "available" : "unavailable";
      submitButton.disabled = !result.available;
    } catch (error) {
      availability.textContent = error.message;
      availability.dataset.state = "error";
      submitButton.disabled = true;
    }
  }, 250);
}

["date", "guests", "startTime", "endTime"].forEach(name => form.elements[name].addEventListener("change", checkAvailability));
form.addEventListener("submit", async event => {
  event.preventDefault();
  if (!form.reportValidity()) return;
  let saved = false;
  submitButton.disabled = true;
  submitButton.textContent = "Sending your request…";
  availability.removeAttribute("data-state");
  try {
    const body = Object.fromEntries(new FormData(form));
    body.guests = Number(body.guests);
    body.menuItems = selectedMenuItems();
    const response = await fetch("/api/reservations", {
      method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body)
    });
    const result = await response.json();
    if (!response.ok) throw new Error(result.error || "Your request could not be sent.");
    saved = true;
    availability.textContent = result.message;
    availability.dataset.state = result.emailSent ? "available" : "error";
    if (!result.emailSent) availability.textContent += " Call +36 1 226 4362.";
    form.reset();
    availability.removeAttribute("data-state");
    availability.textContent = result.message + (result.emailSent ? "" : " Call +36 1 226 4362.");
    availability.dataset.state = result.emailSent ? "available" : "error";
  } catch (error) {
    availability.textContent = error.message;
    availability.dataset.state = "error";
  } finally {
    submitButton.disabled = false;
    submitButton.innerHTML = 'Request this table <span aria-hidden="true">↗</span>';
    if (!saved) checkAvailability();
  }
});

loadMenu().catch(error => {
  menuOptions.innerHTML = `<p>${escapeHtml(error.message)} Please call us to discuss menu favourites.</p>`;
});
