// Gallery search: filters cards client-side by matching the query against
// each card's title, description, and tags. The gallery is a single page, so
// full-text ranking via pagefind would index the whole page as one result;
// direct text filtering is the honest fit at this scale.
(function () {
  const input = document.getElementById("search");
  if (!input) return;

  const cards = Array.from(document.querySelectorAll(".gallery .card"));

  function cardText(card) {
    return (card.textContent || "").toLowerCase();
  }

  function filter(q) {
    const needle = q.trim().toLowerCase();
    if (!needle) {
      cards.forEach((c) => (c.style.display = ""));
      return;
    }
    const terms = needle.split(/\s+/);
    cards.forEach((c) => {
      const text = cardText(c);
      const match = terms.every((t) => text.includes(t));
      c.style.display = match ? "" : "none";
    });
  }

  input.addEventListener("input", () => filter(input.value));
})();