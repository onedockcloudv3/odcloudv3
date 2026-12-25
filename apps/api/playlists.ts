import {enforceConfiguredAccess,checkConfiguredAccess} from "./shared-access.ts";
import type {Pool, PoolClient} from "pg";
import {DriveError, folderId} from "./drive.ts";
import {playablePlaylistFiles,searchFileMedia} from "./drive-files.ts";

type Kind = "audio" | "video";
type SmartCondition={field:string;operator:string;value:string};
type SmartRule={field?:string;value?:string;match?:"all"|"any";conditions?:SmartCondition[];preset?:string};
type Playlist = {id: string; name: string; kind: Kind; folder_label?:string; artwork_id?:string; smart_rule?:SmartRule; playback_settings?: {shuffle?:boolean; repeat?:number}};
const maxPlaylists = 100;
const maxEntries = 200;

function kindOf(value: unknown): Kind {
  if (value !== "audio" && value !== "video") throw new DriveError(400, "Choose a music or video playlist.");
  return value;
}

async function findPlaylist(db: Pool | PoolClient, owner: string, id: string) {
  const {rows: [playlist]} = await db.query<Playlist>(`
    SELECT id, name, kind, folder_label, artwork_id, smart_rule, description, pinned, colour, modified_at, playback_settings FROM media_playlists WHERE owner_id = $1 AND id = $2`, [owner, id]);
  if (!playlist) throw new DriveError(404, "Playlist not found.");
  return playlist;
}

export async function listPlaylists(pool: Pool, owner: string, query: URLSearchParams) {
  const {rows} = await pool.query<Playlist>(`
    SELECT p.id, p.name, p.kind, p.folder_label, p.artwork_id, p.smart_rule, p.description, p.pinned, p.colour, p.modified_at, ARRAY(SELECT i.file_id FROM media_playlist_items i JOIN files f ON f.owner_id=i.owner_id AND f.id=i.file_id WHERE i.owner_id=p.owner_id AND i.playlist_id=p.id AND f.deleted_at IS NULL ORDER BY i.position LIMIT 4) AS cover_tracks, (SELECT count(*)::int FROM media_playlist_items i WHERE i.owner_id=p.owner_id AND i.playlist_id=p.id) AS track_count FROM media_playlists p WHERE p.owner_id = $1 AND p.kind = $2
    ORDER BY lower(name), id`, [owner, kindOf(query.get("kind"))]);
  const kind=kindOf(query.get("kind"));const folders=await pool.query<{path:string}>("SELECT path FROM media_playlist_folders WHERE owner_id=$1 AND kind=$2 ORDER BY path",[owner,kind]);const history=await pool.query("SELECT id,playlist_id,name,deleted,created_at FROM media_playlist_snapshots WHERE owner_id=$1 AND kind=$2 ORDER BY created_at DESC LIMIT 100",[owner,kind]);const ids=[...new Set(rows.flatMap(p=>(p as Playlist & {cover_tracks?:string[]}).cover_tracks||[]))];const covers=ids.length?await pool.query<{file_id:string;version_id:string;artwork_id:string|null}>(`SELECT f.id AS file_id,v.id AS version_id,m.tags->>'artwork_id' AS artwork_id FROM files f JOIN LATERAL (SELECT id FROM file_versions WHERE owner_id=f.owner_id AND file_id=f.id ORDER BY revision DESC NULLS LAST,created_at DESC,id DESC LIMIT 1) v ON true LEFT JOIN music_track_metadata m ON m.owner_id=f.owner_id AND m.file_id=f.id AND m.version_id=v.id WHERE f.owner_id=$1 AND f.id=ANY($2::uuid[]) AND f.deleted_at IS NULL`,[owner,ids]):{rows:[]};const byId=new Map(covers.rows.map(x=>[x.file_id,x]));return {playlists: rows.map(p=>({...p,covers:((p as Playlist & {cover_tracks?:string[]}).cover_tracks||[]).flatMap(id=>{const cover=byId.get(id);return cover?[cover]:[];})})),folders:folders.rows,history:history.rows};
}

