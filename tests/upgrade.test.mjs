// Upgrading a database from the first schema, with a backup that can be restored.
// PHP_BIN=/path/to/php node --test tests/upgrade.test.mjs   (MYSQLDUMP and MYSQL if not on PATH)
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { PHP, environment, root, sql, temporaryDirectory } from './support.mjs'

const env = environment({ TEST_DB_NAME: 'library_upgrade_test', DB_NAME: 'library_upgrade_test' })
const php = code => execFileSync(PHP, ['-r', `require 'api/src/bootstrap.php'; require 'db/Migrator.php'; ${code}`], { cwd: root, env }).toString()
const counts = () => sql(env, `SELECT (SELECT COUNT(*) FROM books) AS books, (SELECT COUNT(*) FROM loans) AS loans,
  (SELECT COUNT(*) FROM loans WHERE returned_on IS NULL) AS open, (SELECT COUNT(*) FROM members) AS members`)[0]

function firstSchema() {
  php(`$db = Library\\Database::connect(null); $db->exec('DROP DATABASE IF EXISTS library_upgrade_test');
    $db->exec('CREATE DATABASE library_upgrade_test CHARACTER SET utf8mb4'); $db->exec('USE library_upgrade_test');
    Migrator::runFile($db, 'db/schema.sql'); $db->exec("SET @demo_hash = '-'"); Migrator::runFile($db, 'db/seed.sql');`)
}

test('existing loans survive the upgrade and the backup restores the old database', () => {
  firstSchema()
  // registered under the old rule: a teacher nobody had reviewed
  sql(env, `INSERT INTO members (member_type, full_name, email, password_hash, state) VALUES ('teacher', 'Tự Đăng Ký', 'cu@example.com', '-', 'active')`)
  const teachers = () => sql(env, "SELECT COUNT(*) AS n FROM members WHERE member_type = 'teacher' AND member_code IS NOT NULL")[0].n
  const reviewed = teachers()
  const before = counts()
  const copies = sql(env, 'SELECT SUM(copies) AS n FROM books')[0].n
  const folder = temporaryDirectory()
  const backup = join(folder.path, 'before.sql')
  try {
    const migrate = args => execFileSync(PHP, [join(root, 'db/migrate.php'), ...args], { env, stdio: 'pipe' }).toString()
    assert.throws(() => migrate([]), 'a backup choice is required')
    assert.match(migrate([`--backup=${backup}`]), /002-library-operations, 003-password-reset/)
    assert.deepEqual(counts(), before)
    assert.equal(sql(env, "SELECT member_type FROM members WHERE email = 'cu@example.com'")[0].member_type, 'student')
    assert.equal(teachers(), reviewed, 'accounts with a reader code keep their type')
    assert.equal(sql(env, 'SELECT COUNT(*) AS n FROM book_copies')[0].n, Number(copies))
    assert.equal(sql(env, 'SELECT COUNT(*) AS n FROM loans WHERE copy_id IS NOT NULL')[0].n, 0, 'no copy is invented for old loans')
    assert.doesNotMatch(migrate(['--no-backup']), /00[23]-/, 'running again changes nothing')
    assert.match(readFileSync(backup, 'utf8'), /CREATE TABLE `books`/)

    const port = env.DB_PORT ? [`-P${env.DB_PORT}`] : []
    php(`$db = Library\\Database::connect(null); $db->exec('DROP DATABASE library_upgrade_test');
      $db->exec('CREATE DATABASE library_upgrade_test CHARACTER SET utf8mb4');`)
    execFileSync(process.env.MYSQL || 'mysql', [`-h${env.DB_HOST || '127.0.0.1'}`, ...port, `-u${env.DB_USER || 'root'}`, '--default-character-set=utf8mb4', 'library_upgrade_test'],
      { env, input: readFileSync(backup) })
    assert.deepEqual(counts(), before)
    assert.equal(sql(env, 'SELECT SUM(copies) AS n FROM books')[0].n, copies)
  } finally {
    folder.remove()
  }
})
