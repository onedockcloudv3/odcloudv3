import test from "node:test";
import assert from "node:assert/strict";
import {embeddedMusicTags} from "../apps/api/music-tags.ts";
import {audioEngineStatus,verifyAudio} from "../apps/api/audio-integrity.ts";
import {createHash} from "node:crypto";
test("ID3v2.3 extracts title",()=>{const value=Buffer.from([3,...Buffer.from("Example title")]);const frame=Buffer.alloc(10);frame.write("TIT2");frame.writeUInt32BE(value.length,4);const header=Buffer.from([73,68,51,3,0,0,0,0,0,frame.length+value.length]);assert.equal(embeddedMusicTags(Buffer.concat([header,frame,value])).title,"Example title");});
test("invalid and truncated headers do not produce tags",()=>{for(const b of [Buffer.alloc(0),Buffer.from("ID3"),Buffer.from("fLaC"),Buffer.from("random")])assert.deepEqual(embeddedMusicTags(b),{});});
test("audio capability probe returns explicit booleans",()=>{const status=audioEngineStatus();assert.equal(typeof status.ffmpeg.available,"boolean");assert.equal(typeof status.ffprobe.available,"boolean");});
test("checksum mismatch is broken even without decoder",async()=>{const data=Buffer.from("not audio");const result=await verifyAudio("data:application/octet-stream;base64,"+data.toString("base64"),createHash("sha256").update("different").digest("hex"),data.length);assert.equal(result.status,"broken");});
