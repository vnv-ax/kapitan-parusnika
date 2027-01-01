const fs = require('fs');
for (const f of ['temp/taschenbarometer.glb', 'temp/old_pocket_watch.glb']) {
  const b = fs.readFileSync(f);
  const jsonLen = b.readUInt32LE(12);
  const j = JSON.parse(b.slice(20, 20 + jsonLen).toString('utf8'));
  console.log('===', f, 'size', (b.length/1048576).toFixed(1), 'MB');
  console.log('nodes:', (j.nodes||[]).map((n,i) => `${i}:${n.name}${n.mesh!==undefined?'[m'+n.mesh+']':''}${n.children?'->'+n.children.join(','):''}`).join(' | '));
  console.log('meshes:', (j.meshes||[]).map((m,i) => `${i}:${m.name}(prims ${m.primitives.length}; mats ${m.primitives.map(p=>p.material).join(',')}; acc ${m.primitives.map(p=>j.accessors[p.attributes.POSITION].count).join(',')})`).join(' | '));
  console.log('materials:', (j.materials||[]).map((m,i) => `${i}:${m.name}{a:${m.alphaMode||'-'},ds:${m.doubleSided?1:0},ext:${Object.keys(m.extensions||{}).join('+')}}`).join(' | '));
  console.log('images:', (j.images||[]).map((im,i)=>{const bv=im.bufferView!==undefined?j.bufferViews[im.bufferView]:null; return `${i}:${im.name||im.uri||''}${im.mimeType?'('+im.mimeType+')':''} ${bv?(bv.byteLength/1048576).toFixed(2)+'MB':''}`}).join(' | '));
  console.log('textures:', (j.textures||[]).map((t,i)=>`${i}->src${t.source}`).join(' '));
  console.log('anims:', (j.animations||[]).map(a=>`${a.name}(${a.channels.length})`).join(' | ') || '-');
  console.log('extUsed:', j.extensionsUsed||'-', 'extReq:', j.extensionsRequired||'-');
}
