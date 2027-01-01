const fs = require('fs');
function extract(file, tag) {
  const b = fs.readFileSync(file);
  const jsonLen = b.readUInt32LE(12);
  const j = JSON.parse(b.slice(20, 20 + jsonLen).toString('utf8'));
  const binStart = 20 + jsonLen + 8;
  j.images.forEach((im, i) => {
    if (im.bufferView === undefined) return;
    const bv = j.bufferViews[im.bufferView];
    const off = binStart + (bv.byteOffset || 0);
    const ext = im.mimeType === 'image/jpeg' ? 'jpg' : 'png';
    const out = `temp/_tex_${tag}_${i}.${ext}`;
    fs.writeFileSync(out, b.slice(off, off + bv.byteLength));
    console.log(out, (bv.byteLength/1024|0)+'KB');
  });
}
extract('temp/taschenbarometer.glb', 'bar');
extract('temp/old_pocket_watch.glb', 'watch');
