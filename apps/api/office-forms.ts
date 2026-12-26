import type {Pool, PoolClient} from "pg";
import {DriveError, drivePage, folderId} from "./drive.ts";
import {officeTitle} from "./office.ts";

const questionTypes = ["short", "paragraph", "email", "number", "date", "choice", "multiple"] as const;
type QuestionType = typeof questionTypes[number];
type Question = {
  id: string;
  type: QuestionType;
  label: string;
  required: boolean;
  options: string[];
  correct: number | null;
};
type Definition = {
  title: string;
  description: string;
  mode: "registration" | "survey" | "quiz";
  questions: Question[];
};
type FormRow = {
  id: string;
  owner_id: string;
  public_id: string;
  draft: Definition;
  draft_revision: number;
  published: Definition | null;
  version: number;
  accepting: boolean;
};
type Receipt = {score: number | null; total: number | null};
type Sheet = {name: string; rows: number; cols: number; cells: Record<string, string>};
type Workbook = {sheets: [Sheet]};
type WorkbookRow = {document_id: string; part: number; row_count: number; content: Workbook};

function record(value: unknown): Record<string, unknown> {
  if (!value || typeof value !== "object" || Array.isArray(value)) {
    throw new DriveError(400, "Invalid form data.");
  }
  return value as Record<string, unknown>;
}

function text(value: unknown, max: number, label: string, required = false) {
  if (typeof value !== "string" || value.length > max || value.includes("\0") || (required && !value.trim())) {
    throw new DriveError(400, label + " must contain " + (required ? "1–" : "at most ") + max + " characters.");
  }
  return value.trim();
}

export function formDefinition(value: unknown): Definition {
  const form = record(value);
  const {mode} = form;
  if (mode !== "registration" && mode !== "survey" && mode !== "quiz") {
    throw new DriveError(400, "Choose registration, survey, or quiz.");
  }
  if (!Array.isArray(form.questions) || form.questions.length > 24) {
    throw new DriveError(400, "Add up to 24 questions.");
  }
  const ids = new Set<string>();
  const questions = form.questions.map((value): Question => {
    const question = record(value);
    const id = folderId(question.id, "question ID");
    if (ids.has(id)) throw new DriveError(400, "Each question needs a unique ID.");
    ids.add(id);
    const type = question.type as QuestionType;
    if (!questionTypes.includes(type) || typeof question.required !== "boolean") {
      throw new DriveError(400, "Choose a valid question type and requirement.");
    }
    let options: string[] = [];
    if (type === "choice" || type === "multiple") {
      if (!Array.isArray(question.options) || question.options.length < 2 || question.options.length > 10) {
        throw new DriveError(400, "Choice questions need 2–10 options.");
      }
      options = question.options.map(option => text(option, 160, "Option", true));
      if (new Set(options).size !== options.length) throw new DriveError(400, "Choice options must be distinct.");
    }
    const correct = question.correct ?? null;
    if (correct !== null && (mode !== "quiz" || type !== "choice" || typeof correct !== "number" ||
        !Number.isInteger(correct) || correct < 0 || correct >= options.length)) {
      throw new DriveError(400, "Choose a valid correct answer for the quiz.");
    }
    return {id, type, label: text(question.label, 160, "Question", true), required: question.required, options, correct};
  });
  return {title: officeTitle(form.title), description: text(form.description, 1800, "Description"), mode, questions};
}

function ownerForm(form: FormRow) {
  return {
    id: form.id, publicId: form.public_id, draft: form.draft, revision: form.draft_revision,
    version: form.version, accepting: form.accepting,
  };
}

function publicId(value: unknown) {
  return folderId(value, "form link");
}

export async function readPublishedForm(db: Pool, query: URLSearchParams) {
  const {rows: [form]} = await db.query<{published: Definition; version: number}>(`
    SELECT f.published, f.version FROM office_forms f JOIN users u ON u.id = f.owner_id
    WHERE f.public_id = $1 AND f.accepting AND u.verified_at IS NOT NULL AND u.suspended_at IS NULL
  `, [publicId(query.get("id"))]);
  if (!form) throw new DriveError(404, "This form is unavailable or no longer accepting responses.");
  const {questions, ...definition} = form.published;
  return {form: {...definition, version: form.version, questions: questions.map(({correct, ...question}) => question)}};
}

export async function readForms(db: Pool, owner: string, action: string, query: URLSearchParams) {
  const page = drivePage(query);
  if (action === "list") {
    const {rows} = await db.query(`
      SELECT id, draft->>'title' AS title, draft->>'mode' AS mode, accepting, version
      FROM office_forms WHERE owner_id = $1 ORDER BY updated_at DESC, id LIMIT 26 OFFSET $2
    `, [owner, (page - 1) * 25]);
    return {forms: rows.slice(0, 25), hasMore: rows.length > 25};
  }
  if (action !== "detail") throw new DriveError(404, "Forms page not found.");
  const {rows: [form]} = await db.query<FormRow>("SELECT * FROM office_forms WHERE id = $1 AND owner_id = $2",
    [folderId(query.get("id"), "form"), owner]);
  if (!form) throw new DriveError(404, "Form not found.");
  const {rows: workbooks} = await db.query(`
    SELECT w.document_id, w.version, w.part, w.row_count, d.title
    FROM office_form_workbooks w JOIN office_documents d ON d.id = w.document_id
    WHERE w.form_id = $1 ORDER BY w.version DESC, w.part DESC LIMIT 26 OFFSET $2
  `, [form.id, (page - 1) * 25]);
  return {form: ownerForm(form), workbooks: workbooks.slice(0, 25), hasMore: workbooks.length > 25};
}

