import type {Pool,PoolClient} from "pg";
import {DriveError,folderId} from "./drive.ts";

const cleanName=(value:unknown)=>{if(typeof value!=="string"||!value.trim()||value.trim().length>100||/[\\x00-\\x1f]/.test(value))throw new DriveError(400,"Enter a workspace name (1–100 characters).");return value.trim();};
const workspaceId=(value:unknown)=>folderId(value,"workspace");

export async function readOfficeWorkspaces(db:Pool|PoolClient,user:string,action:string,q:URLSearchParams){
 if(action==="workspaces"){
  const {rows}=await db.query(`SELECT w.id,w.name,w.owner_id,w.updated_at,
    CASE WHEN w.owner_id=$1 THEN 'owner' ELSE m.role END AS role,
    (SELECT count(*)::int FROM office_workspace_documents d WHERE d.workspace_id=w.id) AS document_count,
    (SELECT count(*)::int FROM office_workspace_members x WHERE x.workspace_id=w.id) AS member_count
    FROM office_workspaces w LEFT JOIN office_workspace_members m ON m.workspace_id=w.id AND m.user_id=$1
    WHERE w.owner_id=$1 OR m.user_id=$1 ORDER BY w.updated_at DESC LIMIT 100`,[user]);
  return {workspaces:rows};
 }
 const id=workspaceId(q.get("id"));
 const {rows:[w]}=await db.query(`SELECT w.id,w.name,w.owner_id,w.updated_at,
   CASE WHEN w.owner_id=$1 THEN 'owner' ELSE m.role END AS role
   FROM office_workspaces w LEFT JOIN office_workspace_members m ON m.workspace_id=w.id AND m.user_id=$1
   WHERE w.id=$2 AND (w.owner_id=$1 OR m.user_id=$1)`,[user,id]);
 if(!w)throw new DriveError(404,"Workspace not found.");
 if(action==="workspace"){
  const {rows:documents}=await db.query(`SELECT d.id,d.kind,d.title,d.revision,d.updated_at,
    CASE WHEN d.owner_id=$1 THEN 'owner' ELSE COALESCE(om.role,(SELECT wm.role FROM office_workspace_members wm WHERE wm.workspace_id=wd.workspace_id AND wm.user_id=$1)) END AS access_role
    FROM office_workspace_documents wd JOIN office_documents d ON d.id=wd.document_id
    LEFT JOIN office_members om ON om.document_id=d.id AND om.user_id=$1
    WHERE wd.workspace_id=$2 AND d.deleted_at IS NULL ORDER BY d.updated_at DESC`,[user,id]);
  const {rows:members}=await db.query(`SELECT u.id AS user_id,u.email,m.role FROM office_workspace_members m JOIN users u ON u.id=m.user_id WHERE m.workspace_id=$1 ORDER BY lower(u.email)`,[id]);
  return {workspace:w,documents,members};
 }
 throw new DriveError(404,"Unknown workspace operation.");
}

export async function writeOfficeWorkspaces(db:PoolClient,user:string,action:string,body:Record<string,unknown>){
 if(action==="workspace-create"){
  const name=cleanName(body.name);
  const {rows:[workspace]}=await db.query("INSERT INTO office_workspaces(owner_id,name) VALUES($1,$2) RETURNING id,name,owner_id,updated_at",[user,name]);
  return {workspace};
 }
 const id=workspaceId(body.id);
 const {rows:[w]}=await db.query("SELECT id,owner_id FROM office_workspaces WHERE id=$1 FOR UPDATE",[id]);
 if(!w)throw new DriveError(404,"Workspace not found.");
 const owner=w.owner_id===user;
 const membership=owner?{role:"owner"}:(await db.query("SELECT role FROM office_workspace_members WHERE workspace_id=$1 AND user_id=$2",[id,user])).rows[0];
 if(!membership)throw new DriveError(404,"Workspace not found.");
 if(action==="workspace-rename"){
  if(!owner)throw new DriveError(403,"Workspace owner access required.");
  const {rows:[workspace]}=await db.query("UPDATE office_workspaces SET name=$2,updated_at=now() WHERE id=$1 RETURNING id,name,owner_id,updated_at",[id,cleanName(body.name)]);
  return {workspace};
 }
 if(action==="workspace-delete"){
  if(!owner)throw new DriveError(403,"Workspace owner access required.");
  await db.query("DELETE FROM office_workspaces WHERE id=$1",[id]);return {ok:true};
 }
 if(action==="workspace-invite"){
  if(!owner)throw new DriveError(403,"Workspace owner access required.");
  if(typeof body.email!=="string"||body.email.length>254||!["viewer","editor"].includes(String(body.role)))throw new DriveError(400,"Enter a registered email and valid workspace role.");
  const {rows:[target]}=await db.query("SELECT id FROM users WHERE lower(email)=lower($1)",[body.email.trim()]);
  if(!target||target.id===w.owner_id)throw new DriveError(400,"Choose another registered user.");
  await db.query("INSERT INTO office_workspace_members(workspace_id,user_id,role) VALUES($1,$2,$3) ON CONFLICT(workspace_id,user_id) DO UPDATE SET role=EXCLUDED.role",[id,target.id,body.role]);
  await db.query("UPDATE office_workspaces SET updated_at=now() WHERE id=$1",[id]);return {ok:true};
 }
 if(action==="workspace-remove-member"){
  if(!owner)throw new DriveError(403,"Workspace owner access required.");
  const member=folderId(body.userId,"user");
  await db.query("DELETE FROM office_workspace_members WHERE workspace_id=$1 AND user_id=$2",[id,member]);return {ok:true};
 }
 if(action==="workspace-add-document"){
  if(!owner)throw new DriveError(403,"Workspace owner access required.");
  const document=folderId(body.documentId,"document");
  const {rows:[doc]}=await db.query("SELECT id FROM office_documents WHERE id=$1 AND owner_id=$2 AND deleted_at IS NULL",[document,user]);
  if(!doc)throw new DriveError(404,"Only documents owned by the workspace owner can be added.");
  await db.query("INSERT INTO office_workspace_documents(workspace_id,document_id,added_by) VALUES($1,$2,$3) ON CONFLICT(workspace_id,document_id) DO NOTHING",[id,document,user]);
  await db.query("UPDATE office_workspaces SET updated_at=now() WHERE id=$1",[id]);return {ok:true};
 }
 if(action==="workspace-remove-document"){
  if(!owner)throw new DriveError(403,"Workspace owner access required.");
  await db.query("DELETE FROM office_workspace_documents WHERE workspace_id=$1 AND document_id=$2",[id,folderId(body.documentId,"document")]);
  return {ok:true};
 }
 throw new DriveError(404,"Unknown workspace operation.");
}
