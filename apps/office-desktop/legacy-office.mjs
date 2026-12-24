import {execFile} from "node:child_process";
import {access, mkdir, mkdtemp, readFile, rm, stat, writeFile} from "node:fs/promises";
import {tmpdir} from "node:os";
import {extname, isAbsolute, join} from "node:path";
import {pathToFileURL} from "node:url";
import {promisify} from "node:util";

const formats = new Map([
  [".doc", "docx:Office Open XML Text"],
  [".xls", "xlsx:Calc MS Excel 2007 XML"],
  [".ppt", "pptx:Impress MS PowerPoint 2007 XML"],
]);
const compoundFile = Buffer.from("d0cf11e0a1b11ae1", "hex");
export const maxOfficeBytes = 5_000_000;
export const legacyExtensions = [...formats.keys()];
const exec = promisify(execFile);

export async function findLibreOffice() {
  const roots = [process.env.ProgramW6432, process.env.ProgramFiles, process.env["ProgramFiles(x86)"]];
  for (const root of new Set(roots)) {
    if (!root || !isAbsolute(root)) continue;
    for (const name of ["soffice.com", "soffice.exe"]) {
      const file = join(root, "LibreOffice", "program", name);
      try {
        await access(file);
        return file;
      } catch { /* Try the next standard installation location. */ }
    }
  }
  return null;
}

export async function convertLocalOffice(name, input, executable) {
  const extension = extname(name).toLowerCase();
  const filter = formats.get(extension);
  if (!filter) return {name, bytes: input};
  if (input.length > maxOfficeBytes) throw Error("Choose an Office file up to 5 MB.");
  if (!input.subarray(0,8).equals(compoundFile)) {
    throw Error("This file is not a supported binary Office document. Check its format in LibreOffice.");
  }
  const dir = await mkdtemp(join(tmpdir(), "zunko-office-"));
  try {
    const profile = join(dir, "profile");
    await mkdir(join(profile, "user"), {recursive:true});
    await writeFile(join(profile,"user","registrymodifications.xcu"), `<?xml version="1.0" encoding="UTF-8"?>
<oor:items xmlns:oor="http://openoffice.org/2001/registry">
<item oor:path="/org.openoffice.Office.Common/Security/Scripting">
<prop oor:name="DisableMacrosExecution" oor:op="fuse"><value>true</value></prop>
<prop oor:name="MacroSecurityLevel" oor:op="fuse"><value>3</value></prop>
<prop oor:name="BlockUntrustedRefererLinks" oor:op="fuse"><value>true</value></prop>
</item>
</oor:items>`);
    const source = join(dir, "source" + extension);
    await writeFile(source,input,{mode:0o600});
    const modern = filter.split(":")[0];
    const output = join(dir, "source." + modern);
    try {
      await exec(executable, ["-env:UserInstallation=" + pathToFileURL(profile).href, "--headless",
        "--norestore","--convert-to",filter,"--outdir",dir,source], {
        windowsHide:true, timeout:30_000, killSignal:"SIGKILL", maxBuffer:64 * 1024,
      });
    } catch {
      throw Error("LibreOffice could not convert this file. Check that it opens and is unlocked.");
    }
    const result = await stat(output).catch(() => null);
    if (!result?.isFile()) throw Error("LibreOffice did not produce a converted file. Check that the original is unlocked.");
    if (result.size > maxOfficeBytes) throw Error("The converted file exceeds the 5 MB Office import limit.");
    const bytes = await readFile(output);
    if (!bytes.subarray(0,4).equals(Buffer.from([80,75,3,4]))) throw Error("LibreOffice returned an invalid Office file.");
    return {name:name.slice(0,-extension.length) + "." + modern,bytes,converted:true};
  } finally {
    await rm(dir,{recursive:true,force:true,maxRetries:3,retryDelay:100}).catch(() => {});
  }
}
