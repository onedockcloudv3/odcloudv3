import {createHmac,timingSafeEqual} from "node:crypto";
export function verifyStripeWebhook(raw: Buffer, signature: string, secret: string, mode: "test"|"live", now = Date.now()) {
  const parts=signature.split(",").map(part=>part.trim().split("="));
  const timestamps=parts.filter(([key])=>key==="t");
  const stamp=timestamps[0]?.[1]??"";
  if(timestamps.length!==1 || !/^\d+$/.test(stamp) || Math.abs(now/1000-Number(stamp))>300) throw new Error("Invalid webhook timestamp");
  const expected=createHmac("sha256",secret).update(stamp+".").update(raw).digest();
  const valid=parts.some(([key,value])=>key==="v1" && /^[a-f0-9]{64}$/i.test(value??"") && timingSafeEqual(expected,Buffer.from(value!,"hex")));
  if(!valid) throw new Error("Invalid webhook signature");
  const event=JSON.parse(raw.toString("utf8"));
  if(typeof event?.id!=="string" || typeof event?.type!=="string" || event.livemode!==(mode==="live")) throw new Error("Invalid webhook event or mode");
  return event as {id:string;type:string;livemode:boolean;data?:{object?:{metadata?:Record<string,string>}}};
}
