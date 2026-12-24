import assert from "node:assert/strict";
import {randomBytes, randomUUID} from "node:crypto";
import {once} from "node:events";
import type {AddressInfo} from "node:net";
import test from "node:test";
import pg from "pg";
import {digest, token} from "../apps/api/account-crypto.ts";
import {formAnswers, formDefinition} from "../apps/api/office-forms.ts";
import {createZunkoServer} from "../apps/api/server.ts";

const choiceId = randomUUID();
const textId = randomUUID();
const quiz = {
  mode: "quiz", title: "Demo quiz", description: "",
  questions: [
    {id: choiceId, label: "Which is correct?", type: "choice", required: true, options: ["First", "Second"], correct: 1},
    {id: textId, label: "Notes", type: "paragraph", required: false},
  ],
};

test("Forms validates definitions, required answers, and scored choices", () => {
  const form = formDefinition(quiz);
  assert.deepEqual(formAnswers(form, {[choiceId]: 1}).receipt, {score: 1, total: 1});
  assert.deepEqual(formAnswers(form, {[choiceId]: 0}).receipt, {score: 0, total: 1});
  assert.throws(() => formAnswers(form, {}), {status: 400});
  assert.throws(() => formAnswers(form, {[choiceId]: "1"}), {status: 400});
  assert.throws(() => formAnswers(form, {[choiceId]: 1, extra: "injected"}), {status: 400});
  assert.throws(() => formDefinition({...quiz, questions: [quiz.questions[0], quiz.questions[0]]}), {status: 400});
  assert.throws(() => formDefinition({...quiz, mode: "survey"}), {status: 400});
});

