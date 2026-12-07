// Photo and document uploads from public forms. Files live in DATA_DIR/uploads and are only served
// to signed-in staff, or through a signed link on the owner and tradie pages.
import Busboy from 'busboy';
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';

const dir = path.join(process.env.DATA_DIR || path.resolve('data'), 'uploads');
fs.mkdirSync(dir, { recursive: true });
const SECRET = process.env.SESSION_SECRET || 'change-me';
const TYPES = { 'image/jpeg': 'jpg', 'image/png': 'png', 'image/webp': 'webp', 'image/heic': 'heic', 'image/heif': 'heic', 'application/pdf': 'pdf' };

export const filePath = name => (/^[\w-]{16,40}\.(jpg|png|webp|heic|pdf)$/.test(name) ? path.join(dir, name) : null);
const sig = name => crypto.createHmac('sha256', SECRET).update('file:' + name).digest('base64url').slice(0, 20);
export const signedUrl = name => `/f/${name}?s=${sig(name)}`;
export const checkSig = (name, s) => typeof s === 'string' && s.length === 20 && crypto.timingSafeEqual(Buffer.from(sig(name)), Buffer.from(s));

// Parse a multipart form. Resolves { fields, files: [savedName] }; rejects on oversize or bad type.
export function parseForm(req, { maxFiles = 6, maxBytes = 8 * 1024 * 1024, pdf = false } = {}) {
  return new Promise((resolve, reject) => {
    let bb;
    try { bb = Busboy({ headers: req.headers, limits: { files: maxFiles, fileSize: maxBytes, fields: 80, fieldSize: 20000 } }); }
    catch (e) { return reject(new Error('Bad form')); }
    const fields = {}, files = [], writes = [];
    let failed = null;
    bb.on('field', (k, v) => { fields[k] = v; });
    bb.on('file', (k, stream, info) => {
      const ext = TYPES[info.mimeType];
      if (!ext || (ext === 'pdf' && !pdf) || !info.filename) { stream.resume(); return; }
      const name = crypto.randomBytes(12).toString('base64url') + '.' + ext;
      const out = fs.createWriteStream(path.join(dir, name));
      stream.on('limit', () => { failed = 'Each file must be under ' + Math.round(maxBytes / 1048576) + ' MB'; out.destroy(); fs.rm(path.join(dir, name), () => {}); });
      writes.push(new Promise(r => out.on('close', r)));
      stream.pipe(out);
      files.push({ field: k, name });
    });
    bb.on('error', reject);
    bb.on('close', async () => {
      await Promise.all(writes);
      if (failed) { for (const f of files) fs.rm(path.join(dir, f.name), () => {}); return reject(new Error(failed)); }
      resolve({ fields, files });
    });
    req.pipe(bb);
  });
}

export function removeFiles(names) { for (const n of names || []) { const p = filePath(n); if (p) fs.rm(p, () => {}); } }
