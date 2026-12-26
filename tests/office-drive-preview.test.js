import test from "node:test";
import assert from "node:assert/strict";
import {readOfficePreview} from "../apps/api/drive-files.ts";

const file = {name: "Report.docx", object_key: "private/test", bytes: "3"};
const id = "12345678-1234-4234-9234-123456789abc";
const query = new URLSearchParams({id});
const storage = {downloadUrl: async () => "data:application/octet-stream;base64,YWJj"};

test("Office preview restricts the file query to its owner and returns exact bytes", async () => {
  const pool = {query: async (sql, values) => {
    assert.match(sql, /f\.owner_id\s*=\s*\$1/);
    assert.match(sql, /f\.deleted_at IS NULL/);
    assert.deepEqual(values, ["owner", id]);
    return {rows: [file]};
  }};
  const result = await readOfficePreview(pool, storage, "owner", query);
  assert.equal(result.name, file.name);
  assert.equal(result.bytes.toString(), "abc");
});

test("Office preview rejects missing files, unsupported types, and oversized objects", async () => {
  const preview = (rows) => readOfficePreview(
    {query: async () => ({rows})}, storage, "owner", query,
  );
  await assert.rejects(preview([]), {status: 404});
  await assert.rejects(preview([{...file, name: "Report.pdf"}]), {status: 415});
  await assert.rejects(preview([{...file, bytes: "5000001"}]), {status: 413});
  await assert.rejects(preview([{...file, bytes: "2"}]), {status: 502});
});

test("Office preview converts legacy Drive files through the private service", async t => {
  const previous = process.env.OFFICE_CONVERTER_URL;
  process.env.OFFICE_CONVERTER_URL = "http://converter.test";
  t.after(() => {
    if (previous === undefined) delete process.env.OFFICE_CONVERTER_URL;
    else process.env.OFFICE_CONVERTER_URL = previous;
  });
  const fetchOriginal = globalThis.fetch;
  const archive = Buffer.from([80,75,3,4,42]);
  const requests = [];
  t.mock.method(globalThis, "fetch", async (url, init) => {
    if (!(url instanceof URL)) return fetchOriginal(url, init);
    requests.push(url.pathname);
    assert.equal(Buffer.from(init.body).toString(), "abc");
    return new Response(archive);
  });
  for (const [legacy, modern] of [["doc","docx"],["xls","xlsx"],["ppt","pptx"]]) {
    const pool = {query: async () => ({rows: [{...file,name:"Report."+legacy}]})};
    const result = await readOfficePreview(pool, storage, "owner", query);
    assert.deepEqual(result,{name:"Report."+modern,bytes:archive,converted:true});
  }
  assert.deepEqual(requests,["/convert/doc","/convert/xls","/convert/ppt"]);
});
