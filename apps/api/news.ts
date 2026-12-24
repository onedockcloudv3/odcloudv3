import type {Pool,PoolClient} from "pg";
import {randomUUID} from "node:crypto";
import {DriveError,folderId} from "./drive.ts";

type Article={id:string;title:string;slug:string;summary:string;body:string;status:"draft"|"published";published_at:Date|null;created_at:Date;updated_at:Date};
const columns="id,title,slug,summary,body,status,published_at,created_at,updated_at";
const slugify=(value:string)=>value.normalize("NFKD").toLowerCase().replace(/[^a-z0-9]+/g,"-").replace(/^-|-$/g,"").slice(0,150);
function validate(body:Record<string,unknown>){
 const title=typeof body.title==="string"?body.title.trim():"";
 const summary=typeof body.summary==="string"?body.summary.trim():"";
 const content=typeof body.body==="string"?body.body.trim():"";
 const status=body.status==="published"?"published":body.status==="draft"?"draft":null;
 if(!title||title.length>140||/[\r\n]/.test(title)||!summary||summary.length>320||!content||content.length>12000||!status)
  throw new DriveError(400,"Enter a title, summary and article body, and choose Draft or Published.");
 return {title,summary,body:content,status,slug:(slugify(title)||"article")+"-"+randomUUID().slice(0,8)};
}
export async function publicNews(pool:Pool){
 const {rows}=await pool.query<Article>(`SELECT ${columns} FROM news_articles WHERE status='published'
 ORDER BY published_at DESC NULLS LAST,created_at DESC LIMIT 100`);
 return {articles:rows};
}
export async function adminNews(pool:Pool){
 const {rows}=await pool.query<Article>(`SELECT ${columns} FROM news_articles ORDER BY updated_at DESC,id DESC LIMIT 200`);
 return {articles:rows};
}
export async function saveNews(db:PoolClient,actor:string,input:Record<string,unknown>){
 const article=validate(input);
 let id:string;
 if(input.id){
  id=folderId(input.id,"article");
  const {rows}=await db.query<{id:string}>(`UPDATE news_articles SET title=$2,slug=$3,summary=$4,body=$5,status=$6,
   published_at=CASE WHEN $6='published' THEN COALESCE(published_at,now()) ELSE NULL END,
   updated_by=$7,updated_at=now() WHERE id=$1 RETURNING id`,
   [id,article.title,article.slug,article.summary,article.body,article.status,actor]);
  if(!rows[0])throw new DriveError(404,"News article not found.");
 }else{
  const {rows}=await db.query<{id:string}>(`INSERT INTO news_articles(title,slug,summary,body,status,published_at,created_by,updated_by)
   VALUES($1,$2,$3,$4,$5,CASE WHEN $5='published' THEN now() ELSE NULL END,$6,$6) RETURNING id`,
   [article.title,article.slug,article.summary,article.body,article.status,actor]);
  id=rows[0].id;
 }
 await db.query("INSERT INTO audit_logs(actor_id,action) VALUES($1,$2)",[actor,"admin.news-save:"+id+":"+article.status]);
 return {ok:true,id};
}
export async function deleteNews(db:PoolClient,actor:string,input:Record<string,unknown>){
 const id=folderId(input.id,"article");
 const result=await db.query("DELETE FROM news_articles WHERE id=$1 RETURNING id",[id]);
 if(!result.rowCount)throw new DriveError(404,"News article not found.");
 await db.query("INSERT INTO audit_logs(actor_id,action) VALUES($1,$2)",[actor,"admin.news-delete:"+id]);
 return {ok:true};
}
