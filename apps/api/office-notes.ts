import {randomUUID} from "node:crypto";
import type {Pool, PoolClient} from "pg";
import {DriveError, drivePage, folderId} from "./drive.ts";
import {officeTitle} from "./office.ts";

type Section = {id: string; heading: string; text: string};
type Task = {id: string; text: string; done: boolean};
type Content = {sections: Section[]; tasks: Task[]};
type Notebook = {id: string; title: string; revision: number};
type Note = {
  id: string; notebook_id: string; title: string; content: Content; file_ids: string[];
  revision: number; updated_at: Date; deleted_at: Date | null;
};

function object(value: unknown): Record<string, unknown> {
  if (!value || typeof value !== "object" || Array.isArray(value)) throw new DriveError(400, "Invalid note data.");
  return value as Record<string, unknown>;
}

function plainText(value: unknown, max: number, label: string) {
  if (typeof value !== "string" || value.length > max || value.includes("\0")) {
    throw new DriveError(400, label + " must contain at most " + max + " characters.");
  }
  return value;
}

export function noteContent(value: unknown): Content {
  const {sections, tasks} = object(value);
  if (!Array.isArray(sections) || sections.length > 20 || !Array.isArray(tasks) || tasks.length > 100) {
    throw new DriveError(400, "A note can contain up to 20 sections and 100 checklist items.");
  }
  const ids = new Set<string>();
  function blockId(value: unknown) {
    const id = folderId(value, "note item");
    if (ids.has(id)) throw new DriveError(400, "Each note item needs a unique ID.");
    ids.add(id);
    return id;
  }
  const content = {
    sections: sections.map(value => {
      const section = object(value);
      return {id: blockId(section.id), heading: plainText(section.heading, 160, "Section title"), text: plainText(section.text, 12000, "Section")};
    }),
    tasks: tasks.map(value => {
      const task = object(value);
      if (typeof task.done !== "boolean") throw new DriveError(400, "A checklist item must have a completion state.");
      const text = plainText(task.text, 300, "Checklist item").trim();
      if (!text) throw new DriveError(400, "Enter text for each checklist item or remove it.");
      return {id: blockId(task.id), text, done: task.done};
    }),
  };
  if (Buffer.byteLength(JSON.stringify(content)) > 128_000) {
    throw new DriveError(400, "This note is too large. Move some content to another note.");
  }
  return content;
}

function noteTemplate(value: unknown) {
  const templates = {
    blank: {title: "Untitled note", headings: [""]},
    meeting: {title: "Untitled meeting notes", headings: ["Agenda", "Discussion", "Decisions"]},
    checklist: {title: "Untitled checklist", headings: []},
    research: {title: "Untitled research notes", headings: ["Research question", "Findings", "Sources"]},
  } as const;
  if (typeof value !== "string" || !Object.hasOwn(templates, value)) throw new DriveError(400, "Choose a note template.");
  const template = templates[value as keyof typeof templates];
  return {title: template.title, content: {sections: template.headings.map(heading => ({id: randomUUID(), heading, text: ""})), tasks: []}};
}

async function getNotebook(db: Pool | PoolClient, owner: string, id: string) {
  const {rows: [notebook]} = await db.query<Notebook>(
    "SELECT id, title, revision FROM office_notebooks WHERE owner_id = $1 AND id = $2", [owner, id]);
  if (!notebook) throw new DriveError(404, "Notebook not found.");
  return notebook;
}

async function noteFiles(db: Pool | PoolClient, owner: string, ids: string[]) {
  if (!ids.length) return [];
  const {rows} = await db.query<{id: string; name: string | null}>(`
    SELECT linked.id, f.name
    FROM unnest($2::uuid[]) WITH ORDINALITY AS linked(id, position)
    LEFT JOIN files f ON f.owner_id = $1 AND f.id = linked.id AND f.deleted_at IS NULL
      AND EXISTS (SELECT 1 FROM file_versions v WHERE v.owner_id = f.owner_id AND v.file_id = f.id)
    ORDER BY linked.position
  `, [owner, ids]);
  return rows;
}

