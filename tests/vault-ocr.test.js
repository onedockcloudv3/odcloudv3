import test from "node:test";
import assert from "node:assert/strict";
import {supportsVaultOcr} from "../apps/web/vault-ocr.js";

test("Vault OCR recognises supported document image and PDF formats",()=>{
  for(const name of ["passport.pdf","scan.PNG","receipt.jpg","photo.jpeg","document.webp","form.bmp","archive.tif","archive.tiff"]){
    assert.equal(supportsVaultOcr(name),true,name);
  }
});

test("Vault OCR accepts supported image MIME types when an extension is absent",()=>{
  assert.equal(supportsVaultOcr("scan","image/png"),true);
  assert.equal(supportsVaultOcr("scan","image/jpeg"),true);
  assert.equal(supportsVaultOcr("scan","image/tiff"),true);
});

test("Vault OCR excludes unsupported and non-document formats",()=>{
  for(const name of ["report.docx","spreadsheet.xlsx","music.mp3","archive.zip","unknown"]){
    assert.equal(supportsVaultOcr(name),false,name);
  }
  assert.equal(supportsVaultOcr("video","video/mp4"),false);
});
