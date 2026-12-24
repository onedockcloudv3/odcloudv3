const $ = id => document.getElementById(id);
const endpoint = "/api/account/office/forms/";
const modeNames = {registration: "Registration", survey: "Feedback survey", quiz: "Quiz"};
const typeNames = {
  short: "Short text", paragraph: "Long text", email: "Email", number: "Number",
  date: "Date", choice: "Single choice", multiple: "Multiple choices",
};
let current, draft;
let dirty = false;
let busy = false;
let listPage = 1;
let workbookPage = 1;

function node(tag, content) {
  const element = document.createElement(tag);
  if (content !== undefined) element.textContent = content;
  return element;
}

function button(label, action) {
  const control = node("button", label);
  control.type = "button";
  control.onclick = action;
  return control;
}

function field(name, control) {
  const label = node("label", name + " ");
  label.append(control);
  return label;
}

function notice(message, error = false) {
  $("status").textContent = message;
  $("status").dataset.error = String(error);
}

async function api(action, query, body) {
  const response = await fetch(endpoint + action + (query ? "?" + new URLSearchParams(query) : ""), body ? {
    method: "POST", headers: {"Content-Type": "application/json"}, body: JSON.stringify(body),
  } : undefined);
  const data = await response.json();
  if (!response.ok) {
    if (response.status === 401) {
      location.replace("/account?" + new URLSearchParams({next: location.pathname + location.search}));
    }
    throw new Error(data.error || "Forms could not complete the request.");
  }
  return data;
}

async function run(task) {
  if (busy) return;
  busy = true;
  $("draft-fields").disabled = true;
  $("close-form").disabled = true;
  $("refresh-workbooks").disabled = true;
  const starters = [...document.querySelectorAll("[data-template]")];
  starters.forEach(control => control.disabled = true);
  try {
    await task();
  } catch (error) {
    notice(error.message, true);
  } finally {
    busy = false;
    $("draft-fields").disabled = false;
    $("close-form").disabled = false;
    $("refresh-workbooks").disabled = false;
    starters.forEach(control => control.disabled = false);
  }
}

function question(label, type = "short", required = true, options = [], correct = null) {
  return {id: crypto.randomUUID(), label, type, required, options, correct};
}

function template(mode) {
  const questions = {
    registration: () => [question("Full name"), question("Email address", "email")],
    survey: () => [question("How was your experience?", "choice", true, ["Excellent", "Good", "Fair", "Poor"]), question("What could we improve?", "paragraph", false)],
    quiz: () => [question("Which option is correct?", "choice", true, ["Option 1", "Option 2"], 0)],
  };
  return {title: "Untitled " + modeNames[mode].toLowerCase(), description: "", mode, questions: questions[mode]()};
}

function renderPager(prefix, page, hasMore) {
  $(prefix + "-pages").hidden = page === 1 && !hasMore;
  $(prefix + "-page").textContent = "Page " + page;
  $(prefix + "-prev").disabled = page === 1;
  $(prefix + "-next").disabled = !hasMore;
}

function listEntry(label, href, note) {
  const entry = node("li");
  const link = node("a", label);
  link.href = href;
  entry.append(link, node("span", note));
  return entry;
}

async function loadLibrary(page = 1) {
  const {forms, hasMore} = await api("list", {page});
  listPage = page;
  const entries = forms.map(form => listEntry(form.title, "/office/forms?" + new URLSearchParams({id: form.id}),
    modeNames[form.mode] + " · " + (form.accepting ? "Published" : form.version ? "Closed" : "Draft")));
  $("owned-forms").replaceChildren(...(entries.length ? entries : [node("li", "Your forms will appear here.")]));
  renderPager("forms", page, hasMore);
  $("library").hidden = false;
  notice("");
}

