import {S3Client,PutObjectCommand,GetObjectCommand,CopyObjectCommand,DeleteObjectCommand,HeadObjectCommand,CreateMultipartUploadCommand,UploadPartCommand,UploadPartCopyCommand,CompleteMultipartUploadCommand,AbortMultipartUploadCommand} from "@aws-sdk/client-s3";
import {getSignedUrl} from "@aws-sdk/s3-request-presigner";
export type Part={partNumber:number;etag:string};
export interface Storage {upload(key:string,body:Uint8Array,contentType?:string):Promise<void>;download(key:string):Promise<Uint8Array>;downloadUrl(key:string,filename?:string,expiresIn?:number):Promise<string>;remove(key:string):Promise<void>;size(key:string):Promise<number|undefined>;begin(key:string):Promise<string>;partUrl(key:string,id:string,part:number):Promise<string>;complete(key:string,id:string,parts:Part[]):Promise<void>;abort(key:string,id:string):Promise<void>;}
export function orderedParts(parts:Part[]){if(!parts.length||parts.length>10000)throw new Error("Invalid parts");const sorted=[...parts].sort((a,b)=>a.partNumber-b.partNumber);if(sorted.some((p,i)=>p.partNumber!==i+1||!p.etag.trim()))throw new Error("Invalid part sequence");return sorted;}
export class S3Storage implements Storage {
 private client:S3Client;
 private installerClient?:S3Client;
 private config:{endpoint:string;accessKeyId:string;secretAccessKey:string;bucket:string;region?:string};
 constructor(config:{endpoint:string;accessKeyId:string;secretAccessKey:string;bucket:string;region?:string}){this.config=config;this.client=new S3Client({region:config.region??"auto",endpoint:config.endpoint,credentials:{accessKeyId:config.accessKeyId,secretAccessKey:config.secretAccessKey}});}
 async upload(key:string,body:Uint8Array,contentType?:string){await this.client.send(new PutObjectCommand({Bucket:this.config.bucket,Key:key,Body:body,ContentType:contentType}),{abortSignal:AbortSignal.timeout(30_000)});}
 async installerUploadUrl(key: string, bytes: number) {
  this.installerClient ??= new S3Client({
   region: this.config.region ?? "auto", endpoint: this.config.endpoint,
   credentials: {accessKeyId:this.config.accessKeyId, secretAccessKey:this.config.secretAccessKey},
   requestChecksumCalculation: "WHEN_REQUIRED",
  });
  return getSignedUrl(this.installerClient, new PutObjectCommand({
   Bucket: this.config.bucket, Key: key, ContentLength: bytes,
  }), {expiresIn: 600, signableHeaders: new Set(["content-length"])});
 }
 async copyInstaller(sourceKey: string, key: string) {
  const source = [this.config.bucket, ...sourceKey.split("/")].map(encodeURIComponent).join("/");
  await this.client.send(new CopyObjectCommand({Bucket: this.config.bucket, Key: key, CopySource: source}),
   {abortSignal: AbortSignal.timeout(90_000)});
 }
 async download(key:string):Promise<Uint8Array>{const result=await this.client.send(new GetObjectCommand({Bucket:this.config.bucket,Key:key}),{abortSignal:AbortSignal.timeout(30_000)});if(!result.Body)throw new Error("Stored document is empty");return result.Body.transformToByteArray();}
 async downloadUrl(key: string, filename?: string, expiresIn = 5) {
  const encoded = filename && encodeURIComponent(filename).replace(/['()*]/g, char => "%" + char.charCodeAt(0).toString(16));
  const lifetime = Number.isFinite(expiresIn) ? Math.min(3600, Math.max(5, Math.floor(expiresIn))) : 5;
  return getSignedUrl(this.client, new GetObjectCommand({
   Bucket: this.config.bucket,
   Key: key,
   ResponseContentType: filename ? "application/octet-stream" : undefined,
   ResponseContentDisposition: encoded ? `attachment; filename=\"${encoded}\"; filename*=UTF-8''${encoded}` : undefined,
  }), {expiresIn: lifetime});
 }
 async mediaUrl(key: string, contentType: string) {
  return getSignedUrl(this.client, new GetObjectCommand({
   Bucket: this.config.bucket,
   Key: key,
   ResponseContentType: contentType,
   ResponseContentDisposition: "inline",
  }), {expiresIn: 900});
 }
 async remove(key:string){await this.client.send(new DeleteObjectCommand({Bucket:this.config.bucket,Key:key}),{abortSignal:AbortSignal.timeout(10_000)});}
 async size(key:string){return (await this.client.send(new HeadObjectCommand({Bucket:this.config.bucket,Key:key}))).ContentLength;}
 async begin(key:string){const r=await this.client.send(new CreateMultipartUploadCommand({Bucket:this.config.bucket,Key:key}),{abortSignal:AbortSignal.timeout(30_000)});if(!r.UploadId)throw new Error("Missing upload ID");return r.UploadId;}
 async uploadPart(key: string, id: string, partNumber: number, body: Uint8Array) {
  const result = await this.client.send(new UploadPartCommand({
   Bucket: this.config.bucket, Key: key, UploadId: id, PartNumber: partNumber, Body: body,
  }), {abortSignal: AbortSignal.timeout(90_000)});
  if (!result.ETag) throw new Error("Missing part ETag");
  return {partNumber, etag: result.ETag};
 }
 async copyPart(key:string,id:string,partNumber:number,sourceKey:string,start:number,end:number):Promise<Part> {
  const source = [this.config.bucket,...sourceKey.split("/")].map(encodeURIComponent).join("/");
  const result = await this.client.send(new UploadPartCopyCommand({
   Bucket:this.config.bucket,Key:key,UploadId:id,PartNumber:partNumber,
   CopySource:source,CopySourceRange:"bytes="+start+"-"+end,
  }),{abortSignal:AbortSignal.timeout(90_000)});
  if (!result.CopyPartResult?.ETag) throw new Error("Missing copied part ETag");
  return {partNumber,etag:result.CopyPartResult.ETag};
 }
 async partUrl(key:string,id:string,part:number){if(!Number.isInteger(part)||part<1||part>10000)throw new Error("Invalid part");return getSignedUrl(this.client,new UploadPartCommand({Bucket:this.config.bucket,Key:key,UploadId:id,PartNumber:part}),{expiresIn:300});}
 async complete(key:string,id:string,parts:Part[]){await this.client.send(new CompleteMultipartUploadCommand({Bucket:this.config.bucket,Key:key,UploadId:id,MultipartUpload:{Parts:orderedParts(parts).map(p=>({PartNumber:p.partNumber,ETag:p.etag}))}}),{abortSignal:AbortSignal.timeout(90_000)});}
 async abort(key:string,id:string){await this.client.send(new AbortMultipartUploadCommand({Bucket:this.config.bucket,Key:key,UploadId:id}),{abortSignal:AbortSignal.timeout(15_000)});}
}
