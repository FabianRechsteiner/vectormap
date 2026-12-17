import { Color, Float32BufferAttribute } from 'three';

const unknown = {label:'Keine Höhenangabe', color:'#859093'};
export const heightTheme = {
  id:'height', label:'Gebäudehöhe', field:'GESAMTHOEHE', parse:heightMetres,
  classes:[
    {below:5, label:'Unter 5 m', color:'#e3efc9'},
    {below:10, label:'5–<10 m', color:'#b2d9a5'},
    {below:15, label:'10–<15 m', color:'#7ac9b4'},
    {below:20, label:'15–<20 m', color:'#58aebe'},
    {below:25, label:'20–<25 m', color:'#6899d2'},
    {label:'Ab 25 m', color:'#9584c6'}
  ],
  unknown
};

export function heightMetres(value) {
  const n = typeof value === 'string' && /^\d+(?:\.\d+)?$/.test(value.trim()) ? Number(value) : value;
  return Number.isFinite(n) && n > 0 ? n : null;
}

export const batchAttribute = mesh => mesh.geometry?.getAttribute('_batchid') ?? mesh.geometry?.getAttribute('_BATCHID');
export function batchId(attr, index) {
  if (!attr) return undefined;
  const value = attr.getX(index), id = Math.round(value);
  return Number.isSafeInteger(id) && id >= 0 && Math.abs(id - value) <= 0.05 ? id : undefined;
}

export function classIndex(value, theme = heightTheme) {
  if (value == null || value < 0) return theme.classes.length;
  return theme.classes.findIndex(item => item.below === undefined || value < item.below);
}

export function classifier(theme, classes, minimum, maximum = null) {
  return value => classes[classIndex(value,theme)] &&
    (minimum == null || (value != null && value > minimum)) &&
    (maximum == null || (value != null && value <= maximum));
}

export function buildingThemes(map, theme = heightTheme) {
  const items = [...theme.classes, theme.unknown];
  const values = new WeakMap(), roots = new Map();
  const flags = {value:items.map(() => 1)};
  const colors = {value:items.map(item => new Color(item.color))};
  const minimum = {value:-2}, maximum = {value:-1};
  const attribute = 'vmThemeValue';
  const count = items.length;
  let state = null;
  let allows = () => true;

  function tileValues(root) {
    if (!values.has(root)) {
      let raw;
      try { raw = root.batchTable?.getPropertyArray(theme.field); } catch { /* This tile has no theme metadata. */ }
      values.set(root, raw?.length ? Array.from(raw, theme.parse) : []);
    }
    return values.get(root);
  }

  function paint(original) {
    const material = original.clone();
    const key = original.customProgramCacheKey();
    material.customProgramCacheKey = () => key + ':vm-numeric-theme-' + JSON.stringify(theme.classes.map(c => c.below));
    material.onBeforeCompile = (shader, renderer) => {
      original.onBeforeCompile.call(material, shader, renderer);
      shader.uniforms.vmPalette = colors;
      shader.uniforms.vmClassVisible = flags;
      shader.uniforms.vmMinimum = minimum;
      shader.uniforms.vmMaximum = maximum;
      shader.vertexShader = shader.vertexShader.replace('#include <common>', `#include <common>
attribute float ${attribute};
flat varying highp float vmValue;`).replace('#include <begin_vertex>', `#include <begin_vertex>
vmValue = ${attribute};`);
      const rules = theme.classes.filter(item => item.below !== undefined).map((item, i) =>
        `else if (vmValue < ${Number(item.below).toFixed(6)}) vmClass = ${i};`).join('\n');
      // Static indices keep uniform selection compatible with the material shader.
      const palette = items.map((_, i) =>
        `if (vmClass == ${i}) { if (vmClassVisible[${i}] < 0.5) discard; diffuseColor.rgb = vmPalette[${i}] * vmSurfaceTone; }`).join('\n');
      shader.fragmentShader = shader.fragmentShader.replace('#include <common>', `#include <common>
flat varying highp float vmValue;
uniform vec3 vmPalette[${count}];
uniform float vmClassVisible[${count}];
uniform float vmMinimum;
uniform float vmMaximum;`).replace('#include <color_fragment>', `#include <color_fragment>
if (vmValue <= vmMinimum || (vmMaximum >= 0.0 && (vmValue < 0.0 || vmValue > vmMaximum))) discard;
// Preserve the contrast of the original textures and roof/wall materials
// without letting their hues compete with the thematic legend.
float vmOriginalLuminance = dot(diffuseColor.rgb, vec3(0.2126, 0.7152, 0.0722));
float vmSurfaceTone = mix(0.46, 1.0, smoothstep(0.12, 0.78, vmOriginalLuminance));
int vmClass = ${count - 2};
if (vmValue < 0.0) vmClass = ${count - 1};
${rules}
${palette}`);
    };
    return material;
  }

  function show(root) {
    if (!state || roots.has(root)) return;
    const data = tileValues(root);
    const meshes = [], materials = new Map();
    const themed = original => {
      if (!materials.has(original)) materials.set(original,paint(original));
      return materials.get(original);
    };
    root.traverse(mesh => {
      const geometry = mesh.geometry;
      const position = geometry?.getAttribute('position');
      if (!mesh.isMesh || mesh.userData.vmSelection || !position || !mesh.material) return;
      if (!geometry.hasAttribute(attribute)) {
        const batch = batchAttribute(mesh);
        const heights = new Float32Array(position.count);
        for (let v = 0; v < heights.length; v++) heights[v] = data[batchId(batch,v)] ?? -1;
        geometry.setAttribute(attribute,new Float32BufferAttribute(heights,1));
      }
      const original = mesh.material;
      const replacement = Array.isArray(original) ? original.map(themed) : themed(original);
      meshes.push({mesh,original});
      mesh.material = replacement;
    });
    roots.set(root,{meshes,materials});
  }

  function release(root) {
    const entry = roots.get(root);
    if (!entry) return;
    for (const {mesh,original} of entry.meshes) mesh.material = original;
    for (const material of entry.materials.values()) material.dispose();
    roots.delete(root);
  }

  return {
    set(next, visible = []) {
      state = next?.id === theme.id ? next : null;
      if (state) {
        const checked = items.map((_, i) => state.classes?.[i] !== false);
        const threshold = Number.isFinite(state.minimum) && state.minimum >= 0 ? Math.fround(state.minimum) : null;
        const ceiling = Number.isFinite(state.maximum) && state.maximum >= 0 ? Math.fround(state.maximum) : null;
        allows = classifier(theme,checked,threshold,ceiling);
        flags.value = checked.map(Number);
        minimum.value = threshold ?? -2;
        maximum.value = ceiling ?? -1;
        for (const root of visible) show(root);
      } else {
        allows = () => true;
        // Keep the lazy attribute attached until tile disposal to allow reuse
        // and let Three.js free all its attribute buffers at eviction.
        for (const root of roots.keys()) release(root);
      }
      map.triggerRepaint();
    },
    isActive: () => Boolean(state),
    allows(root,id) {
      const raw = state ? tileValues(root)[id] : null;
      return allows(raw == null ? null : Math.fround(raw));
    },
    show,
    release(root) { release(root); },
    dispose() { for (const root of roots.keys()) release(root); }
  };
}