const database = process.env.ACCOUNT_TEST_DATABASE_URL;
test("Public Forms submissions append once to private Sheets workbooks", {skip: !database && "Requires migrated PostgreSQL"}, async t => {
  const pool = new pg.Pool({connectionString: database});
  const origin = "http://localhost:3000";
  const server = createZunkoServer({pool, origin, key: randomBytes(32), async sendLink() {}})
    .listen(0, "127.0.0.1");
  t.after(async () => {
    server.closeAllConnections();
    await new Promise<void>(resolve => server.close(() => resolve()));
    await pool.end();
  });
  await once(server, "listening");
  const base = "http://127.0.0.1:" + (server.address() as AddressInfo).port;

  async function session() {
    const {rows: [{id}]} = await pool.query<{id: string}>(
      "INSERT INTO users (email, verified_at) VALUES ($1, now()) RETURNING id",
      [randomUUID() + "@example.com"],
    );
    const secret = token();
    await pool.query("INSERT INTO sessions (owner_id, token_hash, expires_at) VALUES ($1, $2, now() + interval '1 hour')",
      [id, digest(secret)]);
    return "zunko_session=" + secret;
  }

  async function call(path: string, {body, cookie, from = origin}: {body?: object; cookie?: string; from?: string} = {}) {
    const headers = new Headers();
    if (cookie) headers.set("Cookie", cookie);
    if (body) {
      headers.set("Content-Type", "application/json");
      headers.set("Origin", from);
    }
    const response = await fetch(base + "/api/account/office/" + path, {
      headers, method: body ? "POST" : "GET", body: body && JSON.stringify(body),
    });
    return {status: response.status, data: await response.json()};
  }

  const owner = await session();
  const stranger = await session();
  const create = await call("forms/create", {cookie: owner, body: {draft: quiz}});
  assert.equal(create.status, 200, JSON.stringify(create.data));
  let form = create.data.form;
  const publicForm = () => call("forms/public?id=" + form.publicId);
  const detail = (cookie: string) => call("forms/detail?id=" + form.id, {cookie});
  const edit = (operation: string, fields: object = {}) => call("forms/" + operation,
    {cookie: owner, body: {id: form.id, revision: form.revision, ...fields}});
  assert.equal((await publicForm()).status, 404);
  assert.equal((await detail(stranger)).status, 404);
  assert.equal((await call("forms/list")).status, 401);
  const publish = await edit("publish");
  assert.equal(publish.status, 200, JSON.stringify(publish.data));
  form = publish.data.form;
  const published = (await publicForm()).data.form;
  assert.equal(published.version, 1);
  assert.ok(!Object.hasOwn(published.questions[0], "correct"));
  const submit = (requestId: string, answers: object, version = published.version, from = origin) =>
    call("forms/submit", {from, body: {id: form.publicId, requestId, version, answers}});

  assert.equal((await submit(randomUUID(), {}, 1, "https://other.example")).status, 403);
  assert.equal((await submit(randomUUID(), {})).status, 400);
  const requestId = randomUUID();
  const answers = {[choiceId]: 1, [textId]: "=1+1"};
  const receipts = await Promise.all([
    submit(requestId, answers), submit(requestId, answers),
    submit(randomUUID(), {[choiceId]: 0, [textId]: "Second response"}),
  ]);
  assert.deepEqual(receipts.map(result => result.data.score), [1, 1, 0]);
  const {workbooks: [workbook]} = (await detail(owner)).data;
  assert.equal(workbook.row_count, 2);
  const url = "open?id=" + workbook.document_id;
  assert.equal((await call(url)).status, 401);
  assert.equal((await call(url, {cookie: stranger})).status, 404);
  const {data: {document}} = await call(url, {cookie: owner});
  assert.equal(document.access_role, "viewer");
  assert.equal(document.content.sheets[0].rows, 3);
  assert.deepEqual([document.content.sheets[0].cells.C2, document.content.sheets[0].cells.C3].sort(),
    ["'=1+1", "Second response"]);
  assert.equal((await call("save", {cookie: owner, body: {id: document.id, revision: document.revision, content: {sheets: []}}})).status, 403);
  const copy = await call("duplicate", {cookie: owner, body: {id: document.id}});
  assert.equal(copy.status, 200);
  assert.equal(copy.data.document.forms_response, false);

  const saved = await edit("save", {draft: {...quiz, title: "Updated quiz"}});
  assert.equal(saved.status, 200);
  form = saved.data.form;
  assert.equal((await publicForm()).data.form.title, quiz.title);
  const updated = await edit("publish");
  assert.equal(updated.status, 200);
  form = updated.data.form;
  assert.equal(form.version, 2);
  assert.equal((await publicForm()).data.form.title, "Updated quiz");
  assert.equal((await submit(randomUUID(), answers, 1)).status, 409);
  assert.equal((await submit(requestId, answers, 1)).data.score, 1);
  assert.equal((await detail(owner)).data.workbooks.length, 2);
  const {form: closed} = (await edit("close")).data;
  form = closed;
  assert.equal((await publicForm()).status, 404);
  assert.equal((await submit(randomUUID(), answers, 2)).status, 404);
  const reopened = await edit("publish");
  assert.equal(reopened.data.form.version, 2);
  assert.equal((await detail(owner)).data.workbooks.length, 2);

  // Long answers can reach the Sheets document size limit before its row limit.
  const largeAnswers = {[choiceId]: 0, [textId]: "界".repeat(1500)};
  for (let index = 0; index < 57; index++) {
    const response = await submit(randomUUID(), largeAnswers, 2);
    assert.equal(response.status, 200, JSON.stringify(response.data));
  }
  const {data: {workbooks}} = await detail(owner);
  const current = workbooks.filter((book: {version: number}) => book.version === 2);
  assert.equal(current.length, 2);
  assert.equal(current.reduce((sum: number, book: {row_count: number}) => sum + book.row_count, 0), 57);
  const rolled = (await call("open?id=" + current[0].document_id, {cookie: owner})).data.document;
  assert.equal(rolled.content.sheets[0].cells.A1, "Submitted at (UTC)");
  assert.equal(rolled.content.sheets[0].cells.C2, largeAnswers[textId]);
});
