// Patch a private copy of the frozen better-sqlite3 driver. Never edit node_modules.
import { cpSync, readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
cpSync(join(process.argv[2], 'src'), 'src', { recursive: true })
function replace(file, from, to) {
  const source = readFileSync(file, 'utf8')
  if (source.split(from).length !== 2) throw Error('Driver source changed')
  writeFileSync(file, source.replace(from, to))
}
const db = 'src/objects/database.cpp'
replace(
  'src/better_sqlite3.cpp',
  'Addon::ConfigureURI();',
  `
  exports->Set(context, InternalizedFromLatin1(isolate, "sigmaKeyABI"), v8::Integer::New(isolate, 1)).FromJust();
`,
)
replace(
  db,
  'assert(sqlite3_db_mutex(db_handle) == NULL);',
  `
  // The ninth argument is supplied only by the encrypted provider.
  if (info.Length() != 9 || !node::Buffer::HasInstance(info[8]) ||
      node::Buffer::Length(info[8]) != 32 ||
      sqlite3_key(db_handle, node::Buffer::Data(info[8]), 32) != SQLITE_OK) {
    sqlite3_close(db_handle);
    isolate->ThrowException(v8::Exception::Error(v8::String::NewFromUtf8Literal(isolate, "SQLCIPHER_KEY_REQUIRED")));
    return;
  }
`,
)
replace(db, 'SQLITE_DBCONFIG_ENABLE_LOAD_EXTENSION, 1', 'SQLITE_DBCONFIG_ENABLE_LOAD_EXTENSION, 0')
for (const method of ['backup', 'serialize', 'loadExtension', 'unsafeMode']) {
  const line = 'SetPrototypeMethod(isolate, data, t, "' + method + '", JS_' + method + ');'
  replace(db, line, '// Disabled in the service driver')
}
