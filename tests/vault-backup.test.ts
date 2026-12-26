import test from "node:test";
import assert from "node:assert/strict";
import type {PoolClient} from "pg";
import type {FileStorage} from "../apps/api/drive-files.ts";
import {createVaultShieldBackup,restoreVaultShieldBackup} from "../apps/api/vault.ts";

const owner="aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa";
const backupId="bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb";
const fileId="cccccccc-cccc-4ccc-8ccc-cccccccccccc";
const asBuffer=(length:number,fill:number)=>Buffer.alloc(length,fill);
const account={salt:asBuffer(16,1),check_iv:asBuffer(12,2),check_ciphertext:asBuffer(27,3)};
const currentFiles=[
  {id:fileId,metadata_iv:asBuffer(12,4),metadata_ciphertext:asBuffer(24,5),content_iv:asBuffer(12,6),
    ciphertext:asBuffer(32,7),object_key:null,object_bytes:null,created_at:new Date("2026-12-14T10:00:00.000Z")},
  {id:"dddddddd-dddd-4ddd-8ddd-dddddddddddd",metadata_iv:asBuffer(12,8),metadata_ciphertext:asBuffer(24,9),
    content_iv:asBuffer(12,10),ciphertext:null,object_key:"vault/source/object",object_bytes:48,
    created_at:new Date("2026-12-14T11:00:00.000Z")},
];

function fakeDb(handler:(sql:string,params:unknown[])=>Promise<unknown>|unknown){
  return {query:async(sql:string,params:unknown[]=[])=>(await handler(sql,params))} as unknown as PoolClient;
}

test("Shield recovery point copies encrypted inline and object-backed files to independent backup objects",async()=>{
  const uploaded:{key:string;bytes:Uint8Array}[]=[];
  const copied:{source:string;target:string}[]=[];
  const db=fakeDb((sql,params)=>{
    if(sql.includes("SELECT salt,check_iv,check_ciphertext FROM vault_accounts"))return {rows:[account]};
    if(sql.includes("FROM vault_files WHERE owner_id=$1 ORDER BY created_at,id"))return {rows:currentFiles};
    if(sql.includes("INSERT INTO vault_shield_backups"))return {rows:[{
      id:params[1],kind:params[2],created_at:new Date("2026-12-14T12:00:00.000Z"),file_count:params[6],total_bytes:params[7],
    }]};
    if(sql.includes("INSERT INTO vault_shield_backup_files")){
      const rows=JSON.parse(String(params[2]));
      assert.equal(rows.length,2);
      assert.equal(rows[0].metadata_iv,currentFiles[0].metadata_iv.toString("hex"));
      assert.equal(rows[0].content_iv,currentFiles[0].content_iv.toString("hex"));
      assert.equal(rows[0].object_bytes,32);
      return {rowCount:2};
    }
    if(sql.includes("SELECT id FROM vault_shield_backups"))return {rows:[]};
    throw Error("Unexpected database query: "+sql);
  });
  const storage={
    upload:async(key:string,bytes:Uint8Array)=>{uploaded.push({key,bytes});},
    copyInstaller:async(source:string,target:string)=>{copied.push({source,target});},
    remove:async()=>{},
    downloadUrl:async()=>"",
    begin:async()=>"",
    complete:async()=>{},
    abort:async()=>{},
    uploadPart:async()=>({partNumber:1,etag:"etag"}),
    mediaUrl:async()=>""
  } as unknown as FileStorage;

  const result=await createVaultShieldBackup(db,owner,storage);
  assert.equal(result.created,true);
  assert.equal(result.backup.file_count,2);
  assert.equal(result.backup.total_bytes,80);
  assert.equal(uploaded.length,1);
  assert.deepEqual([...uploaded[0].bytes], [...currentFiles[0].ciphertext!]);
  assert.equal(copied.length,1);
  assert.equal(copied[0].source,"vault/source/object");
  assert.match(copied[0].target,new RegExp("^vault-backups/"+owner+"/"+result.backup.id+"/"));
});

test("daily Shield recovery is idempotent within the 24-hour window",async()=>{
  const recent={id:backupId,kind:"daily",created_at:new Date("2026-12-14T12:00:00.000Z"),file_count:2,total_bytes:"80"};
  const db=fakeDb(sql=>{
    if(sql.includes("SELECT salt,check_iv,check_ciphertext FROM vault_accounts"))return {rows:[account]};
    if(sql.includes("kind='daily'"))return {rows:[recent]};
    throw Error("Daily recovery should not copy or insert files.");
  });
  const storage={upload:async()=>{throw Error("No copy expected");},remove:async()=>{},downloadUrl:async()=>""} as unknown as FileStorage;
  const result=await createVaultShieldBackup(db,owner,storage,"daily");
  assert.equal(result.created,false);
  assert.equal(result.backup.id,backupId);
  assert.equal(result.backup.total_bytes,80);
});

test("Shield restore recreates a missing Vault using the selected encrypted recovery point",async()=>{
  const restored:{id:string;metadata_iv:string;metadata_ciphertext:string;content_iv:string;object_key:string;object_bytes:number}[]=[];
  const backupFile={file_id:fileId,metadata_iv:asBuffer(12,4),metadata_ciphertext:asBuffer(24,5),
    content_iv:asBuffer(12,6),object_key:"vault-backups/"+owner+"/"+backupId+"/"+fileId+"/object",
    object_bytes:32,file_created_at:new Date("2026-12-14T10:00:00.000Z")};
  const db=fakeDb((sql,params)=>{
    if(sql.includes("FROM vault_shield_backups WHERE owner_id=$1 AND id=$2 FOR SHARE"))return {rows:[{
      id:backupId,vault_salt:account.salt,vault_check_iv:account.check_iv,vault_check_ciphertext:account.check_ciphertext,
      file_count:1,total_bytes:"32",
    }]};
    if(sql.includes("FROM vault_shield_backup_files WHERE owner_id=$1 AND backup_id=$2"))return {rows:[backupFile]};
    if(sql.includes("SELECT owner_id FROM vault_accounts WHERE owner_id=$1 FOR UPDATE"))return {rows:[]};
    if(sql.includes("INSERT INTO vault_accounts(owner_id,salt,check_iv,check_ciphertext)"))return {rowCount:1};
    if(sql.includes("DELETE FROM vault_files WHERE owner_id=$1 RETURNING object_key"))return {rows:[]};
    if(sql.includes("INSERT INTO vault_files(owner_id,id,metadata_iv,metadata_ciphertext,content_iv,ciphertext,object_key,object_bytes,created_at)")){
      restored.push(...JSON.parse(String(params[1])));
      return {rowCount:restored.length};
    }
    throw Error("Unexpected database query: "+sql);
  });
  const storage={remove:async()=>{},upload:async()=>{},downloadUrl:async()=>""} as unknown as FileStorage;
  const result=await restoreVaultShieldBackup(db,owner,storage,{backupId});
  assert.equal(result.ok,true);
  assert.equal(result.fileCount,1);
  assert.equal(result.safetyBackupId,undefined);
  assert.equal(restored.length,1);
  assert.equal(restored[0].id,fileId);
  assert.equal(restored[0].object_key,backupFile.object_key);
  assert.equal(restored[0].metadata_iv,backupFile.metadata_iv.toString("hex"));
});
