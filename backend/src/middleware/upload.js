const multer = require('multer');
const path = require('path');
const fs = require('fs');
const crypto = require('crypto');
const { ApiError } = require('../utils/errors');

/** Private on-disk uploads under backend/uploads/<kind>/, never served statically. */
const UPLOAD_ROOT = path.resolve(__dirname, '..', '..', 'uploads');

const IMAGE_TYPES = { 'image/jpeg': '.jpg', 'image/png': '.png', 'image/webp': '.webp' };
const DOC_TYPES = { ...IMAGE_TYPES, 'application/pdf': '.pdf' };
// Chat voice notes: browser MediaRecorder containers only. audio/mp4 and
// audio/x-m4a (Safari / file picker) are stored as .m4a.
const AUDIO_TYPES = {
  'audio/webm': '.webm', 'audio/ogg': '.ogg',
  'audio/mp4': '.m4a', 'audio/x-m4a': '.m4a',
};
const VOICE_MAX_BYTES = 5 * 1024 * 1024;
const VOICE_MAX_DURATION_SECONDS = 120;

// Browsers may send codec parameters (audio/webm;codecs=opus).
const baseMime = (mimetype) => String(mimetype || '').split(';')[0].trim().toLowerCase();

function makeUploader(kind, allowedTypes, maxBytes = 5 * 1024 * 1024) {
  const dir = path.join(UPLOAD_ROOT, kind);
  const storage = multer.diskStorage({
    destination: (req, file, cb) => { fs.mkdirSync(dir, { recursive: true }); cb(null, dir); },
    filename: (req, file, cb) => cb(null, `${crypto.randomBytes(16).toString('hex')}${allowedTypes[baseMime(file.mimetype)] || ''}`),
  });
  const upload = multer({
    storage,
    limits: { fileSize: maxBytes, files: 1, fields: 8, parts: 10, fieldSize: 16384 },
    fileFilter: (req, file, cb) => {
      if (!allowedTypes[baseMime(file.mimetype)]) return cb(new ApiError(400, `Unsupported file type: ${baseMime(file.mimetype)}`, 'INVALID_FILE_TYPE'));
      cb(null, true);
    },
  });
  const sniff = (absPath, mimetype) => {
    let head; try { const fd = fs.openSync(absPath, 'r'); head = Buffer.alloc(16); const n = fs.readSync(fd, head, 0, 16, 0); fs.closeSync(fd); head = head.subarray(0, n); } catch { return false; }
    const mime = baseMime(mimetype);
    if (mime === 'image/jpeg') return head[0] === 0xff && head[1] === 0xd8 && head[2] === 0xff;
    if (mime === 'image/png') return head.subarray(0, 8).equals(Buffer.from([0x89,0x50,0x4e,0x47,0x0d,0x0a,0x1a,0x0a]));
    if (mime === 'image/webp') return head.subarray(0,4).toString('latin1') === 'RIFF' && head.subarray(8,12).toString('latin1') === 'WEBP';
    if (mime === 'application/pdf') return head.subarray(0,5).toString('latin1') === '%PDF-';
    return audioContainerMatches(absPath, mimetype);
  };
  const { uploadLimiter } = require('./security');
  return (req, res, next) => uploadLimiter(req, res, (limitErr) => {
    if (limitErr) return next(limitErr);
    upload.single('file')(req, res, (err) => {
    if (err) {
      if (err instanceof ApiError) return next(err);
      if (err.code === 'LIMIT_FILE_SIZE') return next(new ApiError(413, `File exceeds ${Math.round(maxBytes / 1024 / 1024)}MB limit`, 'FILE_TOO_LARGE'));
      return next(new ApiError(400, err.message || 'Upload failed', 'UPLOAD_FAILED'));
    }
    if (!req.file) return next(new ApiError(400, 'A file is required (form field "file")', 'FILE_REQUIRED'));
    if (!sniff(req.file.path, req.file.mimetype)) {
      try { fs.unlinkSync(req.file.path); } catch { /* gone */ }
      return next(new ApiError(400, 'File content does not match its declared type.', 'INVALID_FILE_CONTENT'));
    }
    stripImageMetadata(req.file.path);
    req.uploadPath = `uploads/${kind}/${req.file.filename}`;
    next();
    });
  });
}

const uploadImage = (kind) => makeUploader(kind, IMAGE_TYPES);
const uploadDocument = (kind) => makeUploader(kind, DOC_TYPES);
const uploadVoice = () => makeUploader('chat-voice', AUDIO_TYPES, VOICE_MAX_BYTES);

/**
 * Container sniff for voice uploads: the declared MIME type must match the
 * actual bytes (EBML=webm, OggS=ogg, ftyp box=mp4/m4a). Returns true/false.
 * This checks the container only, duration is client-declared metadata
 * validated by the chat route; no transcription is performed anywhere.
 */
