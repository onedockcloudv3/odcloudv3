export const musicFields = ["title","artist","album","genre","albumArtist","track","disc","year"] as const;
type Field = typeof musicFields[number];
type Tags = Partial<Record<Field, unknown>>;

export function cleanTag(value: unknown) {
  return typeof value === "string" ? value.replace(/\0/g,"").trim().slice(0,200) : "";
}
function known(value: unknown) {
  const s = cleanTag(value);
  return /^(unknown( artist| album| genre| title)?|untitled|n\/a|<unknown>)$/i.test(s) ? "" : s;
}

// Only infer from the selected release folder and the audio filename.
export function inferMusic(name:string, embedded:Tags={}, folder="") {
  const base=name.replace(/\.[^.]+$/,"").replaceAll("_"," ").trim();
  const split=/\s+[-–—]\s+/;
  const number=/^(\d{1,3})(?:\s*[-.)]\s*|\s+)(?=\S)/;
  const track=base.match(number)?.[1];
  const parts=base.replace(number,"").split(split);
  const artist=parts.length>1 ? parts.shift() : "";
  const dir=folder.replaceAll("_"," ").trim().split(split);
  const folderArtist=dir.length>1 ? dir.shift() : "";
  const album=dir.join(" - ");
  const title=parts.join(" - ").replace(number,"");
  const detected={
    title:known(embedded.title)||title||base,
    artist:known(embedded.artist)||known(artist)||known(embedded.albumArtist)||known(folderArtist),
    album:known(embedded.album)||known(album),
    genre:known(embedded.genre),
    albumArtist:known(embedded.albumArtist)||known(folderArtist),
    track:known(embedded.track)||track||parts[0].match(number)?.[1]||"",
    disc:known(embedded.disc), year:known(embedded.year)
  };
  return Object.fromEntries(musicFields.map(k=>[k,cleanTag(detected[k])])) as Record<Field,string>;
}

export function repairMusic(name:string, current:Tags, embedded:Tags, locked:string[]=[]) {
  const inferred=inferMusic(name,embedded);
  const filenameArtist=inferMusic(name).artist;
  const base=name.replace(/\.[^.]+$/,"");
  const result={...inferred};
  for (const key of musicFields) {
    const old=cleanTag(current[key]);
    if (locked.includes(key)) result[key]=old;
    else if (key==="artist" && filenameArtist && filenameArtist!==old) result[key]=filenameArtist;
    else if (known(old) && !(key==="title" && (old===base || /^track[ _-]*\d+$/i.test(old))) && !(key==="artist" && /^\d{1,3}$/.test(old))) result[key]=old;
  }
  return result;
}