function updateState() {
  $("builder-title").textContent = draft.title.trim() || "Edit form";
  $("published-state").textContent = current.accepting
    ? "Published version " + current.version + " is accepting responses. Draft edits stay private until published."
    : current.version ? "Closed to new responses." : "Draft · Private until published.";
  $("publish").textContent = current.accepting ? "Publish updates" : current.version ? "Publish and reopen" : "Publish form";
  $("share").hidden = !current.accepting;
  if (current.accepting) {
    const link = new URL("/forms/respond#" + current.publicId, location.origin);
    $("public-link").value = link.href;
    $("view-form").href = link.href;
  }
}

function markDirty() {
  dirty = true;
  notice("Unsaved draft changes.");
}

function choose(options, value) {
  const select = node("select");
  select.append(...options.map(([key, label]) => new Option(label, key)));
  select.value = value;
  return select;
}

function renderOptions(item, group) {
  const options = node("div");
  item.options.forEach((value, index) => {
    const option = node("input");
    option.value = value;
    option.maxLength = 160;
    option.required = true;
    option.oninput = () => { item.options[index] = option.value; markDirty(); };
    const row = node("div");
    row.className = "forms-option";
    const remove = button("Remove", () => {
      item.options.splice(index, 1);
      if (item.correct === index) item.correct = null;
      else if (item.correct !== null && item.correct > index) item.correct--;
      markDirty();
      renderQuestions(item.id);
    });
    remove.setAttribute("aria-label", "Remove option " + (index + 1));
    remove.disabled = item.options.length === 2;
    row.append(field("Option " + (index + 1), option), remove);
    options.append(row);
  });
  const add = button("Add option", () => {
    item.options.push("");
    markDirty();
    renderQuestions();
    document.getElementById("question-" + item.id).querySelector(".forms-option:last-child input").focus();
  });
  add.disabled = item.options.length === 10;
  group.append(options, add);
  if (draft.mode === "quiz" && item.type === "choice") {
    const correct = choose([["", "Ungraded"], ...item.options.map((_, index) => [String(index), "Option " + (index + 1)])],
      item.correct === null ? "" : String(item.correct));
    correct.onchange = () => { item.correct = correct.value === "" ? null : Number(correct.value); markDirty(); };
    group.append(field("Correct answer (1 point)", correct));
  }
}

function renderQuestions(focusId) {
  const groups = draft.questions.map((item, index) => {
    const group = node("fieldset");
    group.id = "question-" + item.id;
    group.className = "forms-question";
    group.append(node("legend", "Question " + (index + 1)));
    const label = node("input");
    label.value = item.label;
    label.maxLength = 160;
    label.required = true;
    label.oninput = () => { item.label = label.value; markDirty(); };
    const type = choose(Object.entries(typeNames), item.type);
    type.onchange = () => {
      item.type = type.value;
      item.options = item.type === "choice" || item.type === "multiple"
        ? (item.options.length ? item.options : ["", ""]) : [];
      item.correct = null;
      markDirty();
      renderQuestions();
      document.getElementById(group.id).querySelector("select").focus();
    };
    const required = node("input");
    required.type = "checkbox";
    required.checked = item.required;
    required.onchange = () => { item.required = required.checked; markDirty(); };
    const requiredLabel = field("Required", required);
    requiredLabel.prepend(required);
    requiredLabel.className = "forms-check";
    group.append(field("Question text", label), field("Answer type", type), requiredLabel);
    if (item.type === "choice" || item.type === "multiple") renderOptions(item, group);

    const move = offset => {
      draft.questions.splice(index, 1);
      draft.questions.splice(index + offset, 0, item);
      markDirty();
      renderQuestions(item.id);
    };
    const controls = node("div");
    controls.className = "forms-actions";
    const up = button("Move up", () => move(-1));
    const down = button("Move down", () => move(1));
    up.disabled = index === 0;
    down.disabled = index === draft.questions.length - 1;
    const remove = button("Remove question", () => {
      draft.questions.splice(index, 1);
      markDirty();
      renderQuestions(draft.questions[Math.min(index, draft.questions.length - 1)]?.id);
      if (!draft.questions.length) $("add-question").focus();
    });
    controls.append(up, down, remove);
    group.append(controls);
    return group;
  });
  $("questions").replaceChildren(...groups);
  $("add-question").disabled = groups.length === 24;
  if (focusId) document.getElementById("question-" + focusId)?.querySelector("input")?.focus();
}