function audioContainerMatches(absPath, mimetype) {
  let head;
  try {
    const fd = fs.openSync(absPath, 'r');
    head = Buffer.alloc(16);
    const read = fs.readSync(fd, head, 0, 16, 0);
    fs.closeSync(fd);
    head = head.subarray(0, read);
  } catch { return false; }
  const mime = baseMime(mimetype);
  if (mime === 'audio/webm') {
    return head.length >= 4 && head[0] === 0x1a && head[1] === 0x45 && head[2] === 0xdf && head[3] === 0xa3;
  }
  if (mime === 'audio/ogg') return head.subarray(0, 4).toString('latin1') === 'OggS';
  if (mime === 'audio/mp4' || mime === 'audio/x-m4a') {
    return head.length >= 8 && head.subarray(4, 8).toString('latin1') === 'ftyp';
  }
  return false;
}


/** Strip EXIF/XMP/GPS metadata from every uploaded image centrally. */
function stripImageMetadata(absPath) {
  try {
    const buf = fs.readFileSync(absPath);
    let out = null;
    if (buf.length > 4 && buf[0] === 0xff && buf[1] === 0xd8) {
      const parts = [buf.subarray(0, 2)]; let i = 2;
      while (i + 4 <= buf.length) {
        if (buf[i] !== 0xff) { parts.length = 0; break; }
        const marker = buf[i + 1];
        if (marker === 0xda) { parts.push(buf.subarray(i)); i = buf.length; break; }
        const len = buf.readUInt16BE(i + 2);
        if (len < 2 || i + 2 + len > buf.length) { parts.length = 0; break; }
        if (marker !== 0xe1) parts.push(buf.subarray(i, i + 2 + len));
        i += 2 + len;
      }
      if (parts.length) out = Buffer.concat(parts);
    } else if (buf.length > 8 && buf.subarray(1, 4).toString('latin1') === 'PNG') {
      const drop = new Set(['eXIf','tEXt','iTXt','zTXt','tIME']);
      const parts = [buf.subarray(0, 8)]; let i = 8;
      while (i + 12 <= buf.length) {
        const len = buf.readUInt32BE(i); const type = buf.subarray(i+4,i+8).toString('latin1');
        if (i + 12 + len > buf.length) break;
        if (!drop.has(type)) parts.push(buf.subarray(i, i + 12 + len));
        i += 12 + len; if (type === 'IEND') break;
      }
      out = Buffer.concat(parts);
    } else if (buf.length > 12 && buf.subarray(0,4).toString('latin1') === 'RIFF') {
      const drop = new Set(['EXIF','XMP ']); const chunks = []; let i = 12;
      while (i + 8 <= buf.length) {
        const type = buf.subarray(i,i+4).toString('latin1'); const len = buf.readUInt32LE(i+4);
        const total = 8 + len + (len % 2); if (i + total > buf.length) break;
        if (!drop.has(type)) chunks.push(buf.subarray(i, i+total));
        i += total;
      }
      const body = Buffer.concat([Buffer.from('WEBP','latin1'), ...chunks]);
      const head = Buffer.alloc(8); head.write('RIFF',0,'latin1'); head.writeUInt32LE(body.length,4);
      out = Buffer.concat([head, body]);
    }
    if (out && !out.equals(buf)) fs.writeFileSync(absPath, out);
  } catch { /* sniff already passed; metadata strip is best-effort */ }
}

function removeUpload(relPath) {
  try {
    const abs = path.resolve(UPLOAD_ROOT, '..', relPath);
    if (abs.startsWith(UPLOAD_ROOT)) fs.unlinkSync(abs);
  } catch { /* already gone */ }
}

const CONTENT_TYPES = {
  '.jpg': 'image/jpeg', '.png': 'image/png', '.webp': 'image/webp', '.pdf': 'application/pdf',
  '.webm': 'audio/webm', '.ogg': 'audio/ogg', '.m4a': 'audio/mp4', '.mp4': 'audio/mp4',
};

/**
 * Serve one private upload by its stored relative path. The path must match
 * uploads/<kind>/<random>.<ext> exactly, no traversal, no arbitrary files.
 */
function serveUpload(res, relPath, allowedKinds) {
  const match = /^uploads\/([a-z-]+)\/([a-f0-9]{16,})(\.(?:jpg|png|webp|pdf|webm|ogg|m4a|mp4))$/.exec(String(relPath || ''));
  if (!match || !allowedKinds.includes(match[1])) throw new ApiError(404, 'File not found', 'FILE_NOT_FOUND');
  const abs = path.join(UPLOAD_ROOT, match[1], `${match[2]}${match[3]}`);
  if (!fs.existsSync(abs)) throw new ApiError(404, 'File not found', 'FILE_NOT_FOUND');
  res.setHeader('Content-Type', CONTENT_TYPES[match[3]] || 'application/octet-stream');
  res.setHeader('Content-Disposition', match[3] === '.pdf' ? 'attachment' : 'inline');
  res.setHeader('Cache-Control', 'private, no-store');
  res.setHeader('X-Content-Type-Options', 'nosniff');
  return res.sendFile(abs);
}

module.exports = {
  uploadImage, uploadDocument, uploadVoice, removeUpload, serveUpload, stripImageMetadata, UPLOAD_ROOT,
  AUDIO_TYPES, VOICE_MAX_BYTES, VOICE_MAX_DURATION_SECONDS, baseMime, audioContainerMatches,
};
