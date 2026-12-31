import { Mesh, VertexData, VertexBuffer, PBRMaterial, StandardMaterial, Color3, DynamicTexture, Texture } from '../vendor/babylon.js';

export const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
export const lerp = (a, b, t) => a + (b - a) * t;
export const hex = c => Color3.FromHexString(c);

export function matte(scene, name, color, o = {}) {
  const m = new StandardMaterial(name, scene);
  m.diffuseColor = typeof color === 'string' ? hex(color) : color;
  m.specularColor = new Color3(0.03, 0.03, 0.03);
  Object.assign(m, o);
  return m;
}
export function pbr(scene, name, color, roughness, o = {}) {
  const m = new PBRMaterial(name, scene);
  m.albedoColor = (typeof color === 'string' ? hex(color) : color).toLinearSpace();
  m.metallic = 0; m.roughness = roughness;
  Object.assign(m, o);
  return m;
}
export function canvasTexture(scene, w, h, paint, o = {}) {
  const t = new DynamicTexture('canvas', { width: w, height: h }, scene, true);
  paint(t.getContext(), w, h);
  t.update(true);
  t.wrapU = t.wrapV = o.clamp ? Texture.CLAMP_ADDRESSMODE : Texture.WRAP_ADDRESSMODE;
  t.anisotropicFilteringLevel = 8;
  return t;
}
export function meshFrom(scene, name, data, updatable = false) {
  const m = new Mesh(name, scene), vd = new VertexData();
  Object.assign(vd, data);
  if (!data.normals) { vd.normals = []; VertexData.ComputeNormals(data.positions, data.indices, vd.normals, { useRightHandedSystem: true }); }
  vd.applyToMesh(m, updatable);
  return m;
}
// сетка (nu+1)×(nv+1): для парусов, флагов, следа за кормой
export function gridData(nu, nv) {
  const positions = new Float32Array((nu + 1) * (nv + 1) * 3), uvs = [], indices = [];
  for (let j = 0; j <= nv; j++) for (let i = 0; i <= nu; i++) uvs.push(i / nu, j / nv);
  for (let j = 0; j < nv; j++) for (let i = 0; i < nu; i++) {
    const a = j * (nu + 1) + i, b = a + nu + 1;
    indices.push(a, a + 1, b, a + 1, b + 1, b);
  }
  return { positions, uvs, indices, normals: new Float32Array(positions.length) };
}
export function updateGrid(mesh, d) {
  mesh.updateVerticesData(VertexBuffer.PositionKind, d.positions);
  VertexData.ComputeNormals(d.positions, d.indices, d.normals);
  mesh.updateVerticesData(VertexBuffer.NormalKind, d.normals);
}

// в облегчённых моделях нет нормалей: считаем их, как прежде, плоскими гранями
export function ensureNormals(mesh) {
  if (!mesh.getTotalVertices() || mesh.isVerticesDataPresent('normal')) return;
  mesh.convertToFlatShadedMesh();
}
