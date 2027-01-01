const fs = require('fs');
for (const f of ['temp/taschenbarometer.glb', 'temp/old_pocket_watch.glb']) {
  const b = fs.readFileSync(f);
  const jsonLen = b.readUInt32LE(12);
  const j = JSON.parse(b.slice(20, 20 + jsonLen).toString('utf8'));
  console.log('===', f);
  (j.nodes||[]).forEach((n,i) => {
    if (n.matrix || n.translation || n.rotation || n.scale) console.log(' node', i, n.name, 'T', n.translation, 'R', n.rotation, 'S', n.scale, 'M', n.matrix);
  });
  (j.meshes||[]).forEach((m,i) => {
    m.primitives.forEach((p) => {
      const a = j.accessors[p.attributes.POSITION];
      const idx = p.indices !== undefined ? j.accessors[p.indices].count/3 : a.count/3;
      console.log(' mesh', i, m.name, 'min', a.min && a.min.map(v=>+v.toFixed(3)), 'max', a.max && a.max.map(v=>+v.toFixed(3)), 'tris', idx, 'mat', p.material);
    });
  });
  (j.materials||[]).forEach((m,i) => {
    const pbr = m.pbrMetallicRoughness || {};
    console.log(' mat', i, m.name, 'bc', pbr.baseColorFactor, 'tex', pbr.baseColorTexture && j.textures[pbr.baseColorTexture.index].source, 'mr', pbr.metallicRoughnessTexture && j.textures[pbr.metallicRoughnessTexture.index].source, 'mf', pbr.metallicFactor, 'rf', pbr.roughnessFactor, 'norm', m.normalTexture && j.textures[m.normalTexture.index].source, 'emis', m.emissiveFactor, m.emissiveTexture && j.textures[m.emissiveTexture.index].source, 'ext', JSON.stringify(m.extensions||{}));
  });
}
