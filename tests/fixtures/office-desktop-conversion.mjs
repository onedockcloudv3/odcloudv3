import assert from "node:assert/strict";
import {execFile} from "node:child_process";
import {mkdtemp,readFile,rm,writeFile} from "node:fs/promises";
import {tmpdir} from "node:os";
import {join} from "node:path";
import {pathToFileURL} from "node:url";
import {promisify} from "node:util";
import {convertLocalOffice,findLibreOffice} from "../../apps/office-desktop/legacy-office.mjs";

const executable = await findLibreOffice();
assert.ok(executable,"LibreOffice was not detected");
const dir = await mkdtemp(join(tmpdir(),"zunko-legacy-fixtures-"));
const exec = promisify(execFile);
try {
  const samples = [
    {source:"sample.html",content:"<html><body>Legacy Writer sample</body></html>",legacy:"doc:MS Word 97",modern:"docx"},
    {source:"sample.csv",content:"Legacy Calc sample,42\n",legacy:"xls:MS Excel 97",modern:"xlsx"},
    {source:"sample.fodp",content:`<?xml version="1.0" encoding="UTF-8"?>
<office:document xmlns:office="urn:oasis:names:tc:opendocument:xmlns:office:1.0" xmlns:draw="urn:oasis:names:tc:opendocument:xmlns:drawing:1.0" xmlns:text="urn:oasis:names:tc:opendocument:xmlns:text:1.0" xmlns:svg="urn:oasis:names:tc:opendocument:xmlns:svg-compatible:1.0" office:mimetype="application/vnd.oasis.opendocument.presentation" office:version="1.2">
<office:body><office:presentation><draw:page draw:name="Slide"><draw:frame svg:x="1cm" svg:y="1cm" svg:width="10cm" svg:height="3cm"><draw:text-box><text:p>Legacy Slides sample</text:p></draw:text-box></draw:frame></draw:page></office:presentation></office:body>
</office:document>`,legacy:"ppt:MS PowerPoint 97",modern:"pptx"},
  ];
  for (const sample of samples) {
    const path = join(dir,sample.source);
    await writeFile(path,sample.content);
    await exec(executable,["-env:UserInstallation="+pathToFileURL(join(dir,"profile")).href,"--headless",
      "--convert-to",sample.legacy,"--outdir",dir,path],{timeout:30_000,windowsHide:true});
    const name = "sample." + sample.legacy.split(":")[0];
    const original = await readFile(join(dir,name));
    const result = await convertLocalOffice(name,original,executable);
    assert.equal(result.name,"sample."+sample.modern);
    assert.equal(result.converted,true);
    assert.deepEqual(result.bytes.subarray(0,4),Buffer.from([80,75,3,4]));
    assert.deepEqual(await readFile(join(dir,name)),original);
    console.log(name + " → " + result.name);
  }
} finally {
  await rm(dir,{recursive:true,force:true,maxRetries:3});
}
