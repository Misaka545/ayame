// Custom covers are kept exactly as chosen: same file, same resolution, no
// re-encoding. They are stored once per device (by content hash) and sent
// to another device only when it doesn't have them yet.

export const MAX_COVER_FILE_BYTES = 10 * 1024 * 1024;

function readAsDataUrl(file) {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(reader.result);
    reader.onerror = () => reject(new Error('That image could not be read.'));
    reader.readAsDataURL(file);
  });
}

// Make sure this app can actually show it (e.g. HEIC photos often can't).
function checkDisplayable(src) {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.onload = () => resolve();
    img.onerror = () => reject(new Error('That image format can’t be shown here. Try a JPG, PNG or WebP.'));
    img.src = src;
  });
}

/** The chosen file as a data: URL, untouched. Throws with a message to show. */
export async function readCoverImage(file) {
  if (!file) throw new Error('No image was chosen.');
  if (file.type && !file.type.startsWith('image/')) throw new Error('That file isn’t an image.');
  if (file.size > MAX_COVER_FILE_BYTES) throw new Error('This image is larger than 10 MB. Please choose a smaller one.');
  const dataUrl = await readAsDataUrl(file);
  if (typeof dataUrl !== 'string' || !dataUrl.startsWith('data:image/')) throw new Error('That file isn’t an image.');
  await checkDisplayable(dataUrl);
  return dataUrl;
}
