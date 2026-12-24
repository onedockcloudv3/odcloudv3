const encoder = new TextEncoder();

export async function deriveKey(passphrase, salt) {
  const material = await crypto.subtle.importKey("raw", encoder.encode(passphrase), "PBKDF2", false, ["deriveKey"]);
  return crypto.subtle.deriveKey(
    {name: "PBKDF2", hash: "SHA-256", iterations: 600_000, salt},
    material,
    {name: "AES-GCM", length: 256},
    false,
    ["encrypt", "decrypt"],
  );
}

export async function encrypt(secret, context, bytes) {
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const data = await crypto.subtle.encrypt({name: "AES-GCM", iv, additionalData: encoder.encode(context)}, secret, bytes);
  return {iv, data};
}

export function decrypt(secret, context, sealed) {
  return crypto.subtle.decrypt(
    {name: "AES-GCM", iv: sealed.iv, additionalData: encoder.encode(context)},
    secret,
    sealed.data,
  );
}


/* Version 2 key envelopes: independent random data keys, wrapped locally.
 * Existing v1 entries remain unchanged until an explicit migration. */
export async function generateVaultDataKey() {
  return crypto.subtle.generateKey({name:"AES-GCM",length:256},true,["encrypt","decrypt"]);
}
export function generateRecoveryKey() {
  return Array.from(crypto.getRandomValues(new Uint8Array(32)),b=>b.toString(16).padStart(2,"0")).join("");
}
export async function importRecoveryKey(value) {
  const normalized=value.trim().replaceAll("-","").toLowerCase();
  if(!/^[0-9a-f]{64}$/.test(normalized))throw new Error("Invalid recovery key.");
  const bytes=Uint8Array.from(normalized.match(/../g),b=>parseInt(b,16));
  try{return await crypto.subtle.importKey("raw",bytes,"AES-GCM",false,["encrypt","decrypt"]);}finally{bytes.fill(0);}
}
export async function wrapVaultDataKey(wrappingKey,dataKey,owner,purpose) {
  if(!["passphrase","recovery"].includes(purpose)||!owner)throw new Error("Invalid key envelope context.");
  const raw=new Uint8Array(await crypto.subtle.exportKey("raw",dataKey));
  try{return await encrypt(wrappingKey,"zunko-vault:v2:"+owner+":"+purpose,raw);}finally{raw.fill(0);}
}
export async function unwrapVaultDataKey(wrappingKey,envelope,owner,purpose) {
  if(!["passphrase","recovery"].includes(purpose)||!owner)throw new Error("Invalid key envelope context.");
  const raw=new Uint8Array(await decrypt(wrappingKey,"zunko-vault:v2:"+owner+":"+purpose,envelope));
  try{if(raw.length!==32)throw new Error("Invalid data key.");return await crypto.subtle.importKey("raw",raw,"AES-GCM",true,["encrypt","decrypt"]);}finally{raw.fill(0);}
}