function column(index: number) {
  return (index < 26 ? "" : String.fromCharCode(64 + Math.floor(index / 26))) + String.fromCharCode(65 + index % 26);
}

function cellText(value: string) {
  // Keep answers and question labels literal in Sheets and when exported to CSV.
  return /^[\s\uFEFF]*[=+\-@]/u.test(value) || /^[\t\r\n]/.test(value) ? "'" + value : value;
}

function writeRow(sheet: Sheet, row: number, values: string[]) {
  values.forEach((value, index) => {
    if (value) sheet.cells[column(index) + row] = cellText(value);
  });
  sheet.rows = row;
}

function initialWorkbook(definition: Definition): Workbook {
  const headers = ["Submitted at (UTC)", ...definition.questions.map(question => question.label)];
  if (definition.mode === "quiz") headers.push("Score", "Points possible");
  const sheet = {name: "Responses", rows: 1, cols: headers.length, cells: {}};
  writeRow(sheet, 1, headers);
  return {sheets: [sheet]};
}

async function addWorkbook(db: PoolClient, form: FormRow, definition: Definition, part: number) {
  const suffix = " · Responses · v" + form.version + (part > 1 ? " · " + part : "");
  const title = definition.title.slice(0, 200 - suffix.length) + suffix;
  const content = initialWorkbook(definition);
  const {rows: [{id}]} = await db.query<{id: string}>(`
    INSERT INTO office_documents (owner_id, kind, title, content, forms_response)
    VALUES ($1, 'sheets', $2, $3, true) RETURNING id
  `, [form.owner_id, title, JSON.stringify(content)]);
  await db.query(`
    INSERT INTO office_form_workbooks (form_id, version, part, document_id)
    VALUES ($1, $2, $3, $4)
  `, [form.id, form.version, part, id]);
  return {document_id: id, part, row_count: 0, content};
}

export async function writeForm(db: PoolClient, owner: string, action: string, body: Record<string, unknown>) {
  if (action === "create") {
    const definition = formDefinition(body.draft);
    const {rows: [form]} = await db.query<FormRow>(`
      INSERT INTO office_forms (owner_id, draft) VALUES ($1, $2) RETURNING *
    `, [owner, JSON.stringify(definition)]);
    return {form: ownerForm(form)};
  }
  const {rows: [form]} = await db.query<FormRow>(`
    SELECT * FROM office_forms WHERE id = $1 AND owner_id = $2 FOR UPDATE
  `, [folderId(body.id, "form"), owner]);
  if (!form) throw new DriveError(404, "Form not found.");
  if (body.revision !== form.draft_revision) throw new DriveError(409, "Form changed. Reopen it before continuing.");
  if (action === "save") {
    const draft = formDefinition(body.draft);
    const {rows: [saved]} = await db.query<FormRow>(`
      UPDATE office_forms SET draft = $2, draft_revision = draft_revision + 1, updated_at = now()
      WHERE id = $1 RETURNING *
    `, [form.id, JSON.stringify(draft)]);
    return {form: ownerForm(saved)};
  }
  if (action === "close") {
    const {rows: [closed]} = await db.query<FormRow>(`
      UPDATE office_forms SET accepting = false, draft_revision = draft_revision + 1, updated_at = now()
      WHERE id = $1 RETURNING *
    `, [form.id]);
    return {form: ownerForm(closed)};
  }
  if (action !== "publish") throw new DriveError(404, "Unknown Forms action.");
  if (!form.draft.questions.length) throw new DriveError(400, "Add a question before publishing.");
  if (form.draft.mode === "quiz" && !form.draft.questions.some(question => question.correct !== null)) {
    throw new DriveError(400, "Set at least one correct answer before publishing a quiz.");
  }
  if (!(await db.query("SELECT 1 FROM feature_flags WHERE key = 'office_sheets' AND enabled")).rowCount) {
    throw new DriveError(503, "Sheets must be enabled to publish a form.");
  }
  const {rows: [published]} = await db.query<FormRow>(`
    UPDATE office_forms SET accepting = true, version = version + CASE WHEN published IS DISTINCT FROM draft THEN 1 ELSE 0 END,
      published = draft, draft_revision = draft_revision + 1, updated_at = now()
    WHERE id = $1 RETURNING *
  `, [form.id]);
  if (published.version !== form.version) await addWorkbook(db, published, form.draft, 1);
  return {form: ownerForm(published)};
}

function choiceIndex(value: unknown, question: Question) {
  if (typeof value !== "number" || !Number.isInteger(value) || value < 0 || value >= question.options.length) {
    throw new DriveError(400, "Choose a valid option for “" + question.label + "”.");
  }
  return value;
}

