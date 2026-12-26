import test from "node:test";
import assert from "node:assert/strict";
import {generateVaultPassword,VAULT_DOCUMENT_CATEGORIES,VAULT_RECORD_TEMPLATES,vaultDocumentCategoryLabel,vaultExpiryInfo,VAULT_EXPIRY_REMINDER_DAYS} from "../apps/web/vault-tools.js";

const predictableRandom=bytes=>{bytes.fill(7);return bytes;};

test("password generator returns requested length and includes each selected character class",()=>{
  const value=generateVaultPassword({length:32},predictableRandom);
  assert.equal(value.length,32);
  assert.match(value,/[a-z]/);
  assert.match(value,/[A-Z]/);
  assert.match(value,/[2-9]/);
  assert.match(value,/[!@#$%^&*()\-_=+\[\]{}:,.?~]/);
});

test("password generator respects disabled character classes",()=>{
  const value=generateVaultPassword({length:24,lowercase:false,uppercase:false,numbers:true,symbols:false},predictableRandom);
  assert.match(value,/^[2-9]+$/);
});

test("password generator rejects unsafe lengths and an empty character selection",()=>{
  assert.throws(()=>generateVaultPassword({length:11},predictableRandom),RangeError);
  assert.throws(()=>generateVaultPassword({length:65},predictableRandom),RangeError);
  assert.throws(()=>generateVaultPassword({lowercase:false,uppercase:false,numbers:false,symbols:false},predictableRandom),/at least one/);
});

test("document category labels safely fall back for unknown metadata",()=>{
  assert.ok(VAULT_DOCUMENT_CATEGORIES.some(item=>item.value==="identity"));
  assert.equal(vaultDocumentCategoryLabel("finance"),"Finance");
  assert.equal(vaultDocumentCategoryLabel("unexpected"),"Uncategorised");
});

test("secure record templates provide the expected categories and fields",()=>{
  assert.ok(VAULT_RECORD_TEMPLATES["bank-account"].fields.some(item=>item.key==="accountNumber"));
  assert.ok(VAULT_RECORD_TEMPLATES["identity-document"].fields.some(item=>item.key==="expiryDate"));
  assert.ok(VAULT_RECORD_TEMPLATES["insurance-policy"].fields.some(item=>item.key==="policyNumber"));
  assert.ok(VAULT_RECORD_TEMPLATES["emergency-contact"].fields.some(item=>item.key==="phone"));
});

test("document expiry reminders distinguish expired, due and future documents",()=>{
  assert.deepEqual(vaultExpiryInfo("2026-12-14",30,"2026-12-14"),{days:0,status:"due"});
  assert.deepEqual(vaultExpiryInfo("2026-12-07",30,"2026-12-14"),{days:-7,status:"expired"});
  assert.deepEqual(vaultExpiryInfo("2027-01-13",30,"2026-12-14"),{days:30,status:"due"});
  assert.deepEqual(vaultExpiryInfo("2027-01-14",30,"2026-12-14"),{days:31,status:"upcoming"});
});

test("expiry reminder preferences support no reminders and safe defaults",()=>{
  assert.deepEqual(VAULT_EXPIRY_REMINDER_DAYS,[0,1,7,14,30,60,90]);
  assert.deepEqual(vaultExpiryInfo("2027-01-14",0,"2026-12-14"),{days:31,status:"none"});
  assert.equal(vaultExpiryInfo("2027-02-30",30,"2026-12-14"),null);
  assert.equal(vaultExpiryInfo("not-a-date",30,"2026-12-14"),null);
});

test("Vault includes a secure document OCR result template",()=>{
  const template=VAULT_RECORD_TEMPLATES["document-scan"];
  assert.ok(template);
  assert.equal(template.fields.find(item=>item.key==="extractedText").maxLength,16000);
});
