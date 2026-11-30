const siteHeader = document.querySelector(".site-header");
const scrollProgress = document.querySelector(".scroll-progress span");
const scrollTopButton = document.querySelector(".scroll-top");
const revealSelector = ".welcome-photo, .welcome-copy, .reserve-intro, .booking-card, .visit-heading, .visit-card, .full-menu-category, .scroll-reveal";
let scrollUpdatePending = false;
let revealObserver;

function observeScrollReveals() {
  const elements = document.querySelectorAll(revealSelector);
  if (!("IntersectionObserver" in window)) {
    elements.forEach(element => element.classList.add("is-visible"));
    return;
  }
  if (!revealObserver) {
    revealObserver = new IntersectionObserver(entries => {
      entries.forEach(entry => {
        if (!entry.isIntersecting) return;
        entry.target.classList.add("is-visible");
        revealObserver.unobserve(entry.target);
      });
    }, { threshold: 0.12, rootMargin: "0px 0px -24px 0px" });
  }
  elements.forEach(element => {
    if (!element.classList.contains("is-visible")) {
      element.classList.add("scroll-reveal");
      revealObserver.observe(element);
    }
  });
}

function updateScrollState() {
  scrollUpdatePending = false;
  const scrollableHeight = document.documentElement.scrollHeight - window.innerHeight;
  const progress = scrollableHeight > 0 ? Math.min(window.scrollY / scrollableHeight, 1) * 100 : 0;
  scrollProgress.style.width = `${progress}%`;
  siteHeader.classList.toggle("is-scrolled", window.scrollY > 12);
  scrollTopButton.classList.toggle("is-visible", window.scrollY > 500);
}

function scheduleScrollUpdate() {
  if (scrollUpdatePending) return;
  scrollUpdatePending = true;
  window.requestAnimationFrame(updateScrollState);
}

window.observeScrollReveals = observeScrollReveals;
document.body.classList.add("has-scroll-reveal");
observeScrollReveals();
updateScrollState();

window.addEventListener("scroll", scheduleScrollUpdate, { passive: true });
window.addEventListener("resize", scheduleScrollUpdate);
scrollTopButton.addEventListener("click", () => {
  const reducedMotion = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
  window.scrollTo({ top: 0, behavior: reducedMotion ? "instant" : "smooth" });
});
