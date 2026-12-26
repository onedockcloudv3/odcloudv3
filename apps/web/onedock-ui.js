/* OneDock reusable UI primitives. App features remain owned by each application. */
(() => {
  if (window.OneDockUI) return;

  const make = (tag, classes, text) => {
    const element = document.createElement(tag);
    if (classes) element.className = classes;
    if (text !== undefined) element.textContent = text;
    return element;
  };

  const card = (content, options = {}) => {
    const { className = "", label = "" } = options;
    const element = make("section", "od-card" + (className ? " " + className : ""));
    if (label) element.setAttribute("aria-label", label);
    if (content instanceof Node) element.append(content);
    else if (content !== undefined) element.textContent = String(content);
    return element;
  };

  const button = (label, options = {}) => {
    const { variant = "secondary", type = "button", onClick } = options;
    const element = make("button", "od-button od-button--" + variant, label);
    element.type = type;
    if (typeof onClick === "function") element.addEventListener("click", onClick);
    return element;
  };

  const pageHeader = (title, description, actions) => {
    const element = make("header", "od-page-header");
    const copy = make("div", "od-page-header__copy");
    copy.append(make("h1", "", title));
    if (description) copy.append(make("p", "", description));
    element.append(copy);
    if (actions instanceof Node) {
      const slot = make("div", "od-page-header__actions");
      slot.append(actions);
      element.append(slot);
    }
    return element;
  };

  window.OneDockUI = Object.freeze({
    card,
    button,
    pageHeader,
    getTheme: () => window.ZunkoTheme?.get?.() || "system",
    setTheme: value => window.ZunkoTheme?.set?.(value)
  });
})();