export async function readNotes(db: Pool, owner: string, action: string, query: URLSearchParams) {
  if (action === "notebooks") {
    const page = drivePage(query);
    const {rows} = await db.query<Notebook>(`
      SELECT id, title, revision FROM office_notebooks WHERE owner_id = $1
      ORDER BY lower(title), id LIMIT 26 OFFSET $2
    `, [owner, (page - 1) * 25]);
    return {notebooks: rows.slice(0, 25), hasMore: rows.length > 25};
  }
  if (action === "list") {
    const notebook = await getNotebook(db, owner, folderId(query.get("notebook"), "notebook"));
    const term = plainText(query.get("q") ?? "", 200, "Search").trim().normalize("NFC");
    const page = drivePage(query);
    const {rows} = await db.query(`
      SELECT id, title, updated_at, deleted_at FROM office_notes
      WHERE owner_id = $1 AND notebook_id = $2 AND (deleted_at IS NOT NULL) = $3
        AND ($4 = '' OR strpos(lower(title), lower($4)) > 0
          OR EXISTS (SELECT 1 FROM jsonb_array_elements(content->'sections') AS section
            WHERE strpos(lower(section->>'heading'), lower($4)) > 0 OR strpos(lower(section->>'text'), lower($4)) > 0)
          OR EXISTS (SELECT 1 FROM jsonb_array_elements(content->'tasks') AS task
            WHERE strpos(lower(task->>'text'), lower($4)) > 0))
      ORDER BY updated_at DESC, id LIMIT 26 OFFSET $5
    `, [owner, notebook.id, query.get("trash") === "true", term, (page - 1) * 25]);
    return {notebook, notes: rows.slice(0, 25), hasMore: rows.length > 25};
  }
  if (action !== "open") throw new DriveError(404, "Notes page not found.");
  const {rows: [note]} = await db.query<Note>("SELECT * FROM office_notes WHERE owner_id = $1 AND id = $2",
    [owner, folderId(query.get("id"), "note")]);
  if (!note) throw new DriveError(404, "Note not found.");
  return {note, files: await noteFiles(db, owner, note.file_ids)};
}

export async function writeNote(db: PoolClient, owner: string, action: string, body: Record<string, unknown>, driveEnabled: boolean) {
  const id = folderId(body.id, action.endsWith("notebook") ? "notebook" : "note");
  if (action === "create-notebook") {
    await db.query(`
      INSERT INTO office_notebooks (id, owner_id, title) VALUES ($1, $2, $3) ON CONFLICT (id) DO NOTHING
    `, [id, owner, officeTitle(body.title)]);
    return {notebook: await getNotebook(db, owner, id)};
  }
  if (action === "rename-notebook") {
    const before = await getNotebook(db, owner, id);
    if (body.revision !== before.revision) throw new DriveError(409, "Notebook changed. Reload before renaming it.");
    const {rows: [notebook]} = await db.query<Notebook>(`
      UPDATE office_notebooks SET title = $3, revision = revision + 1 WHERE owner_id = $1 AND id = $2
      RETURNING id, title, revision
    `, [owner, id, officeTitle(body.title)]);
    return {notebook};
  }
  if (action === "create") {
    const notebook = await getNotebook(db, owner, folderId(body.notebook, "notebook"));
    const {title, content} = noteTemplate(body.template);
    await db.query(`
      INSERT INTO office_notes (id, owner_id, notebook_id, title, content)
      VALUES ($1, $2, $3, $4, $5) ON CONFLICT (id) DO NOTHING
    `, [id, owner, notebook.id, title, JSON.stringify(content)]);
    const {rows: [note]} = await db.query<Note>("SELECT * FROM office_notes WHERE owner_id = $1 AND id = $2 AND notebook_id = $3",
      [owner, id, notebook.id]);
    if (!note) throw new DriveError(409, "Note ID already exists.");
    return {note};
  }
  const {rows: [note]} = await db.query<Note>("SELECT * FROM office_notes WHERE owner_id = $1 AND id = $2 FOR UPDATE", [owner, id]);
  if (!note) throw new DriveError(404, "Note not found.");
  if (body.revision !== note.revision) throw new DriveError(409, "This note changed. Reload it before saving.");
  if (action === "trash" || action === "restore") {
    const {rows: [saved]} = await db.query<Note>(`
      UPDATE office_notes SET deleted_at = CASE WHEN $3 THEN COALESCE(deleted_at, now()) ELSE NULL END,
        revision = revision + 1, updated_at = now()
      WHERE owner_id = $1 AND id = $2 RETURNING *
    `, [owner, id, action === "trash"]);
    return {note: saved};
  }
  if (action !== "save") throw new DriveError(404, "Unknown Notes action.");
  if (note.deleted_at) throw new DriveError(409, "Restore this note before editing.");
  if (!Array.isArray(body.fileIds) || body.fileIds.length > 25) throw new DriveError(400, "Link up to 25 Drive files.");
  const fileIds = [...new Set(body.fileIds.map(value => folderId(value, "Drive file")))];
  const newIds = fileIds.filter(id => !note.file_ids.includes(id));
  if (newIds.length && (!driveEnabled || (await noteFiles(db, owner, newIds)).some(file => file.name === null))) {
    throw new DriveError(400, "One or more Drive files are unavailable.");
  }
  const {rows: [saved]} = await db.query<Note>(`
    UPDATE office_notes SET title = $3, content = $4, file_ids = $5, revision = revision + 1, updated_at = now()
    WHERE owner_id = $1 AND id = $2 RETURNING *
  `, [owner, id, officeTitle(body.title), JSON.stringify(noteContent(body.content)), fileIds]);
  return {note: saved, files: await noteFiles(db, owner, saved.file_ids)};
}