function renderWorkbooks(workbooks, page, hasMore) {
  workbookPage = page;
  $("workbooks").replaceChildren(...workbooks.map(book => listEntry(book.title,
    "/office/sheets?" + new URLSearchParams({id: book.document_id}),
    book.row_count + (book.row_count === 1 ? " response" : " responses"))));
  $("workbook-help").textContent = workbooks.length
    ? "View the latest responses in Sheets. Make an editable copy from the Sheets library to analyse them."
    : "Publish to create a private workbook in Sheets.";
  $("refresh-workbooks").hidden = !current.version;
  renderPager("workbooks", page, hasMore);
}

async function openForm(id) {
  const result = await api("detail", {id});
  current = result.form;
  draft = structuredClone(current.draft);
  $("forms-home").removeAttribute("aria-current");
  $("title").value = draft.title;
  $("description").value = draft.description;
  $("mode").value = draft.mode;
  renderQuestions();
  updateState();
  renderWorkbooks(result.workbooks, 1, result.hasMore);
  $("builder").hidden = false;
  notice("");
}

async function refreshWorkbooks(page = 1) {
  const result = await api("detail", {id: current.id, page});
  renderWorkbooks(result.workbooks, page, result.hasMore);
}

async function save() {
  if (!dirty) return;
  const {form} = await api("save", null, {id: current.id, revision: current.revision, draft});
  current = form;
  dirty = false;
  updateState();
}

for (const control of document.querySelectorAll("[data-template]")) {
  control.onclick = () => run(async () => {
    const {form} = await api("create", null, {draft: template(control.dataset.template)});
    location.href = "/office/forms?" + new URLSearchParams({id: form.id});
  });
}
$("forms-prev").onclick = () => run(() => loadLibrary(listPage - 1));
$("forms-next").onclick = () => run(() => loadLibrary(listPage + 1));
$("workbooks-prev").onclick = () => run(() => refreshWorkbooks(workbookPage - 1));
$("workbooks-next").onclick = () => run(() => refreshWorkbooks(workbookPage + 1));
$("refresh-workbooks").onclick = () => run(async () => { await refreshWorkbooks(); notice("Response workbooks refreshed."); });
$("title").oninput = () => { draft.title = $("title").value; markDirty(); };
$("description").oninput = () => { draft.description = $("description").value; markDirty(); };
$("mode").onchange = () => {
  draft.mode = $("mode").value;
  if (draft.mode !== "quiz") draft.questions.forEach(item => item.correct = null);
  markDirty();
  renderQuestions();
};
$("add-question").onclick = () => {
  const item = question("");
  draft.questions.push(item);
  markDirty();
  renderQuestions(item.id);
};
$("editor").onsubmit = event => {
  event.preventDefault();
  void run(async () => { await save(); notice("Draft saved."); });
};
$("publish").onclick = () => {
  if (!$("editor").reportValidity()) return;
  void run(async () => {
    await save();
    const {form} = await api("publish", null, {id: current.id, revision: current.revision});
    current = form;
    updateState();
    await refreshWorkbooks();
    notice("Published. The response link is ready to share.");
  });
};
$("close-form").onclick = () => run(async () => {
  const {form} = await api("close", null, {id: current.id, revision: current.revision});
  current = form;
  updateState();
  notice(dirty ? "Responses closed. Your draft has unsaved changes." : "The link is closed to new responses.");
});
$("copy-link").onclick = () => run(async () => {
  const link = $("public-link");
  try {
    await navigator.clipboard.writeText(link.value);
    notice("Link copied.");
  } catch {
    link.select();
    notice("The link is selected. Copy it to share.");
  }
});
window.addEventListener("beforeunload", event => {
  if (dirty) { event.preventDefault(); event.returnValue = ""; }
});
const id = new URLSearchParams(location.search).get("id");
void run(() => id ? openForm(id) : loadLibrary());