export async function playlistDetails(db: Pool | PoolClient, owner: string, value: unknown) {
  const playlist = await findPlaylist(db, owner, folderId(value, "playlist"));
  const {rows} = await db.query<{file_id: string; name: string}>(`
    SELECT i.file_id, f.name FROM media_playlist_items i
    JOIN files f ON f.owner_id = i.owner_id AND f.id = i.file_id
    WHERE i.owner_id = $1 AND i.playlist_id = $2 ORDER BY i.position`, [owner, playlist.id]);
  if(playlist.smart_rule){const rule=playlist.smart_rule;await checkConfiguredAccess(db,owner,["recent","popular"].includes(rule.preset||"")&&!rule.conditions?.length&&!rule.field?"music.playlists":"music.playlistSmart");const conditions=rule.conditions|| (rule.field?[{field:rule.field,operator:"equals",value:rule.value||""}]:[]);const params:unknown[]=[owner];const predicates=conditions.map(condition=>{const field=condition.field;const expression=field==="plays"?"COALESCE(p.play_count,0)::text":field==="added"?"f.created_at::date::text":field==="lastPlayed"?"p.last_played::date::text":field==="decade"?"left(m.tags->>'year',3)||'0'":"m.tags->>"+(params.push(field),"$"+params.length);params.push(condition.value);const value="$"+params.length;switch(condition.operator){case "contains":return "strpos(lower(COALESCE("+expression+",'')),lower("+value+"))>0";case "gte":return field==="plays"?"COALESCE(p.play_count,0)>="+value+"::bigint":"COALESCE("+expression+",'')>="+value;case "lte":return field==="plays"?"COALESCE(p.play_count,0)<="+value+"::bigint":"COALESCE("+expression+",'')<>'' AND "+expression+"<="+value;default:return "lower(COALESCE("+expression+",''))=lower("+value+")";}});let filter=predicates.length?" AND ("+predicates.map(p=>"("+p+")").join(rule.match==="any"?" OR ":" AND ")+")":"";let order="f.name,f.id";switch(rule.preset){case "recent":order="f.created_at DESC,f.id";break;case "popular":filter+=" AND COALESCE(p.play_count,0)>0";order="p.play_count DESC,f.id";break;case "rediscover":filter+=" AND p.last_played < now()-interval '30 days'";order="p.last_played ASC,f.id";break;case "weekly":filter+=" AND EXISTS(SELECT 1 FROM music_daily_plays d WHERE d.owner_id=f.owner_id AND d.file_id=f.id AND d.day >= (now() AT TIME ZONE 'UTC')::date-6)";order="(SELECT sum(d.plays) FROM music_daily_plays d WHERE d.owner_id=f.owner_id AND d.file_id=f.id AND d.day >= (now() AT TIME ZONE 'UTC')::date-6) DESC,f.id";break;case "annual":filter+=" AND EXISTS(SELECT 1 FROM music_daily_plays d WHERE d.owner_id=f.owner_id AND d.file_id=f.id AND d.day >= date_trunc('year',now() AT TIME ZONE 'UTC')::date)";order="(SELECT sum(d.plays) FROM music_daily_plays d WHERE d.owner_id=f.owner_id AND d.file_id=f.id AND d.day >= date_trunc('year',now() AT TIME ZONE 'UTC')::date) DESC,f.id";break;case "daily":order="(COALESCE(p.play_count,0)>0) DESC, md5(f.id::text||current_date::text),f.id";break;case "similar":filter+=" AND EXISTS(SELECT 1 FROM music_track_metadata seed WHERE seed.owner_id=f.owner_id AND lower(seed.tags->>'artist')=lower($"+(params.push(rule.value||""),params.length)+") AND lower(seed.tags->>'genre')=lower(m.tags->>'genre')) AND lower(m.tags->>'artist')<>lower($"+params.length+")";order="COALESCE(p.play_count,0) DESC,f.name,f.id";break;}const matched=await db.query<{file_id:string;name:string}>(`SELECT f.id AS file_id,f.name FROM files f JOIN LATERAL (SELECT id FROM file_versions WHERE owner_id=f.owner_id AND file_id=f.id ORDER BY revision DESC NULLS LAST,created_at DESC,id DESC LIMIT 1) v ON true LEFT JOIN music_track_metadata m ON m.owner_id=f.owner_id AND m.file_id=f.id AND m.version_id=v.id LEFT JOIN music_track_plays p ON p.owner_id=f.owner_id AND p.file_id=f.id WHERE f.owner_id=$1 AND f.deleted_at IS NULL ${filter} ORDER BY ${order} LIMIT 200`,params);rows.splice(0,rows.length,...matched.rows);}

  const available = await playablePlaylistFiles(db, owner, rows.map(row => row.file_id), playlist.kind);
  const metadata=await db.query<{file_id:string;version_id:string;tags:Record<string,unknown>|null}>(`SELECT f.id AS file_id,v.id AS version_id,m.tags FROM files f JOIN LATERAL (SELECT id FROM file_versions WHERE owner_id=f.owner_id AND file_id=f.id ORDER BY revision DESC NULLS LAST,created_at DESC,id DESC LIMIT 1) v ON true LEFT JOIN music_track_metadata m ON m.owner_id=f.owner_id AND m.file_id=f.id AND m.version_id=v.id WHERE f.owner_id=$1 AND f.id=ANY($2::uuid[])`,[owner,rows.map(r=>r.file_id)]);const byId=new Map(metadata.rows.map(m=>[m.file_id,m]));const external=await db.query("SELECT t.track_id,COALESCE(p.title,t.title) AS title,COALESCE(p.artist,t.artist) AS artist,CASE WHEN t.track_id LIKE 'flow:%' THEN EXISTS(SELECT 1 FROM file_versions v JOIN files f ON f.id=v.file_id AND f.owner_id=v.owner_id JOIN storage_objects o ON o.id=v.object_id AND o.owner_id=v.owner_id WHERE v.id=p.version_id AND f.deleted_at IS NULL AND o.provider='r2') ELSE true END AS available FROM playlist_audius_tracks t LEFT JOIN flow_uploads p ON 'flow:'||p.version_id::text=t.track_id WHERE t.playlist_id=$1 ORDER BY t.created_at,t.track_id",[playlist.id]);return {...playlist,audius:external.rows,mixed_order:(await db.query("SELECT mixed_order FROM media_playlists WHERE id=$1 AND owner_id=$2",[playlist.id,owner])).rows[0]?.mixed_order||[], items: rows.map(row => ({id: row.file_id, name: row.name, available: available.has(row.file_id),version_id:byId.get(row.file_id)?.version_id,tags:byId.get(row.file_id)?.tags||{}}))};
}

async function addFile(db: PoolClient, owner: string, playlist: Playlist, id: string) {
  if (!(await playablePlaylistFiles(db, owner, [id], playlist.kind)).has(id)) {
    throw new DriveError(404, "This file is unavailable for this playlist.");
  }
  await db.query(`
    INSERT INTO media_playlist_items (owner_id, playlist_id, file_id) VALUES ($1, $2, $3)`,
  [owner, playlist.id, id]);
}