export function formAnswers(definition: Definition, raw: unknown) {
  const answers = record(raw);
  const questionIds = new Set(definition.questions.map(question => question.id));
  if (Object.keys(answers).some(id => !questionIds.has(id))) throw new DriveError(400, "Unknown question.");
  let score = 0;
  const total = definition.questions.filter(question => question.correct !== null).length;
  const values = definition.questions.map(question => {
    const value = answers[question.id];
    if (value === undefined || value === null || (typeof value === "string" && !value.trim()) ||
        (Array.isArray(value) && !value.length)) {
      if (question.required) throw new DriveError(400, "Answer “" + question.label + "”.");
      return "";
    }
    if (question.type === "choice") {
      const index = choiceIndex(value, question);
      if (question.correct === index) score++;
      return question.options[index];
    }
    if (question.type === "multiple") {
      if (!Array.isArray(value) || value.length > question.options.length || new Set(value).size !== value.length) {
        throw new DriveError(400, "Choose valid options for “" + question.label + "”.");
      }
      return value.map(index => question.options[choiceIndex(index, question)]).join("; ");
    }
    const result = text(value, question.type === "paragraph" ? 1500 : 254, question.label, true);
    if (question.type === "email" && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(result)) {
      throw new DriveError(400, "Enter a valid email for “" + question.label + "”.");
    }
    if (question.type === "number" && (!/^[+-]?(?:\d+(?:\.\d*)?|\.\d+)(?:e[+-]?\d+)?$/i.test(result) || !Number.isFinite(Number(result)))) {
      throw new DriveError(400, "Enter a number for “" + question.label + "”.");
    }
    if (question.type === "date") {
      const date = new Date(result + "T00:00:00Z");
      if (!/^\d{4}-\d{2}-\d{2}$/.test(result) || !Number.isFinite(date.valueOf()) || date.toISOString().slice(0, 10) !== result) {
        throw new DriveError(400, "Enter a valid date for “" + question.label + "”.");
      }
    }
    return result;
  });
  const receipt = definition.mode === "quiz" ? {score, total} : {score: null, total: null};
  return {values, receipt};
}

export async function submitForm(db: PoolClient, body: Record<string, unknown>) {
  const id = publicId(body.id);
  const requestId = folderId(body.requestId, "submission ID");
  // Take locks in the same order as owner writes: account, form, workbook.
  const account = await db.query(`
    SELECT id FROM users WHERE id = (SELECT owner_id FROM office_forms WHERE public_id = $1)
      AND verified_at IS NOT NULL AND suspended_at IS NULL FOR SHARE
  `, [id]);
  if (!account.rowCount) throw new DriveError(404, "This form is unavailable or no longer accepting responses.");
  const {rows: [form]} = await db.query<FormRow>("SELECT * FROM office_forms WHERE public_id = $1 FOR UPDATE", [id]);
  if (!form) throw new DriveError(404, "Form not found.");
  const {rows: [previous]} = await db.query<Receipt>(`
    SELECT score, total FROM office_form_submissions WHERE form_id = $1 AND request_id = $2
  `, [form.id, requestId]);
  if (previous) return previous;
  if (!form.accepting || !form.published) throw new DriveError(404, "This form is no longer accepting responses.");
  if (body.version !== form.version) throw new DriveError(409, "The form changed. Reload it before sending your answers.");
  const {values, receipt} = formAnswers(form.published, body.answers);
  if (Buffer.byteLength(JSON.stringify(values)) > 48_000) throw new DriveError(400, "Shorten your answers before submitting.");
  const cells = [new Date().toISOString(), ...values];
  if (receipt.score !== null) cells.push(String(receipt.score), String(receipt.total));

  const {rows: [current]} = await db.query<WorkbookRow>(`
    SELECT w.document_id, w.part, w.row_count, d.content
    FROM office_form_workbooks w JOIN office_documents d ON d.id = w.document_id
    WHERE w.form_id = $1 AND w.version = $2 ORDER BY w.part DESC LIMIT 1
  `, [form.id, form.version]);
  if (!current) throw new DriveError(503, "The response workbook is temporarily unavailable.");
  let workbook = current;
  let content: string | undefined;
  if (workbook.row_count < 199) {
    writeRow(workbook.content.sheets[0], workbook.row_count + 2, cells);
    content = JSON.stringify(workbook.content);
  }
  if (!content || Buffer.byteLength(content) > 248_000) {
    workbook = await addWorkbook(db, form, form.published, current.part + 1);
    writeRow(workbook.content.sheets[0], 2, cells);
    content = JSON.stringify(workbook.content);
  }
  await db.query("UPDATE office_documents SET content = $2, revision = revision + 1, updated_at = now() WHERE id = $1",
    [workbook.document_id, content]);
  await db.query("UPDATE office_form_workbooks SET row_count = row_count + 1 WHERE document_id = $1", [workbook.document_id]);
  await db.query("INSERT INTO office_form_submissions (form_id, request_id, score, total) VALUES ($1, $2, $3, $4)",
    [form.id, requestId, receipt.score, receipt.total]);
  return receipt;
}
