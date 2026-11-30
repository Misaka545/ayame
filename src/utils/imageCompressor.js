// Covers are stored inline in Firestore documents, which are capped at 1 MiB.
// Keep the encoded image well under that so the rest of the entry still fits.
const MAX_DATA_URL_LENGTH = 600 * 1024;

export const compressAndEncodeImage = (file, maxWidth = 600, maxHeight = 900) => {
  return new Promise((resolve, reject) => {
    if (!file) {
      reject(new Error("No file provided"));
      return;
    }

    const objectUrl = URL.createObjectURL(file);
    const img = new Image();

    img.onload = () => {
      URL.revokeObjectURL(objectUrl);

      // Scale down to fit inside maxWidth x maxHeight, preserving aspect ratio
      const ratio = Math.min(1, maxWidth / img.width, maxHeight / img.height);
      const width = Math.round(img.width * ratio);
      const height = Math.round(img.height * ratio);

      const canvas = document.createElement("canvas");
      canvas.width = width;
      canvas.height = height;
      const ctx = canvas.getContext("2d");
      ctx.drawImage(img, 0, 0, width, height);

      // Step quality down until the result fits the size budget
      let quality = 0.85;
      let dataUrl = canvas.toDataURL("image/webp", quality);
      while (dataUrl.length > MAX_DATA_URL_LENGTH && quality > 0.4) {
        quality -= 0.1;
        dataUrl = canvas.toDataURL("image/webp", quality);
      }

      if (dataUrl.length > MAX_DATA_URL_LENGTH) {
        reject(new Error("Image is too large even after compression"));
        return;
      }
      resolve(dataUrl);
    };

    img.onerror = () => {
      URL.revokeObjectURL(objectUrl);
      reject(new Error("Could not read image file"));
    };

    img.src = objectUrl;
  });
};
