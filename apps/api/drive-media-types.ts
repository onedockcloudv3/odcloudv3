export const audioTypes = new Map([
  ["mp3", "audio/mpeg"], ["wav", "audio/wav"], ["m4a", "audio/mp4"], ["aac", "audio/aac"],
  ["ogg", "audio/ogg"], ["oga", "audio/ogg"], ["opus", "audio/ogg"], ["flac", "audio/flac"],
]);
export const videoTypes = new Map([
  ["mp4", "video/mp4"], ["m4v", "video/mp4"], ["mov", "video/quicktime"],
  ["webm", "video/webm"], ["ogv", "video/ogg"],
]);
export const imageTypes = new Map([
  ["jpg", "image/jpeg"], ["jpeg", "image/jpeg"], ["png", "image/png"],
  ["webp", "image/webp"], ["gif", "image/gif"], ["avif", "image/avif"],
  ["bmp", "image/bmp"], ["tif", "image/tiff"], ["tiff", "image/tiff"],
  ["heic", "image/heic"], ["heif", "image/heif"],
]);
export const mediaExtensions = [
  [...audioTypes.keys()],
  [...videoTypes.keys()],
  [...imageTypes.keys()],
];