export async function changePlaylist(db: PoolClient, owner: string, action: string, body: Record<string, unknown>): Promise<{ok:true}|{playlist:Playlist}|{m3u:string}|{report:{name:string;status:string}[]}|{csv:string}|{backup:unknown}|{matched:number;missing:string[];missingCount:number}> {
  if(action==="playlist-generate-collections"){await enforceConfiguredAccess(db,owner,"music.playlistSmart");const field=body.field;if(field!=="genre"&&field!=="mood")throw new DriveError(400,"Choose genre or mood.");const {rows}=await db.query<{value:string}>(`SELECT DISTINCT trim(m.tags->>$2) AS value FROM files f JOIN LATERAL (SELECT id FROM file_versions WHERE owner_id=f.owner_id AND file_id=f.id ORDER BY revision DESC NULLS LAST,created_at DESC,id DESC LIMIT 1) v ON true JOIN music_track_metadata m ON m.owner_id=f.owner_id AND m.file_id=f.id AND m.version_id=v.id WHERE f.owner_id=$1 AND f.deleted_at IS NULL AND length(trim(m.tags->>$2)) BETWEEN 1 AND 60 ORDER BY value LIMIT 30`,[owner,field]);for(const row of rows){const name=(field==="genre"?"Genre: ":"Mood: ")+row.value;const exists=await db.query("SELECT 1 FROM media_playlists WHERE owner_id=$1 AND kind='audio' AND lower(name)=lower($2)",[owner,name]);if(exists.rowCount)continue;const count=await db.query("SELECT count(*)::int AS n FROM media_playlists WHERE owner_id=$1 AND kind='audio'",[owner]);if(count.rows[0].n>=maxPlaylists)break;await db.query("INSERT INTO media_playlists(owner_id,kind,name,smart_rule) VALUES($1,'audio',$2,$3::jsonb)",[owner,name,JSON.stringify({match:"all",conditions:[{field,operator:"equals",value:row.value}]})]);}return {ok:true};}
  const pathOf=(v:unknown)=>{if(typeof v!=="string"||v.length>80||v.split("/").some(s=>!s.trim()||s==="."||s==="..")||/[\x00-\x1f\x7f]/.test(v))throw new DriveError(400,"Invalid folder path.");return v.split("/").map(s=>s.trim()).join("/");};
  if(action==="playlist-folder"){const kind=kindOf(body.kind),path=pathOf(body.path);await enforceConfiguredAccess(db,owner,"music.playlistFolders");if(body.operation==="create"){const parts=path.split("/");for(let i=1;i<=parts.length;i++)await db.query("INSERT INTO media_playlist_folders(owner_id,kind,path) VALUES($1,$2,$3) ON CONFLICT DO NOTHING",[owner,kind,parts.slice(0,i).join("/")]);}else if(body.operation==="rename"){const dest=pathOf(body.destination);if(dest===path||dest.startsWith(path+"/"))throw new DriveError(400,"Invalid destination.");await db.query("UPDATE media_playlist_folders SET path=$4||substr(path,length($3)+1) WHERE owner_id=$1 AND kind=$2 AND (path=$3 OR left(path,length($3)+1)=$3||'/')",[owner,kind,path,dest]);await db.query("UPDATE media_playlists SET folder_label=$4||substr(folder_label,length($3)+1) WHERE owner_id=$1 AND kind=$2 AND (folder_label=$3 OR left(folder_label,length($3)+1)=$3||'/')",[owner,kind,path,dest]);}else if(body.operation==="delete"){await db.query("UPDATE media_playlists SET folder_label='' WHERE owner_id=$1 AND kind=$2 AND (folder_label=$3 OR left(folder_label,length($3)+1)=$3||'/')",[owner,kind,path]);await db.query("DELETE FROM media_playlist_folders WHERE owner_id=$1 AND kind=$2 AND (path=$3 OR left(path,length($3)+1)=$3||'/')",[owner,kind,path]);}else throw new DriveError(400,"Invalid folder operation.");return {ok:true};}
  if(action==="playlist-restore"){const id=folderId(body.id,"snapshot");const {rows:[s]}=await db.query("SELECT * FROM media_playlist_snapshots WHERE owner_id=$1 AND id=$2",[owner,id]);if(!s)throw new DriveError(404,"Snapshot not found.");await enforceConfiguredAccess(db,owner,s.deleted?"music.playlistRecovery":"music.playlistHistory");const snap=s.snapshot;let target=s.playlist_id;const exists=await db.query("SELECT id FROM media_playlists WHERE owner_id=$1 AND id=$2",[owner,target]);if(!exists.rowCount){const created=await changePlaylist(db,owner,"create-playlist",{kind:s.kind,name:body.name||s.name}) as {playlist:Playlist};target=created.playlist.id;}await db.query("UPDATE media_playlists SET description=$3,pinned=$4,colour=$5,folder_label=$6,artwork_id=$7,smart_rule=$8::jsonb,modified_at=now() WHERE owner_id=$1 AND id=$2",[owner,target,snap.description||"",!!snap.pinned,snap.colour||"#1456a0",snap.folder_label||"",snap.artwork_id||null,snap.smart_rule?JSON.stringify(snap.smart_rule):null]);const ids=Array.isArray(snap.items)?snap.items.map((i:{id:string})=>i.id):[];const available=await playablePlaylistFiles(db,owner,ids,s.kind);await db.query("DELETE FROM media_playlist_items WHERE owner_id=$1 AND playlist_id=$2",[owner,target]);for(const file of ids)if(available.has(file))await db.query("INSERT INTO media_playlist_items(owner_id,playlist_id,file_id) VALUES($1,$2,$3)",[owner,target,file]);if(s.deleted)await db.query("DELETE FROM media_playlist_snapshots WHERE owner_id=$1 AND id=$2",[owner,id]);return {ok:true};}
  if(action==="playlist-bulk"){await enforceConfiguredAccess(db,owner,"music.playlistBulk");if(!Array.isArray(body.ids)||!body.ids.length||body.ids.length>100)throw new DriveError(400,"Select playlists.");for(const id of new Set(body.ids.map(v=>folderId(v,"playlist")))){if(body.operation==="delete")await changePlaylist(db,owner,"delete-playlist",{id});else if(body.operation==="pin")await changePlaylist(db,owner,"configure-playlist",{id,pinned:true});else if(body.operation==="move")await changePlaylist(db,owner,"configure-playlist",{id,folder:body.folder});else throw new DriveError(400,"Invalid bulk action.");}return {ok:true};}
  if (action === "create-playlist") {
    const kind = kindOf(body.kind);
    const name = typeof body.name === "string" ? body.name.trim().normalize("NFC") : "";
    if (!name || [...name].length > 80 || /[\x00-\x1f\x7f]/.test(name)) {
      throw new DriveError(400, "Use a playlist name of 1 to 80 characters.");
    }
    const count = await db.query<{count: number}>(`
      SELECT count(*)::int AS count FROM media_playlists WHERE owner_id = $1 AND kind = $2`, [owner, kind]);
    if (count.rows[0].count >= maxPlaylists) throw new DriveError(409, "You can save up to 100 playlists of each type.");
    const {rows: [playlist]} = await db.query<Playlist>(`
      INSERT INTO media_playlists (owner_id, kind, name) VALUES ($1, $2, $3)
      ON CONFLICT DO NOTHING RETURNING id, kind, name`, [owner, kind, name]);
    if (!playlist) throw new DriveError(409, "A playlist with this name already exists.");
    if (body.fileId !== undefined) await addFile(db, owner, playlist, folderId(body.fileId, "file"));
    if (body.trackId !== undefined) await changePlaylist(db, owner, "playlist-audius", {id:playlist.id,trackId:body.trackId});
    return {playlist};
  }

  const playlist = await findPlaylist(db, owner, folderId(body.id, "playlist"));
  if(["configure-playlist","rename-playlist","delete-playlist","add-playlist-file","remove-playlist-file","reorder-playlist","merge-playlist","import-playlist"].includes(action)){const snapshot=await playlistDetails(db,owner,playlist.id);await db.query("INSERT INTO media_playlist_snapshots(owner_id,playlist_id,kind,name,snapshot,deleted) VALUES($1,$2,$3,$4,$5::jsonb,$6)",[owner,playlist.id,playlist.kind,playlist.name,JSON.stringify(snapshot),action==="delete-playlist"]);await db.query("DELETE FROM media_playlist_snapshots WHERE owner_id=$1 AND deleted=false AND id IN (SELECT id FROM media_playlist_snapshots WHERE owner_id=$1 AND deleted=false ORDER BY created_at DESC OFFSET 200)",[owner]);}
  if(action==="playlist-add-group"){if(playlist.kind!=="audio"||playlist.smart_rule)throw new DriveError(400,"Choose a manual music playlist.");if(!["artist","album"].includes(String(body.field))||typeof body.value!=="string"||!body.value.trim()||body.value.length>200)throw new DriveError(400,"Choose an artist or album.");const {rows}=await db.query<{id:string}>(`SELECT f.id FROM files f JOIN LATERAL (SELECT id FROM file_versions WHERE owner_id=f.owner_id AND file_id=f.id ORDER BY revision DESC NULLS LAST,created_at DESC,id DESC LIMIT 1) v ON true JOIN music_track_metadata m ON m.owner_id=f.owner_id AND m.file_id=f.id AND m.version_id=v.id WHERE f.owner_id=$1 AND f.deleted_at IS NULL AND lower(m.tags->>$2)=lower($3) ORDER BY f.name,f.id LIMIT 201`,[owner,body.field,body.value.trim()]);const available=await playablePlaylistFiles(db,owner,rows.map(r=>r.id),"audio");const ids=rows.map(r=>r.id).filter(id=>available.has(id));if(!ids.length)throw new DriveError(404,"No matching tracks.");if(ids.length>200)throw new DriveError(409,"Too many matching tracks for one playlist.");for(let i=0;i<ids.length;i+=100)await changePlaylist(db,owner,"add-playlist-file",{id:playlist.id,fileIds:ids.slice(i,i+100)});return {ok:true};}
  if(action==="playlist-playback-settings"){await enforceConfiguredAccess(db,owner,"music.playlistPlaybackSettings");if(typeof body.shuffle!=="boolean"||![0,1,2].includes(Number(body.repeat)))throw new DriveError(400,"Invalid playback settings.");await db.query("UPDATE media_playlists SET playback_settings=$3::jsonb WHERE owner_id=$1 AND id=$2",[owner,playlist.id,JSON.stringify({shuffle:body.shuffle,repeat:Number(body.repeat)})]);return {ok:true};}
  if(action==="playlist-track-batch"){if(playlist.smart_rule)throw new DriveError(400,"Smart playlists are rule based.");const details=await playlistDetails(db,owner,playlist.id);let ids:string[];if(body.operation==="deduplicate"){await enforceConfiguredAccess(db,owner,"music.playlistDeduplicate");const seen=new Set<string>();ids=details.items.filter(i=>{const t=i.tags;const key=[t.artist||"",t.title||i.name,t.album||""].map(v=>String(v).trim().toLowerCase()).join("|");if(seen.has(key))return true;seen.add(key);return false;}).map(i=>i.id);}else{if(!Array.isArray(body.ids)||!body.ids.length||body.ids.length>200)throw new DriveError(400,"Select tracks.");ids=[...new Set(body.ids.map(v=>folderId(v,"file")))];if(ids.some(id=>!details.items.some(i=>i.id===id)))throw new DriveError(400,"Track not in playlist.");}if(body.operation==="move"){const dest=await findPlaylist(db,owner,folderId(body.destination,"playlist"));if(dest.id===playlist.id||dest.kind!==playlist.kind||dest.smart_rule)throw new DriveError(400,"Choose another manual playlist.");for(let i=0;i<ids.length;i+=100)await changePlaylist(db,owner,"add-playlist-file",{id:dest.id,fileIds:ids.slice(i,i+100)});}else if(!["remove","deduplicate"].includes(String(body.operation)))throw new DriveError(400,"Invalid operation.");for(const id of ids)await changePlaylist(db,owner,"remove-playlist-file",{id:playlist.id,fileId:id});return {ok:true};}
  if(action==="configure-playlist"){
    if(body.description!==undefined){if(typeof body.description!=="string"||body.description.length>500)throw new DriveError(400,"Description must be at most 500 characters.");await db.query("UPDATE media_playlists SET description=$3,modified_at=now() WHERE owner_id=$1 AND id=$2",[owner,playlist.id,body.description.trim()]);}
    if(body.pinned!==undefined){if(typeof body.pinned!=="boolean")throw new DriveError(400,"Invalid pin.");await db.query("UPDATE media_playlists SET pinned=$3,modified_at=now() WHERE owner_id=$1 AND id=$2",[owner,playlist.id,body.pinned]);}
    if(body.colour!==undefined){if(typeof body.colour!=="string"||!/^#[0-9a-f]{6}$/i.test(body.colour))throw new DriveError(400,"Invalid colour.");await enforceConfiguredAccess(db,owner,"music.playlistColour");await db.query("UPDATE media_playlists SET colour=$3,modified_at=now() WHERE owner_id=$1 AND id=$2",[owner,playlist.id,body.colour]);}
    if(body.folder!==undefined){const folder=body.folder===""?"":pathOf(body.folder);if(folder.length>80)throw new DriveError(400,"Folder name too long.");await enforceConfiguredAccess(db,owner,"music.playlistFolders");if(folder){const parts=folder.split("/");for(let i=1;i<=parts.length;i++)await db.query("INSERT INTO media_playlist_folders(owner_id,kind,path) VALUES($1,$2,$3) ON CONFLICT DO NOTHING",[owner,playlist.kind,parts.slice(0,i).join("/")]);}await db.query("UPDATE media_playlists SET folder_label=$3 WHERE owner_id=$1 AND id=$2",[owner,playlist.id,folder]);}
    if(body.artwork!==undefined){const artwork=body.artwork===null?null:folderId(body.artwork,"artwork");if(artwork&&!(await searchFileMedia(db,owner,[artwork])).get(artwork)?.image_preview)throw new DriveError(400,"Choose an owned image.");await enforceConfiguredAccess(db,owner,"music.playlistArtwork");await db.query("UPDATE media_playlists SET artwork_id=$3 WHERE owner_id=$1 AND id=$2",[owner,playlist.id,artwork]);}
    if(body.rule!==undefined){const rule=body.rule as SmartRule|null;if(playlist.kind!=="audio")throw new DriveError(400,"Music playlists only.");if(rule!==null){if(!rule||typeof rule!=="object")throw new DriveError(400,"Invalid smart rule.");if(rule.preset==="similar"&&(typeof rule.value!=="string"||!rule.value.trim()||rule.value.length>100))throw new DriveError(400,"Enter a seed artist.");const conditions=rule.conditions??(rule.field?[{field:rule.field,operator:"equals",value:rule.value}]:[]);if(!Array.isArray(conditions)||conditions.length>8||(!conditions.length&&!rule.preset)||rule.match!==undefined&&!["all","any"].includes(rule.match)||rule.preset!==undefined&&!["recent","popular","daily","rediscover","weekly","annual","similar"].includes(rule.preset))throw new DriveError(400,"Invalid smart rule.");for(const x of conditions){if(!x||!["artist","album","genre","year","decade","added","lastPlayed","plays","mood"].includes(x.field)||!["equals","contains","gte","lte"].includes(x.operator)||typeof x.value!=="string"||!x.value.trim()||x.value.length>100||x.field==="plays"&&!/^\d{1,9}$/.test(x.value)||["added","lastPlayed"].includes(x.field)&&!/^\d{4}-\d{2}-\d{2}$/.test(x.value))throw new DriveError(400,"Invalid condition.");}await enforceConfiguredAccess(db,owner,["recent","popular"].includes(rule.preset||"")&&!conditions.length?"music.playlists":"music.playlistSmart");}await db.query("UPDATE media_playlists SET smart_rule=$3::jsonb WHERE owner_id=$1 AND id=$2",[owner,playlist.id,rule===null?null:JSON.stringify(rule)]);}

    return {ok:true};
  }
  
async function spotifyTracks(url:string){
  const id=(url.match(/(?:playlist\/|playlist:)([A-Za-z0-9]{10,})/)||[])[1];
  if(!id)throw new DriveError(400,"Paste a Spotify playlist link.");
  const client=process.env.SPOTIFY_CLIENT_ID, secret=process.env.SPOTIFY_CLIENT_SECRET;
  if(client&&secret){
    const token=await fetch("https://accounts.spotify.com/api/token",{method:"POST",headers:{Authorization:"Basic "+Buffer.from(client+":"+secret).toString("base64"),"Content-Type":"application/x-www-form-urlencoded"},body:"grant_type=client_credentials"});
    const auth=await token.json() as {access_token?:string};
    if(!auth.access_token)throw new DriveError(502,"Spotify did not authorise the import.");
    const tracks:Array<{title:string;artist:string}>=[];
    let next=`https://api.spotify.com/v1/playlists/${id}/tracks?limit=100`;
    while(next&&tracks.length<200){
      const page=await fetch(next,{headers:{Authorization:"Bearer "+auth.access_token}});
      const data=await page.json() as {items?:Array<{track?:{name?:string;artists?:Array<{name?:string}>}}>;next?:string};
      for(const item of data.items||[])if(item.track?.name)tracks.push({title:item.track.name,artist:item.track.artists?.[0]?.name||""});
      next=data.next||"";
    }
    return tracks;
  }
  const page=await fetch(`https://open.spotify.com/embed/playlist/${id}`,{headers:{"User-Agent":"OneDock"}});
  const html=await page.text();
  const found=[...html.matchAll(/"name":"([^"]{1,120})","artists":\[\{"name":"([^"]{1,120})"/g)].slice(0,200).map(m=>({title:m[1],artist:m[2]}));
  if(!found.length)throw new DriveError(502,"Spotify playlist could not be read. Add Spotify API keys or paste a public playlist link.");
  return found;
}
function loose(value:string){return value.toLowerCase().replace(/\([^)]*\)/g,"").replace(/[^a-z0-9]+/g," ").trim();}

  if(action==="import-spotify-playlist"){
    const tracks=await spotifyTracks(String(body.url||""));
    const library=await db.query<{id:string;name:string;title:string;artist:string}>("SELECT f.id,f.name,COALESCE(m.tags->>'title',f.name) AS title,COALESCE(m.tags->>'artist','') AS artist FROM files f JOIN LATERAL (SELECT id FROM file_versions WHERE owner_id=f.owner_id AND file_id=f.id ORDER BY revision DESC NULLS LAST,created_at DESC,id DESC LIMIT 1) v ON true LEFT JOIN music_track_metadata m ON m.owner_id=f.owner_id AND m.file_id=f.id AND m.version_id=v.id WHERE f.owner_id=$1 AND f.deleted_at IS NULL",[owner]);
    const available=await playablePlaylistFiles(db,owner,library.rows.map(r=>r.id),"audio");
    const ids:string[]=[];const missing:string[]=[];
    for(const track of tracks){
      const title=loose(track.title), artist=loose(track.artist);
      const hit=library.rows.find(row=>available.has(row.id)&&loose(row.title).includes(title)&&(!artist||loose(row.artist).includes(artist)||loose(row.name).includes(artist)));
      if(hit&&!ids.includes(hit.id))ids.push(hit.id);else missing.push(`${track.artist} - ${track.title}`);
    }
    if(!ids.length)throw new DriveError(404,"No Spotify tracks matched files already in OneDock.");
    const created=await changePlaylist(db,owner,"create-playlist",{kind:"audio",name:String(body.name||"Spotify import").slice(0,80)}) as {playlist:Playlist};
    for(let i=0;i<ids.length;i+=100)await changePlaylist(db,owner,"add-playlist-file",{id:created.playlist.id,fileIds:ids.slice(i,i+100)});
    return {matched:ids.length,missing:missing.slice(0,20),missingCount:missing.length};
  }
if(action==="import-playlist"||action==="preview-playlist-import"){if(typeof body.m3u!=="string"||body.m3u.length>60000)throw new DriveError(400,"Invalid M3U file.");if(action==="import-playlist")await checkConfiguredAccess(db,owner,"music.playlistImport");const names=body.m3u.replace(/^\uFEFF/,"").split(/\r?\n/).map(x=>x.trim()).filter(x=>x&&!x.startsWith("#")).slice(0,200).map(x=>/^[a-z]+:\/\//i.test(x)?x:x.split(/[\\/]/).pop()!);const {rows}=await db.query<{id:string;name:string}>("SELECT id,name FROM files WHERE owner_id=$1 AND deleted_at IS NULL AND name=ANY($2::text[])",[owner,names]);const available=await playablePlaylistFiles(db,owner,rows.map(r=>r.id),playlist.kind);const current=await db.query("SELECT file_id FROM media_playlist_items WHERE owner_id=$1 AND playlist_id=$2",[owner,playlist.id]);const seen=new Set(current.rows.map(x=>x.file_id));const ids:string[]=[];const report=names.map(name=>{const matches=rows.filter(r=>r.name===name&&available.has(r.id));let status="missing";if(matches.length>1)status="ambiguous";else if(matches.length===1){const id=matches[0].id;if(seen.has(id))status="duplicate";else{seen.add(id);ids.push(id);status="ready";}}return {name,status};});if(action==="preview-playlist-import")return {report};if(playlist.smart_rule)throw new DriveError(400,"Choose a manual playlist.");if(!ids.length)throw new DriveError(400,"No new matching tracks.");await enforceConfiguredAccess(db,owner,"music.playlistImport");for(let i=0;i<ids.length;i+=100)await changePlaylist(db,owner,"add-playlist-file",{id:playlist.id,fileIds:ids.slice(i,i+100)});return {report};}
  if(action==="export-playlist"){await enforceConfiguredAccess(db,owner,"music.playlistExport");const details=await playlistDetails(db,owner,playlist.id);const clean=(v:unknown)=>String(v??"").replace(/[\r\n]/g," ");const tracks=details.items.filter(i=>i.available);if(body.format==="csv"){const cell=(v:unknown)=>'"'+clean(v).replace(/^[=+@-]/,"'$&").replace(/"/g,'""')+'"';return {csv:["Filename,Title,Artist,Album,Year",...tracks.map(i=>[i.name,i.tags?.title,i.tags?.artist,i.tags?.album,i.tags?.year].map(cell).join(","))].join("\r\n")};}return {m3u:"#EXTM3U\n"+tracks.map(i=>(body.format==="extended"?"#EXTINF:-1,"+clean([i.tags?.artist,i.tags?.title||i.name].filter(Boolean).join(" - "))+"\n":"")+clean(i.name)).join("\n")+"\n"};}
  if(action==="playlist-mixed-order"){if(playlist.smart_rule||playlist.kind!=="audio"||!Array.isArray(body.order)||body.order.length>400)throw new DriveError(400,"Invalid mixed order.");const details=await playlistDetails(db,owner,playlist.id);const allowed=new Set([...details.items.map(t=>t.id),...details.audius.map(t=>t.track_id.startsWith("flow:")?t.track_id:"audius:"+t.track_id)]);if(body.order.length!==allowed.size||new Set(body.order).size!==allowed.size||body.order.some(x=>!allowed.has(x)))throw new DriveError(400,"Playlist changed; refresh and retry.");await db.query("UPDATE media_playlists SET mixed_order=$3::jsonb WHERE id=$1 AND owner_id=$2",[playlist.id,owner,JSON.stringify(body.order)]);return {ok:true};}
  if(action==="playlist-audius"){if(playlist.kind!=="audio"||playlist.smart_rule)throw new DriveError(400,"Choose a manual music playlist.");await checkConfiguredAccess(db,owner,"music.playlists");const track=String(body.trackId||"");if(track.startsWith("flow:")){const version=folderId(track.slice(5),"version");if(body.remove===true){await db.query("DELETE FROM playlist_audius_tracks WHERE playlist_id=$1 AND track_id=$2",[playlist.id,track]);return {ok:true};}const {rows:[published]}=await db.query("SELECT p.title,p.artist FROM flow_uploads p JOIN file_versions v ON v.id=p.version_id JOIN files f ON f.id=v.file_id AND f.owner_id=v.owner_id JOIN storage_objects o ON o.id=v.object_id AND o.owner_id=v.owner_id WHERE p.version_id=$1 AND f.deleted_at IS NULL AND o.provider='r2'",[version]);if(!published)throw new DriveError(404,"Published track unavailable.");const count=await db.query("SELECT count(*)::int AS n FROM playlist_audius_tracks WHERE playlist_id=$1 AND track_id<>$2",[playlist.id,track]);if(count.rows[0].n>=200)throw new DriveError(409,"Track limit reached.");await db.query("INSERT INTO playlist_audius_tracks(playlist_id,track_id,title,artist) VALUES($1,$2,$3,$4) ON CONFLICT DO NOTHING",[playlist.id,track,published.title,published.artist]);return {ok:true};}if(!/^[A-Za-z0-9]{1,64}$/.test(track))throw new DriveError(400,"Invalid Audius track.");if(body.remove===true)await db.query("DELETE FROM playlist_audius_tracks WHERE playlist_id=$1 AND track_id=$2",[playlist.id,track]);else{const response=await fetch("https://api.audius.co/v1/tracks/"+encodeURIComponent(track),{signal:AbortSignal.timeout(10000),redirect:"error"});if(!response.ok)throw new DriveError(409,"Audius track unavailable.");const payload=await response.json() as {data?:{id?:string;title?:string;user?:{name?:string};is_streamable?:boolean;is_unlisted?:boolean;is_delete?:boolean;stream_conditions?:unknown}};const verified=payload.data;if(!verified||verified.id!==track||verified.is_streamable===false||verified.is_unlisted||verified.is_delete||verified.stream_conditions)throw new DriveError(409,"Audius track unavailable for public streaming.");const count=await db.query("SELECT count(*)::int AS n FROM playlist_audius_tracks WHERE playlist_id=$1",[playlist.id]);if(count.rows[0].n>=200)throw new DriveError(409,"Audius track limit reached.");await db.query("INSERT INTO playlist_audius_tracks(playlist_id,track_id,title,artist) VALUES($1,$2,$3,$4) ON CONFLICT DO NOTHING",[playlist.id,track,String(verified.title||"Audius track").slice(0,200),String(verified.user?.name||"").slice(0,200)]);}return {ok:true};}
  if(action==="playlist-backup-restore"){await enforceConfiguredAccess(db,owner,"music.playlistHistory");const backup=body.backup as {version?:number;kind?:string;files?:unknown[];audius?:{track_id:string}[];settings?:Record<string,unknown>};if(!backup||![1,2].includes(backup.version||0)||backup.kind!==playlist.kind||!Array.isArray(backup.files)||backup.files.length>200||backup.files.some(x=>typeof x!=="string"||/[\r\n]/.test(x))||playlist.smart_rule)throw new DriveError(400,"Invalid playlist backup.");const {rows}=await db.query<{id:string;name:string}>("SELECT id,name FROM files WHERE owner_id=$1 AND deleted_at IS NULL AND name=ANY($2::text[])",[owner,backup.files]);const available=await playablePlaylistFiles(db,owner,rows.map(r=>r.id),playlist.kind);const ids=[...new Set(backup.files.flatMap(name=>{const matches=rows.filter(r=>r.name===name&&available.has(r.id));return matches.length===1?[matches[0].id]:[];}))];for(let i=0;i<ids.length;i+=100)await changePlaylist(db,owner,"add-playlist-file",{id:playlist.id,fileIds:ids.slice(i,i+100)});if(Array.isArray(backup.audius)&&backup.audius.length<=200)for(const t of backup.audius)await changePlaylist(db,owner,"playlist-audius",{id:playlist.id,trackId:t.track_id});if(backup.settings&&typeof backup.settings.shuffle==="boolean"&&[0,1,2].includes(Number(backup.settings.repeat)))await db.query("UPDATE media_playlists SET playback_settings=$3::jsonb WHERE owner_id=$1 AND id=$2",[owner,playlist.id,JSON.stringify({shuffle:backup.settings.shuffle,repeat:Number(backup.settings.repeat)})]);return {ok:true};}
  if(action==="playlist-backup"){await enforceConfiguredAccess(db,owner,"music.playlistHistory");const details=await playlistDetails(db,owner,playlist.id);return {backup:{version:2,name:playlist.name,kind:playlist.kind,files:details.items.filter(i=>i.available).map(i=>i.name),audius:details.audius,settings:details.playback_settings}};}
  if(action==="duplicate-playlist"||action==="merge-playlist"){
    const source=action==="merge-playlist"?await findPlaylist(db,owner,folderId(body.sourceId,"playlist")):playlist;
    if(source.kind!==playlist.kind)throw new DriveError(400,"Playlist types must match.");
    const details=await playlistDetails(db,owner,source.id);
    const ids=details.items.filter(i=>i.available).map(i=>i.id);
    if(action==="merge-playlist"){await enforceConfiguredAccess(db,owner,"music.playlistMerge");if(ids.length)for(let i=0;i<ids.length;i+=100)await changePlaylist(db,owner,"add-playlist-file",{id:playlist.id,fileIds:ids.slice(i,i+100)});return {ok:true};}
    const created=await changePlaylist(db,owner,"create-playlist",{kind:playlist.kind,name:body.name}) as {playlist:Playlist};
    for(let i=0;i<ids.length;i+=100)await changePlaylist(db,owner,"add-playlist-file",{id:created.playlist.id,fileIds:ids.slice(i,i+100)});
    return created;
  }
  if (action === "rename-playlist") {
    const name = typeof body.name === "string" ? body.name.trim().normalize("NFC") : "";
    if (!name || [...name].length > 80 || /[\x00-\x1f\x7f]/.test(name)) throw new DriveError(400, "Use a playlist name of 1 to 80 characters.");
    const duplicate = await db.query("SELECT 1 FROM media_playlists WHERE owner_id = $1 AND kind = $2 AND lower(name) = lower($3) AND id <> $4", [owner, playlist.kind, name, playlist.id]);
    if (duplicate.rowCount) throw new DriveError(409, "A playlist with this name already exists.");
    await db.query("UPDATE media_playlists SET name = $3, modified_at=now() WHERE owner_id = $1 AND id = $2", [owner, playlist.id, name]);
    return {ok: true};
  }
  if (action === "reorder-playlist") {
    if (!Array.isArray(body.fileIds) || body.fileIds.length > maxEntries) throw new DriveError(400, "Choose a valid playlist order.");
    const ids = body.fileIds.map(id => folderId(id, "file"));
    const {rows} = await db.query<{file_id: string}>("SELECT file_id FROM media_playlist_items WHERE owner_id = $1 AND playlist_id = $2", [owner, playlist.id]);
    const existing = new Set(rows.map(row => row.file_id));
    if (ids.length !== existing.size || new Set(ids).size !== ids.length || ids.some(id => !existing.has(id))) throw new DriveError(409, "Playlist changed. Reload and try again.");
    await db.query("DELETE FROM media_playlist_items WHERE owner_id = $1 AND playlist_id = $2", [owner, playlist.id]);
    await db.query("INSERT INTO media_playlist_items (owner_id, playlist_id, file_id) SELECT $1, $2, file_id FROM unnest($3::uuid[]) WITH ORDINALITY AS items(file_id, ordinal) ORDER BY ordinal", [owner, playlist.id, ids]);
    return {ok: true};
  }
  if (action === "delete-playlist") {
    await db.query("DELETE FROM media_playlists WHERE owner_id = $1 AND id = $2", [owner, playlist.id]);
    return {ok: true};
  }
  if (action === "remove-playlist-file") {
    const id = folderId(body.fileId, "file");
    await db.query(`
      DELETE FROM media_playlist_items WHERE owner_id = $1 AND playlist_id = $2 AND file_id = $3`,
    [owner, playlist.id, id]);
    return {ok: true};
  }
  const selection = body.fileIds === undefined ? [body.fileId] : body.fileIds;
  if (!Array.isArray(selection) || !selection.length || selection.length > 100) {
    throw new DriveError(400, "Select between 1 and 100 files.");
  }
  const ids = [...new Set(selection.map(id => folderId(id, "file")))];
  const {rows} = await db.query<{file_id: string}>(`
    SELECT file_id FROM media_playlist_items WHERE owner_id = $1 AND playlist_id = $2`, [owner, playlist.id]);
  const existing = new Set(rows.map(row => row.file_id));
  const additions = ids.filter(id => !existing.has(id));
  if (!additions.length) return {ok: true};
  if (existing.size + additions.length > maxEntries) throw new DriveError(409, "A playlist can hold up to 200 files.");
  const available = await playablePlaylistFiles(db, owner, additions, playlist.kind);
  if (available.size !== additions.length) throw new DriveError(404, "One or more files are unavailable for this playlist.");
  await db.query(`
    INSERT INTO media_playlist_items (owner_id, playlist_id, file_id)
    SELECT $1, $2, file_id FROM unnest($3::uuid[]) WITH ORDINALITY AS files(file_id, ordinal)
    ORDER BY ordinal`, [owner, playlist.id, additions]);
  return {ok: true};
}
