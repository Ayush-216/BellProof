import { randomBytes, createHash, scrypt, timingSafeEqual } from 'node:crypto';
import { promisify } from 'node:util';

const derive = promisify(scrypt);
const random = () => randomBytes(32).toString('hex');
const digest = (value) => createHash('sha256').update(value).digest('hex');
const lifetime = 8 * 60 * 60 * 1000;

export function accounts(db, write) {
  db.exec(`
    CREATE TABLE IF NOT EXISTS users(
      username TEXT PRIMARY KEY, role TEXT NOT NULL CHECK(role IN ('admin','parent')),
      salt TEXT NOT NULL, verifier BLOB NOT NULL,
      children TEXT, version INTEGER NOT NULL DEFAULT 0
    ) STRICT;
    CREATE TABLE IF NOT EXISTS sessions(
      hash TEXT PRIMARY KEY, username TEXT NOT NULL REFERENCES users(username),
      binding TEXT NOT NULL, expires INTEGER NOT NULL
    ) STRICT;
    CREATE TABLE IF NOT EXISTS invites(hash TEXT PRIMARY KEY, expires INTEGER NOT NULL) STRICT;
  `);
  return {
    invite() {
      const token = random();
      db.prepare('INSERT INTO invites VALUES (?,?)').run(digest(token), Date.now() + 900000);
      return token;
    },
    async authenticate({ username, password, invite }, register, previous) {
      const user = db.prepare('SELECT * FROM users WHERE username=?').get(username);
      const salt = register ? random() : (user?.salt ?? random());
      const verifier = await derive(password, salt, 64, {
        N: 32768,
        r: 8,
        p: 3,
        maxmem: 64 * 1024 * 1024,
      });
      return write(() => {
        if (register) {
          if (db.prepare('SELECT 1 FROM users WHERE username=?').get(username)) return null;
          if (
            invite &&
            !db
              .prepare('DELETE FROM invites WHERE hash=? AND expires>?')
              .run(digest(invite), Date.now()).changes
          )
            return null;
          db.prepare('INSERT INTO users(username,role,salt,verifier) VALUES (?,?,?,?)').run(
            username,
            invite ? 'admin' : 'parent',
            salt,
            verifier,
          );
        } else if (!user || !timingSafeEqual(verifier, user.verifier)) return null;
        const token = random();
        db.prepare('DELETE FROM sessions WHERE hash=? OR expires<=?').run(
          digest(previous),
          Date.now(),
        );
        db.prepare('INSERT INTO sessions VALUES (?,?,?,?)').run(
          digest(token),
          username,
          random(),
          Date.now() + lifetime,
        );
        return token;
      });
    },
    session(token) {
      return db
        .prepare(
          'SELECT username,role,binding FROM sessions JOIN users USING(username) WHERE hash=? AND expires>?',
        )
        .get(digest(token), Date.now());
    },
    logout(token) {
      db.prepare('DELETE FROM sessions WHERE hash=?').run(digest(token));
    },
    family(username) {
      const row = db.prepare('SELECT version,children FROM users WHERE username=?').get(username);
      return { ...row, children: JSON.parse(row.children) };
    },
    save(username, { version, children }) {
      return (
        db
          .prepare('UPDATE users SET children=?,version=version+1 WHERE username=? AND version=?')
          .run(JSON.stringify(children), username, version).changes === 1
      );
    },
  };
}
