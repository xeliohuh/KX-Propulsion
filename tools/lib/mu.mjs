/**
 * Reader and writer for KSP's binary .mu model format (version 5).
 * Only the chunk types this mod emits are supported.
 */
const MAGIC = 76543;
const VERSION = 5;

const Chunk = {
  CHILD_START: 0, CHILD_END: 1, ANIMATION: 2, MESH_FILTER: 7, MESH_RENDERER: 8,
  MATERIALS: 10, TEXTURES: 12, MESH_START: 13, VERTS: 14, UV: 15, NORMALS: 17,
  TANGENTS: 18, TRIANGLES: 19, MESH_END: 22, TAG_AND_LAYER: 24, MESH_COLLIDER: 25,
};

export const Prop = { COLOR: 0, VECTOR: 1, FLOAT: 2, RANGE: 3, TEXTURE: 4 };

class Writer {
  parts = [];
  int(...v) { const b = Buffer.alloc(4 * v.length); v.forEach((x, i) => b.writeInt32LE(x, 4 * i)); this.parts.push(b); }
  float(...v) { const b = Buffer.alloc(4 * v.length); v.forEach((x, i) => b.writeFloatLE(x, 4 * i)); this.parts.push(b); }
  /** Arrays go through here because spreading a large one overflows the stack. */
  array(kind, a) { const b = Buffer.alloc(4 * a.length); for (let i = 0; i < a.length; i++) b[kind](a[i], 4 * i); this.parts.push(b); }
  floats(a) { this.array('writeFloatLE', a); }
  ints(a) { this.array('writeInt32LE', a); }
  byte(...v) { this.parts.push(Buffer.from(v)); }
  string(s) {
    const text = Buffer.from(s, 'utf8');
    const len = [];
    let n = text.length;
    do { len.push((n & 127) | (n > 127 ? 128 : 0)); n >>= 7; } while (n);
    this.parts.push(Buffer.from(len), text);
  }
  done() { return Buffer.concat(this.parts); }
}

function writeMesh(w, m) {
  const count = m.v.length / 3;
  w.int(Chunk.MESH_START, count, 1);
  w.int(Chunk.VERTS); w.floats(m.v);
  if (m.uv) { w.int(Chunk.UV); w.floats(m.uv); }
  w.int(Chunk.NORMALS); w.floats(m.n);
  if (m.t) { w.int(Chunk.TANGENTS); w.floats(m.t); }
  w.int(Chunk.TRIANGLES, m.i.length); w.ints(m.i);
  w.int(Chunk.MESH_END);
}

function writeObject(w, o) {
  w.string(o.name);
  w.float(...(o.pos ?? [0, 0, 0]), ...(o.rot ?? [0, 0, 0, 1]), 1, 1, 1);
  w.int(Chunk.TAG_AND_LAYER); w.string(o.tag ?? 'Untagged'); w.int(0);
  if (o.collider) { w.int(Chunk.MESH_COLLIDER); w.byte(0, 1); writeMesh(w, o.collider); }
  if (o.mesh) {
    w.int(Chunk.MESH_FILTER); writeMesh(w, o.mesh);
    w.int(Chunk.MESH_RENDERER); w.byte(1, 1); w.int(1, o.material);
  }
  if (o.animation) {
    const a = o.animation;
    w.int(Chunk.ANIMATION, 1); w.string(a.name); w.float(0, 0, 0, 0, 0, 0);
    w.int(1, a.curves.length);
    for (const c of a.curves) {
      w.string(''); w.string(c.property); w.int(1, 8, 8, c.keys.length);
      for (const [time, value, tangent] of c.keys) { w.float(time, value, tangent, tangent); w.int(0); }
    }
    w.string(a.name); w.byte(0);
  }
  for (const child of o.children ?? []) { w.int(Chunk.CHILD_START); writeObject(w, child); w.int(Chunk.CHILD_END); }
}

