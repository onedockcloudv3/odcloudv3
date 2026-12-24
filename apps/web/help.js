/* Help Center FAQ interactions. Kept in an external asset so the page's script-src 'self' CSP permits it. */
(() => {
  "use strict";

  const search = document.getElementById("help-search");
  const meta = document.getElementById("help-search-meta");
  const empty = document.getElementById("help-empty");
  const content = document.getElementById("help-faq-content");
  if (!search || !meta || !empty || !content) return;

  const categories = [...content.querySelectorAll(".help-category")];
  const groups = [...content.querySelectorAll(".help-group")];
  const faqs = [...content.querySelectorAll(".help-faq")];

  function setFaqOpen(faq, open) {
    const button = faq.querySelector(".help-question");
    const answer = faq.querySelector(".help-answer");
    if (!button || !answer) return;
    faq.dataset.open = String(open);
    button.setAttribute("aria-expanded", String(open));
    answer.hidden = !open;
    answer.style.display = open ? "block" : "none";
  }

  content.addEventListener("click", event => {
    const button = event.target.closest(".help-question");
    if (!button || !content.contains(button)) return;
    const faq = button.closest(".help-faq");
    if (!faq) return;
    const willOpen = button.getAttribute("aria-expanded") !== "true";
    if (willOpen) faqs.forEach(item => setFaqOpen(item, false));
    setFaqOpen(faq, willOpen);
  });

  function filterFaqs() {
    const term = search.value.trim().toLocaleLowerCase();
    let visibleCount = 0;
    categories.forEach(category => {
      const items = [...category.querySelectorAll(".help-faq")];
      let categoryCount = 0;
      items.forEach(faq => {
        const matches = !term || faq.textContent.toLocaleLowerCase().includes(term);
        faq.hidden = !matches;
        if (matches) {
          categoryCount++;
          visibleCount++;
        } else {
          setFaqOpen(faq, false);
        }
      });
      category.hidden = categoryCount === 0;
    });
    groups.forEach(group => {
      group.hidden = ![...group.querySelectorAll(".help-category")].some(category => !category.hidden);
    });
    empty.hidden = visibleCount !== 0;
    empty.style.display = visibleCount === 0 ? "block" : "none";
    meta.textContent = term
      ? visibleCount + " matching " + (visibleCount === 1 ? "answer" : "answers") + " found."
      : "Browse all help topics below.";
  }

  faqs.forEach(faq => setFaqOpen(faq, false));
  search.addEventListener("input", filterFaqs);
  search.addEventListener("keydown", event => {
    if (event.key === "Escape") {
      search.value = "";
      filterFaqs();
      search.blur();
    }
  });
})();
