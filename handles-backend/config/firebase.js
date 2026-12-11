const admin = require('firebase-admin');
const crypto = require('crypto');

// Initialize Firebase Admin SDK from environment variables if configured.
// Otherwise, fall back to an in-memory Realtime Database mock so the app
// boots and works locally without external database credentials.

function loadServiceAccount() {
  if (process.env.FIREBASE_SERVICE_ACCOUNT) {
    try {
      const obj = JSON.parse(process.env.FIREBASE_SERVICE_ACCOUNT);
      return {
        projectId: obj.project_id || obj.projectId,
        clientEmail: obj.client_email || obj.clientEmail,
        privateKey: obj.private_key || obj.privateKey
      };
    } catch (err) {
      // fallthrough to individual env vars
    }
  }

  const rawKey = (process.env.FIREBASE_PRIVATE_KEY || '').trim().replace(/^["']|["']$/g, '');
  const privateKey = rawKey.replace(/\\n/g, '\n');
  return {
    projectId: process.env.FIREBASE_PROJECT_ID,
    clientEmail: process.env.FIREBASE_CLIENT_EMAIL,
    privateKey
  };
}

function hasFirebaseConfig(serviceAccount) {
  return Boolean(
    serviceAccount &&
    serviceAccount.projectId &&
    serviceAccount.clientEmail &&
    serviceAccount.privateKey &&
    serviceAccount.privateKey.includes('-----BEGIN') &&
    process.env.FIREBASE_DATABASE_URL
  );
}

// MOCKED — in-memory Firebase Realtime Database compatible stub (data lost on container sleep)
function createInMemoryDatabase() {
  const store = {};
  let pushCounter = 0;

  function clone(value) {
    if (value === undefined || value === null) return value ?? null;
    return JSON.parse(JSON.stringify(value));
  }

  function splitPath(pathStr) {
    return String(pathStr || '')
      .split('/')
      .map((s) => s.trim())
      .filter(Boolean);
  }

  function getAt(segments) {
    let curr = store;
    for (const seg of segments) {
      if (curr === null || curr === undefined || typeof curr !== 'object') {
        return null;
      }
      curr = curr[seg];
    }
    return curr === undefined ? null : curr;
  }

  function setAt(segments, value) {
    if (segments.length === 0) {
      for (const k of Object.keys(store)) delete store[k];
      if (value && typeof value === 'object') {
        Object.assign(store, clone(value));
      }
      return;
    }

    if (value === null || value === undefined) {
      let curr = store;
      for (let i = 0; i < segments.length - 1; i++) {
        const seg = segments[i];
        if (!curr[seg] || typeof curr[seg] !== 'object') return;
        curr = curr[seg];
      }
      delete curr[segments[segments.length - 1]];
      return;
    }

    let curr = store;
    for (let i = 0; i < segments.length - 1; i++) {
      const seg = segments[i];
      if (!curr[seg] || typeof curr[seg] !== 'object') {
        curr[seg] = {};
      }
      curr = curr[seg];
    }
    curr[segments[segments.length - 1]] = clone(value);
  }

  function updateAt(segments, updates) {
    if (!updates || typeof updates !== 'object') return;
    for (const [key, value] of Object.entries(updates)) {
      const childSegments = splitPath(key);
      setAt(segments.concat(childSegments), value);
    }
  }

  function createSnapshot(key, data) {
    const cloned = data === undefined ? null : clone(data);
    return {
      key: key ?? null,
      exists() {
        return cloned !== null && cloned !== undefined;
      },
      val() {
        return cloned;
      },
      forEach(callback) {
        if (!cloned || typeof cloned !== 'object') return false;
        for (const childKey of Object.keys(cloned)) {
          const stop = callback(createSnapshot(childKey, cloned[childKey]));
          if (stop === true) return true;
        }
        return false;
      }
    };
  }

  function createRef(pathStr) {
    const segments = splitPath(pathStr);
    const key = segments.length ? segments[segments.length - 1] : null;

    return {
      key,
      async get() {
        return createSnapshot(key, getAt(segments));
      },
      async set(value) {
        setAt(segments, value);
      },
      async update(updates) {
        updateAt(segments, updates);
      },
      async remove() {
        setAt(segments, null);
      },
      push() {
        pushCounter += 1;
        const ts = Date.now().toString(36).padStart(9, '0');
        const seq = pushCounter.toString(36).padStart(4, '0');
        const rand = crypto.randomBytes(4).toString('hex');
        const newKey = `-${ts}${seq}${rand}`;
        return createRef([...segments, newKey].join('/'));
      },
      orderByChild(childField) {
        return {
          equalTo(targetValue) {
            return {
              async get() {
                const parent = getAt(segments);
                if (!parent || typeof parent !== 'object') {
                  return createSnapshot(key, null);
                }
                const matched = {};
                for (const childKey of Object.keys(parent)) {
                  const item = parent[childKey];
                  if (item && typeof item === 'object' && item[childField] === targetValue) {
                    matched[childKey] = item;
                  }
                }
                return createSnapshot(key, Object.keys(matched).length ? matched : null);
              }
            };
          }
        };
      },
      async transaction(updateFn) {
        const current = clone(getAt(segments));
        const nextVal = updateFn(current);
        if (nextVal === undefined) {
          return {
            committed: false,
            snapshot: createSnapshot(key, current)
          };
        }
        setAt(segments, nextVal);
        return {
          committed: true,
          snapshot: createSnapshot(key, nextVal)
        };
      }
    };
  }

  return {
    ref(pathStr = '') {
      return createRef(pathStr);
    }
  };
}

let db;
const serviceAccount = loadServiceAccount();

if (hasFirebaseConfig(serviceAccount)) {
  try {
    if (!admin.apps.length) {
      admin.initializeApp({
        credential: admin.credential.cert({
          projectId: serviceAccount.projectId,
          clientEmail: serviceAccount.clientEmail,
          privateKey: serviceAccount.privateKey
        }),
        databaseURL: process.env.FIREBASE_DATABASE_URL
      });
    }
    db = admin.database();
  } catch (err) {
    console.warn(`[AI Studio] Firebase initialization failed (${err.message}) — falling back to in-memory database mock`);
    db = createInMemoryDatabase();
  }
} else {
  console.warn('[AI Studio] Firebase credentials not configured — using in-memory database mock');
  db = createInMemoryDatabase();
}

module.exports = { admin, db };