/** Serialise `{ root, materials, textures }` to a .mu buffer. */
export function writeMu({ root, materials, textures }) {
  const w = new Writer();
  w.int(MAGIC, VERSION); w.string(root.name);
  writeObject(w, root);
  w.int(Chunk.MATERIALS, materials.length);
  for (const m of materials) {
    w.string(m.name); w.string(m.shader); w.int(m.props.length);
    for (const [name, type, value] of m.props) {
      w.string(name); w.int(type);
      if (type === Prop.TEXTURE) { w.int(value); w.float(1, 1, 0, 0); } else w.float(...[value].flat());
    }
  }
  w.int(Chunk.TEXTURES, textures.length);
  for (const t of textures) { w.string(t.name); w.int(t.normal ? 1 : 0); }
  return w.done();
}

/** Parse a .mu buffer; throws on anything malformed. */
export function readMu(buf) {
  let p = 0;
  const int = () => { const v = buf.readInt32LE(p); p += 4; return v; };
  const byte = () => buf[p++];
  const floats = (n) => Array.from({ length: n }, () => { const v = buf.readFloatLE(p); p += 4; return v; });
  const ints = (n) => Array.from({ length: n }, int);
  const string = () => {
    let n = 0, shift = 0, c;
    do { c = byte(); n |= (c & 127) << shift; shift += 7; } while (c > 127);
    p += n; return buf.toString('utf8', p - n, p);
  };
  const mesh = () => {
    if (int() !== Chunk.MESH_START) throw new Error('expected mesh start');
    const count = int(); int();
    const m = { count };
    for (;;) {
      const t = int();
      if (t === Chunk.MESH_END) return m;
      if (t === Chunk.VERTS) m.v = floats(3 * count);
      else if (t === Chunk.UV) m.uv = floats(2 * count);
      else if (t === Chunk.NORMALS) m.n = floats(3 * count);
      else if (t === Chunk.TANGENTS) m.t = floats(4 * count);
      else if (t === Chunk.TRIANGLES) m.i = ints(int());
      else throw new Error(`unknown mesh chunk ${t} at ${p}`);
    }
  };
  const out = { objects: [], materials: [], textures: [] };
  const object = (parent) => {
    const o = { name: string(), parent, pos: floats(3), rot: floats(4), scale: floats(3) };
    out.objects.push(o);
    while (p < buf.length) {
      const t = int();
      if (t === Chunk.CHILD_START) object(o);
      else if (t === Chunk.CHILD_END) return o;
      else if (t === Chunk.TAG_AND_LAYER) { o.tag = string(); o.layer = int(); }
      else if (t === Chunk.MESH_COLLIDER) { byte(); o.convex = byte(); o.collider = mesh(); }
      else if (t === Chunk.MESH_FILTER) o.mesh = mesh();
      else if (t === Chunk.MESH_RENDERER) { byte(); byte(); o.materials = ints(int()); }
      else if (t === Chunk.ANIMATION) {
        o.animations = [];
        for (let n = int(); n--;) {
          const clip = { name: string(), curves: [] }; floats(6); int();
          for (let c = int(); c--;) {
            const curve = { path: string(), property: string() }; ints(3);
            curve.keys = Array.from({ length: int() }, () => { const k = floats(4); int(); return k; });
            clip.curves.push(curve);
          }
          o.animations.push(clip);
        }
        string(); byte();
      } else if (t === Chunk.MATERIALS) {
        for (let n = int(); n--;) {
          const m = { name: string(), shader: string(), props: {} };
          for (let k = int(); k--;) {
            const name = string(), type = int();
            m.props[name] = type < 2 ? floats(4) : type < 4 ? floats(1)[0] : { texture: int(), st: floats(4) };
          }
          out.materials.push(m);
        }
      } else if (t === Chunk.TEXTURES) {
        for (let n = int(); n--;) out.textures.push({ name: string(), type: int() });
      } else throw new Error(`unknown chunk ${t} at ${p}`);
    }
    return o;
  };
  if (int() !== MAGIC) throw new Error('not a .mu file');
  out.version = int(); out.name = string();
  object(null);
  if (p !== buf.length) throw new Error('trailing data');
  return out;
}
