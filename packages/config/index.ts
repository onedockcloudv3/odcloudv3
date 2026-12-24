export function required(env: NodeJS.ProcessEnv,key:string):string{const value=env[key]?.trim();if(!value)throw new Error("Missing "+key);return value;}
export function storageConfig(env=process.env){
 const endpoint=new URL(required(env,"R2_ENDPOINT"));
 if(endpoint.protocol!=="https:"||endpoint.username||endpoint.password||endpoint.search||endpoint.hash)throw new Error("Invalid storage endpoint");
 return {endpoint:endpoint.href,accessKeyId:required(env,"R2_ACCESS_KEY_ID"),secretAccessKey:required(env,"R2_SECRET_ACCESS_KEY"),bucket:required(env,"R2_BUCKET_NAME")};
}
export function runtimeConfig(env=process.env){
 const port=Number(env.PORT||3000);if(!Number.isInteger(port)||port<1||port>65535)throw new Error("Invalid PORT");
 return {port};
}
