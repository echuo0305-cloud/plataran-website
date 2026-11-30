const menuContent = document.querySelector("#full-menu-content");
const categoryNav = document.querySelector("#full-menu-nav");
const searchInput = document.querySelector("#menu-search");
const resultCount = document.querySelector("#menu-result-count");
const emptyState = document.querySelector("#menu-empty-state");
const currency = new Intl.NumberFormat("en-HU", { style: "currency", currency: "HUF", maximumFractionDigits: 0 });
let activeCategory = "all";

document.querySelector("#year").textContent = new Date().getFullYear();

const navToggle = document.querySelector(".menu-toggle");
const primaryNav = document.querySelector("#primary-nav");
navToggle.addEventListener("click", () => {
  const expanded = navToggle.getAttribute("aria-expanded") === "true";
  navToggle.setAttribute("aria-expanded", String(!expanded));
  navToggle.setAttribute("aria-label", expanded ? "Open navigation" : "Close navigation");
  primaryNav.classList.toggle("is-open", !expanded);
});
primaryNav.querySelectorAll("a").forEach(link => link.addEventListener("click", () => {
  navToggle.setAttribute("aria-expanded", "false");
  primaryNav.classList.remove("is-open");
}));

function escapeHtml(value) {
  const node = document.createElement("span");
  node.textContent = value;
  return node.innerHTML;
}

function categoryId(category) {
  return `menu-${category.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "")}`;
}

function updateMenu() {
  const query = searchInput.value.trim().toLocaleLowerCase();
  let visibleCount = 0;

  menuContent.querySelectorAll(".full-menu-category").forEach(section => {
    let categoryCount = 0;
    section.querySelectorAll(".full-menu-item").forEach(card => {
      const matchesCategory = activeCategory === "all" || section.dataset.category === activeCategory;
      const matchesSearch = !query || card.dataset.search.includes(query);
      const visible = matchesCategory && matchesSearch;
      card.hidden = !visible;
      if (visible) categoryCount++;
    });
    section.hidden = categoryCount === 0;
    visibleCount += categoryCount;
  });

  resultCount.textContent = `${visibleCount} ${visibleCount === 1 ? "dish" : "dishes"} to explore`;
  emptyState.hidden = visibleCount > 0;
}

async function loadFullMenu() {
  const response = await fetch("/api/menu");
  if (!response.ok) throw new Error("The full menu could not be loaded.");
  const items = await response.json();
  if (!Array.isArray(items) || items.length === 0) throw new Error("The menu is currently unavailable.");

  document.querySelector("#menu-item-total").textContent = items.length;
  const groups = new Map();
  for (const item of items) {
    if (!groups.has(item.category)) groups.set(item.category, []);
    groups.get(item.category).push(item);
  }
  document.querySelector("#menu-category-total").textContent = groups.size;

  categoryNav.innerHTML = `<button class="menu-filter is-active" type="button" data-category="all" aria-pressed="true">All dishes <span>${items.length}</span></button>`
    + [...groups].map(([category, entries]) =>
      `<button class="menu-filter" type="button" data-category="${escapeHtml(category)}" aria-pressed="false">${escapeHtml(category)} <span>${entries.length}</span></button>`
    ).join("");
  menuContent.innerHTML = [...groups].map(([category, entries], index) => `
    <section class="full-menu-category scroll-reveal" id="${categoryId(category)}" data-category="${escapeHtml(category)}">
      <div class="menu-category-heading">
        <span class="menu-category-index">0${index + 1}</span>
        <div><p class="menu-category-kicker">FROM OUR KITCHEN</p><h2>${escapeHtml(category)}</h2></div>
        <span class="menu-category-count">${entries.length} ${entries.length === 1 ? "dish" : "dishes"}</span>
      </div>
      <div class="menu-category-items">
        ${entries.map(item => {
          return `
            <article class="full-menu-item" data-search="${escapeHtml(`${item.name} ${item.detail ?? ""}`.toLocaleLowerCase())}">
              <div class="menu-item-copy">
                <div class="menu-item-title"><h3>${escapeHtml(item.name)}</h3><span class="full-menu-price">${currency.format(item.price)}</span></div>
                ${item.detail ? `<p>${escapeHtml(item.detail)}</p>` : ""}
                <a class="menu-item-reserve" href="/?menuItem=${encodeURIComponent(item.id)}#reserve">Add to your reservation <span aria-hidden="true">↗</span></a>
              </div>
            </article>`;
        }).join("")}
      </div>
    </section>`).join("");
  categoryNav.addEventListener("click", event => {
    const filter = event.target.closest("button[data-category]");
    if (!filter) return;
    activeCategory = filter.dataset.category;
    categoryNav.querySelectorAll(".menu-filter").forEach(button => {
      const isActive = button === filter;
      button.classList.toggle("is-active", isActive);
      button.setAttribute("aria-pressed", String(isActive));
    });
    updateMenu();
    menuContent.scrollIntoView({ behavior: "smooth", block: "start" });
  });
  searchInput.addEventListener("input", updateMenu);
  updateMenu();
  window.observeScrollReveals?.();
}

loadFullMenu().catch(error => {
  console.error(error);
  categoryNav.textContent = "Menu categories are unavailable.";
  menuContent.innerHTML = `<p class="menu-page-error">${escapeHtml(error.message)} Please try again later.</p>`;
  resultCount.textContent = "The menu could not be loaded.";
});
