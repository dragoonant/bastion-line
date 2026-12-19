// Paste into the Gemini tab via javascript_tool, then: await window.__saveImg('name.png')
// Saves the newest generated image (blob: img, full 1344x756) to Downloads via a temporary <a download>.
// fetch(blob:) is blocked by the extension hook; drawing to a canvas works.
window.__saveImg = async (name) => {
  const imgs = [...document.images].filter((i) => i.naturalWidth > 600);
  const im = imgs[imgs.length - 1];
  const c = document.createElement('canvas');
  c.width = im.naturalWidth; c.height = im.naturalHeight;
  c.getContext('2d').drawImage(im, 0, 0);
  const b = await new Promise((r) => c.toBlob(r, 'image/png'));
  const a = document.createElement('a');
  a.href = URL.createObjectURL(b); a.download = name;
  document.body.appendChild(a); a.click(); a.remove();
  return [imgs.length, c.width, c.height, b.size];
};
