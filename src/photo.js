// Shrink a photo of a quote before it goes to Claude. This is the largest size Claude reads in full.
const BIGGEST = 2576;

export async function readPhoto(file) {
  const picture = await createImageBitmap(file);
  const scale = Math.min(1, BIGGEST / Math.max(picture.width, picture.height));
  const canvas = document.createElement("canvas");
  canvas.width = Math.round(picture.width * scale);
  canvas.height = Math.round(picture.height * scale);
  const pen = canvas.getContext("2d");
  // JPEG can't be see-through, and a see-through background would turn black.
  pen.fillStyle = "#fff";
  pen.fillRect(0, 0, canvas.width, canvas.height);
  pen.drawImage(picture, 0, 0, canvas.width, canvas.height);
  return { type: "image/jpeg", data: canvas.toDataURL("image/jpeg", 0.85).split(",")[1] };
}
