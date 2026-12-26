import test from "node:test";
import assert from "node:assert/strict";
import {readFile} from "node:fs/promises";

const [page,script,styles,navigation,server,signApi]=await Promise.all([
  readFile(new URL("../apps/web/sign.html",import.meta.url),"utf8"),
  readFile(new URL("../apps/web/sign.js",import.meta.url),"utf8"),
  readFile(new URL("../apps/web/sign.css",import.meta.url),"utf8"),
  readFile(new URL("../apps/api/navigation.ts",import.meta.url),"utf8"),
  readFile(new URL("../apps/api/server.ts",import.meta.url),"utf8"),
  readFile(new URL("../apps/api/sign.ts",import.meta.url),"utf8")
]);

test("OneDock Sign is registered in the shared application navigation",()=>{
  assert.match(navigation,/\/sign/);
  assert.match(server,/pages\.set\("\/sign"/);
  assert.match(server,/\["\/sign","Sign","✍","New"\]/);
});

test("OneDock Sign exposes the core workspace views",()=>{
  for(const view of ["overview","requests","templates","activity"])assert.match(page,new RegExp('data-view="'+view+'"'));
  for(const label of ["Bulk signing","Signing order","Witness signatures","Identity verification","Document expiry","Automatic reminders","Completion certificate","OneDock Drive integration","Reusable templates","Team management"])assert.ok(page.includes(label));
});

test("request builder sends invitations only after the sender reviews and confirms",()=>{
  assert.match(page,/id="document-file"[^>]*accept="\.pdf"/);
  for(const id of ["document-file","recipient-email","signing-order","request-expiry","witness-required","identity-check","reminders-enabled","review-request","save-draft-preview"])assert.ok(page.includes('id="'+id+'"'));
  assert.match(page,/id="send-request"[^>]*type="button"/);
  assert.match(page,/id="review-send"[^>]*type="button"/);
  assert.match(page,/id="sign-notice-live"/);
  assert.match(script,/saveDraftPreview/);
  assert.match(script,/state\.review/);
  assert.match(script,/async function sendSigningRequest/);
  assert.match(script,/\/api\/sign\/envelopes/);
  assert.match(signApi,/\/send\$\/\.exec\(path\)/);
  assert.match(signApi,/sendSignInvitation/);
});

test("OneDock Sign includes account-scoped Drive PDF browsing and import",()=>{
  assert.match(signApi,/\/api\/sign\/drive-files/);
  assert.match(signApi,/\/api\/sign\/drive-folders/);
  assert.match(signApi,/right\(lower\(f\.name\),4\)=\x27\.pdf\x27/);
  assert.match(script,/openDrivePicker/);
  assert.match(script,/\/api\/account\/drive\/read-pdf/);
  assert.match(script,/transfer\.items\.add\(file\)/);
  assert.match(page,/id="drive-picker"/);
});

test("Sign uses OneDock shared design tokens and responsive styles",()=>{
  assert.match(page,/onedock-design-system\.css/);
  assert.match(styles,/@media\(max-width:760px\)/);
  assert.match(styles,/var\(--z-surface/);
});

test("Sign workspace loads persisted requests and verified audit events from the account API",()=>{
  assert.match(script,/async function loadWorkspaceData\(\)/);
  assert.match(script,/fetch\("\/api\/sign\/envelopes"/);
  assert.match(script,/\/api\/sign\/envelopes\/"\+encodeURIComponent\(envelope\.id\)\+"\/audit/);
  assert.match(script,/state\.envelopes=Array\.isArray\(data\?\.envelopes\)/);
  assert.match(script,/Audit chain verified/);
  assert.match(script,/await loadWorkspaceData\(\);setView\("requests"\)/);
  assert.match(signApi,/path==="\/api\/sign\/envelopes"&&req\.method==="GET"/);
  assert.match(signApi,/action==="audit"/);
});

test("Sign request details expose recipients, cancellation and completed PDF download",()=>{
  assert.match(script,/async function openEnvelopeDetail\(id\)/);
  assert.match(script,/data-envelope/);
  assert.match(script,/\/cancel/);
  assert.match(script,/signed-document/);
  assert.match(page,/id="sign-detail-dialog"/);
  assert.match(page,/id="sign-detail-cancel"/);
  assert.match(page,/id="sign-detail-download"/);
});

test("saved drafts have account-backed update and delete operations",()=>{
 assert.match(signApi,/const draftRoute=/);assert.match(signApi,/req.method==="PATCH"/);assert.match(signApi,/req.method==="DELETE"/);assert.match(signApi,/status='draft' FOR UPDATE/);
 assert.match(script,/async function saveDraftPreview/);assert.match(script,/async function editSavedDraft/);assert.match(script,/\/draft/);
 assert.match(page,/id="sign-detail-edit"/);assert.match(page,/id="sign-detail-delete"/);
});

test("draft PDF replacement uploads the selected file and adopts confirmed server metadata",()=>{
 assert.match(script,/async function uploadDraftDocument\(envelopeId,review\)/);
 assert.match(script,/review\.documentSha256=data\.document\.sha256/);
 assert.match(script,/review\.uploaded=true/);
 assert.match(script,/review\.file=null/);
 assert.match(script,/Replacing the saved PDF securely/);
 assert.match(signApi,/document\.replaced/);
 assert.match(signApi,/previousSha256:e\.document_sha256/);
 assert.match(signApi,/Could not remove superseded Sign draft document/);
});

test("OneDock Sign saved templates are account-scoped and support create, update and delete",()=>{
 assert.match(signApi,/INSERT INTO sign_templates/);
 assert.match(signApi,/FROM sign_templates WHERE owner_id=\$1/);
 assert.match(signApi,/UPDATE sign_templates SET name=/);
 assert.match(signApi,/DELETE FROM sign_templates WHERE owner_id=/);
 assert.match(script,/async function loadTemplates\(\)/);
 assert.match(script,/openTemplateEditor/);
 assert.match(script,/data-use-saved-template/);
 assert.match(page,/id="sign-template-dialog"/);
});
test("OneDock Sign provides an owner-scoped downloadable audit export",()=>{
 assert.ok(signApi.includes('audit\\/export'));
 assert.match(signApi,/OneDock-Sign-Audit-/);
 assert.match(signApi,/verifySignAuditChain/);
});
test("OneDock Sign recipient list validation uses a valid newline-safe separator",()=>{
 assert.ok(script.includes('split(/[;,\\n]/)'));
});

test("completed OneDock Sign requests provide a generated completion certificate",()=>{
 assert.match(signApi,/OneDock Sign — Completion Certificate/);
 assert.match(signApi,/signatures\.length/);
 assert.match(signApi,/verifySignAuditChain\(events,auditKey\)/);
 assert.match(signApi,/OneDock-Sign-Certificate-/);
 assert.match(script,/sign-detail-certificate/);
 assert.match(page,/id="sign-detail-certificate"/);
});


test("Sign workspace navigation uses a safe node list and binds all four workspace tabs",()=>{
 assert.match(script,/function setView\(view\)\{state\.view=view;\$\$\("\.sign-tabs button"\)\.forEach/);
 assert.match(script,/function setView\(view\)\{state\.view=view;\$\$\("\.sign-tabs button"\)\.forEach/);
 assert.match(script,/\$\$\("\.sign-tabs button"\)\.forEach\(button=>button\.addEventListener\("click",\(\)=>setView\(button\.dataset\.view\)\)\)/);
 assert.match(script,/\$\$\("\[data-envelope\]",\$\("#sign-content"\)\)\.forEach/);
 assert.match(script,/Array\.isArray\(data\?\.envelopes\)/);
});

test("Sign workspace tabs do not throw and request dialogs have working close and cancel controls",()=>{
 assert.match(script,/function setView\\(view\\)\\{state\\.view=view;\\$\\$\\("\\.sign-tabs button"\\)\\.forEach/);
 assert.doesNotMatch(script,/function setView\\(view\\)\\{state\\.view=view;\\$\\("\\.sign-tabs button"\\)\\.forEach/);
 assert.match(page,/id="sign-close" type="button"/);
 assert.match(page,/id="sign-cancel" type="button"/);
 assert.match(script,/\\$\\("#sign-close"\\)\\?\\.addEventListener\\("click",\\(\\)=>\\$\\("#sign-dialog"\\)\\?\\.close\\(\\)\\)/);
 assert.match(script,/\\$\\("#sign-cancel"\\)\\?\\.addEventListener\\("click",\\(\\)=>\\$\\("#sign-dialog"\\)\\?\\.close\\(\\)\\)/);
 assert.match(page,/id="sign-detail-close" type="button"/);
 assert.match(script,/\\$\\("#sign-detail-close"\\)\\?\\.addEventListener\\("click",\\(\\)=>\\$\\("#sign-detail-dialog"\\)\\?\\.close\\(\\)\\)/);
});
