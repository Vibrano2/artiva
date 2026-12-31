/** Minimal in-memory Firestore stand-in: collections, where/orderBy/limit,
 *  transactions (buffered writes), batches, subcollections, FieldValue sentinels. */

const DELETE = Symbol('delete');
const INCREMENT = Symbol('increment');

const FakeFieldValue = {
  serverTimestamp: () => new Date(),
  delete: () => DELETE,
  increment: (n) => ({ [INCREMENT]: n }),
};

function applyUpdate(target, update) {
  const out = { ...target };
  for (const [key, value] of Object.entries(update)) {
    if (value === DELETE) delete out[key];
    else if (value && typeof value === 'object' && INCREMENT in value) out[key] = (Number(out[key]) || 0) + value[INCREMENT];
    else out[key] = value;
  }
  return out;
}

function compare(actual, op, expected) {
  const a = actual instanceof Date ? actual.getTime() : actual;
  const e = expected instanceof Date ? expected.getTime() : expected;
  switch (op) {
    case '==': return a === e;
    case '!=': return a !== e;
    case '>': return a > e;
    case '>=': return a >= e;
    case '<': return a < e;
    case '<=': return a <= e;
    case 'in': return Array.isArray(e) && e.includes(a);
    default: throw new Error(`Unsupported op ${op}`);
  }
}

class FakeDb {
  constructor() {
    this.store = new Map(); // path -> data
    this.seq = 0;
    this.txQueue = Promise.resolve();
  }

  seed(path, data) { this.store.set(path, { ...data }); }
  get(path) { return this.store.get(path); }

  collection(name) { return new FakeCollection(this, name); }

  collectionGroup(name) {
    const db = this;
    return {
      async get() {
        const docs = [];
        for (const [path, data] of db.store.entries()) {
          const parts = path.split('/');
          if (parts.length >= 2 && parts[parts.length - 2] === name) {
            docs.push({ id: parts[parts.length - 1], data: () => ({ ...data }) });
          }
        }
        return { docs, empty: docs.length === 0, forEach: (fn) => docs.forEach(fn) };
      },
    };
  }

  async runTransaction(fn) {
    // Serialize transactions like Firestore contention retries do, so
    // concurrency tests cannot both read the same pre-claim state.
    const run = async () => {
      const writes = [];
      const tx = {
        get: async (ref) => ref.get(),
        update: (ref, data) => writes.push(() => ref._updateNow(data)),
        set: (ref, data, opts) => writes.push(() => ref._setNow(data, opts)),
        delete: (ref) => writes.push(() => this.store.delete(ref.path)),
      };
      const result = await fn(tx);
      writes.forEach((w) => w());
      return result;
    };
    const result = this.txQueue.then(run, run);
    this.txQueue = result.catch(() => {});
    return result;
  }

  batch() {
    const writes = [];
    return {
      set: (ref, data, opts) => writes.push(() => ref._setNow(data, opts)),
      update: (ref, data) => writes.push(() => ref._updateNow(data)),
      delete: (ref) => writes.push(() => this.store.delete(ref.path)),
      commit: async () => writes.forEach((w) => w()),
    };
  }
}

class FakeDocRef {
  constructor(db, path) { this.db = db; this.path = path; this.id = path.split('/').pop(); }

  async get() {
    const data = this.db.store.get(this.path);
    return { exists: data !== undefined, id: this.id, ref: this, data: () => (data ? { ...data } : undefined) };
  }

  _setNow(data, opts) {
    const cleaned = applyUpdate(opts?.merge ? (this.db.store.get(this.path) || {}) : {}, data);
    this.db.store.set(this.path, cleaned);
  }

  _updateNow(data) {
    const current = this.db.store.get(this.path);
    if (current === undefined) throw new Error(`No document to update: ${this.path}`);
    this.db.store.set(this.path, applyUpdate(current, data));
  }

  async set(data, opts) { this._setNow(data, opts); }
  async update(data) { this._updateNow(data); }
  async delete() { this.db.store.delete(this.path); }
  collection(name) { return new FakeCollection(this.db, `${this.path}/${name}`); }
}

class FakeQuery {
  constructor(db, path, filters = [], order = null, limitN = null) {
    this.db = db; this.path = path; this.filters = filters; this.order = order; this.limitN = limitN;
  }

  where(field, op, value) { return new FakeQuery(this.db, this.path, [...this.filters, [field, op, value]], this.order, this.limitN); }
  orderBy(field, dir = 'asc') { return new FakeQuery(this.db, this.path, this.filters, [field, dir], this.limitN); }
  limit(n) { return new FakeQuery(this.db, this.path, this.filters, this.order, n); }

  async get() {
    const prefix = `${this.path}/`;
    let docs = [];
    for (const [path, data] of this.db.store.entries()) {
      if (!path.startsWith(prefix)) continue;
      const rest = path.slice(prefix.length);
      if (rest.includes('/')) continue;
      if (this.filters.every(([f, op, v]) => compare(data[f], op, v))) {
        docs.push({ id: rest, ref: new FakeDocRef(this.db, path), exists: true, data: () => ({ ...data }) });
      }
    }
    if (this.order) {
      const [field, dir] = this.order;
      docs.sort((a, b) => {
        const av = a.data()[field]; const bv = b.data()[field];
        const at = av instanceof Date ? av.getTime() : av; const bt = bv instanceof Date ? bv.getTime() : bv;
        return dir === 'desc' ? bt - at : at - bt;
      });
    }
    if (this.limitN) docs = docs.slice(0, this.limitN);
    return { docs, empty: docs.length === 0, size: docs.length, forEach: (fn) => docs.forEach(fn) };
  }
}

class FakeCollection extends FakeQuery {
  doc(id) { return new FakeDocRef(this.db, `${this.path}/${id}`); }

  async add(data) {
    const id = `auto${++this.db.seq}`;
    const ref = this.doc(id);
    ref._setNow(data);
    return ref;
  }
}

function makeFakeAuth(users) {
  return {
    async verifyIdToken(token, checkRevoked = false) {
      const user = users[token];
      if (!user) throw new Error('invalid token');
      if (checkRevoked && user.revoked) {
        const e = new Error('token revoked'); e.code = 'auth/id-token-revoked'; throw e;
      }
      return { ...user };
    },
    async getUser(uid) {
      const user = Object.values(users).find((u) => u.uid === uid);
      if (!user && !this._claims?.[uid]) { const e = new Error('user not found'); e.code = 'auth/user-not-found'; throw e; }
      return { uid, email: user?.email || null, emailVerified: user?.email_verified ?? user?.emailVerified ?? false, customClaims: this._claims?.[uid] || user?.customClaims || {} };
    },
    async getUserByEmail(email) {
      const user = Object.values(users).find((u) => u.email === email);
      if (!user) { const e = new Error('user not found'); e.code = 'auth/user-not-found'; throw e; }
      return { uid: user.uid, email, emailVerified: user.email_verified ?? user.emailVerified ?? false, customClaims: this._claims?.[user.uid] || user.customClaims || {} };
    },
    _claims: {}, _revoked: [],
    async setCustomUserClaims(uid, claims) { this._claims[uid] = claims; },
    async revokeRefreshTokens(uid) { this._revoked.push(uid); },
    async generatePasswordResetLink() { throw new Error('not used'); },
  };
}

module.exports = { FakeDb, FakeFieldValue, makeFakeAuth };
