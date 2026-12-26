const $ = id => document.getElementById(id);
const id = location.hash.slice(1);
const endpoint = "/api/account/office/forms/";
const requestId = crypto.randomUUID();
const readers = new Map();
let version;
let sending = false;

function node(tag, text) {
  const element = document.createElement(tag);
  if (text !== undefined) element.textContent = text;
  return element;
}

function notice(message, error = false) {
  $("response-status").textContent = message;
  $("response-status").dataset.error = String(error);
}

async function json(response) {
  const data = await response.json();
  if (!response.ok) throw new Error(data.error || "Forms could not complete the request.");
  return data;
}

function renderQuestion(question) {
  const {type, label, required, options} = question;
  const group = node("fieldset");
  group.className = "forms-question";
  group.append(node("legend", label + (required ? " (required)" : "")));
  if (type === "choice" || type === "multiple") {
    const inputs = options.map((option, index) => {
      const wrapper = node("label", option);
      wrapper.className = "forms-check";
      const input = node("input");
      input.type = type === "choice" ? "radio" : "checkbox";
      input.name = question.id;
      input.value = String(index);
      input.required = required && type === "choice";
      wrapper.prepend(input);
      group.append(wrapper);
      return input;
    });
    readers.set(question.id, () => {
      const selected = inputs.filter(input => input.checked).map(input => Number(input.value));
      if (required && !selected.length) {
        inputs[0].focus();
        throw new Error("Answer “" + label + "” before submitting.");
      }
      return type === "choice" ? selected[0] : selected;
    });
  } else {
    const input = node(type === "paragraph" ? "textarea" : "input");
    if (type === "paragraph") {
      input.rows = 4;
      input.maxLength = 1500;
    } else {
      input.type = type === "short" ? "text" : type;
      input.maxLength = 254;
      if (type === "number") input.step = "any";
    }
    input.setAttribute("aria-label", label);
    input.required = required;
    group.append(input);
    readers.set(question.id, () => input.value);
  }
  return group;
}

async function load() {
  if (!id) throw new Error("Open the full link to a published form.");
  const {form} = await json(await fetch(endpoint + "public?" + new URLSearchParams({id})));
  version = form.version;
  document.title = form.title + " | OneDock Forms";
  $("response-title").textContent = form.title;
  $("response-description").textContent = form.description;
  $("response-description").hidden = !form.description;
  $("response-questions").replaceChildren(...form.questions.map(renderQuestion));
  $("response-form").hidden = false;
  notice("");
}

$("response-form").onsubmit = async event => {
  event.preventDefault();
  if (sending) return;
  try {
    const answers = Object.fromEntries([...readers].map(([key, read]) => [key, read()]));
    sending = true;
    $("response-fields").disabled = true;
    notice("Submitting…");
    const receipt = await json(await fetch(endpoint + "submit", {
      method: "POST", headers: {"Content-Type": "application/json"},
      body: JSON.stringify({id, version, requestId, answers}),
    }));
    $("response-form").reset();
    $("response-form").hidden = true;
    $("receipt").hidden = false;
    if (receipt.score !== null) {
      $("receipt-score").textContent = "Score: " + receipt.score + " / " + receipt.total;
      $("receipt-score").hidden = false;
    }
    $("receipt-title").focus();
    notice("");
  } catch (error) {
    notice(error.message, true);
  } finally {
    sending = false;
    $("response-fields").disabled = false;
  }
};
window.addEventListener("hashchange", () => location.reload());
void load().catch(error => notice(error.message, true));
