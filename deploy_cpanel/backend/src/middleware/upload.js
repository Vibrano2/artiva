const multer = require('multer');
const path = require('path');
const fs = require('fs');
const crypto = require('crypto');
const { ApiError } = require('../utils/errors');

/** Private on-disk uploads under backend/uploads/<kind>/ — never served statically. */
const UPLOAD_ROOT = path.resolve(__dirname, '..', '..', 'uploads');

const IMAGE_TYPES = { 'image/jpeg': '.jpg', 'image/png': '.png', 'image/webp': '.webp' };
const DOC_TYPES = { ...IMAGE_TYPES, 'application/pdf': '.pdf' };

function makeUploader(kind, allowedTypes, maxBytes = 5 * 1024 * 1024) {
  const dir = path.join(UPLOAD_ROOT, kind);
  const storage = multer.diskStorage({
    destination: (req, file, cb) => { fs.mkdirSync(dir, { recursive: true }); cb(null, dir); },
    filename: (req, file, cb) => cb(null, `${crypto.randomBytes(16).toString('hex')}${allowedTypes[file.mimetype] || ''}`),
  });
  const upload = multer({
    storage,
    limits: { fileSize: maxBytes, files: 1 },
    fileFilter: (req, file, cb) => {
      if (!allowedTypes[file.mimetype]) return cb(new ApiError(400, `Unsupported file type: ${file.mimetype}`, 'INVALID_FILE_TYPE'));
      cb(null, true);
    },
  });
  return (req, res, next) => upload.single('file')(req, res, (err) => {
    if (err) {
      if (err instanceof ApiError) return next(err);
      if (err.code === 'LIMIT_FILE_SIZE') return next(new ApiError(413, `File exceeds ${Math.round(maxBytes / 1024 / 1024)}MB limit`, 'FILE_TOO_LARGE'));
      return next(new ApiError(400, err.message || 'Upload failed', 'UPLOAD_FAILED'));
    }
    if (!req.file) return next(new ApiError(400, 'A file is required (form field "file")', 'FILE_REQUIRED'));
    req.uploadPath = `uploads/${kind}/${req.file.filename}`;
    next();
  });
}

const uploadImage = (kind) => makeUploader(kind, IMAGE_TYPES);
const uploadDocument = (kind) => makeUploader(kind, DOC_TYPES);

function removeUpload(relPath) {
  try {
    const abs = path.resolve(UPLOAD_ROOT, '..', relPath);
    if (abs.startsWith(UPLOAD_ROOT)) fs.unlinkSync(abs);
  } catch { /* already gone */ }
}

const CONTENT_TYPES = { '.jpg': 'image/jpeg', '.png': 'image/png', '.webp': 'image/webp', '.pdf': 'application/pdf' };

/**
 * Serve one private upload by its stored relative path. The path must match
 * uploads/<kind>/<random>.<ext> exactly — no traversal, no arbitrary files.
 */
function serveUpload(res, relPath, allowedKinds) {
  const match = /^uploads\/([a-z-]+)\/([a-f0-9]{16,})(\.(?:jpg|png|webp|pdf))$/.exec(String(relPath || ''));
  if (!match || !allowedKinds.includes(match[1])) throw new ApiError(404, 'File not found', 'FILE_NOT_FOUND');
  const abs = path.join(UPLOAD_ROOT, match[1], `${match[2]}${match[3]}`);
  if (!fs.existsSync(abs)) throw new ApiError(404, 'File not found', 'FILE_NOT_FOUND');
  res.setHeader('Content-Type', CONTENT_TYPES[match[3]] || 'application/octet-stream');
  res.setHeader('Content-Disposition', 'inline');
  res.setHeader('Cache-Control', 'private, max-age=300');
  return res.sendFile(abs);
}

module.exports = { uploadImage, uploadDocument, removeUpload, serveUpload, UPLOAD_ROOT };
