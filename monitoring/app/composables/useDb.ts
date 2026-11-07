import PouchDB from 'pouchdb'
import PouchDBAdapterIdb from 'pouchdb-adapter-idb'

PouchDB.plugin(PouchDBAdapterIdb)

export type DbKind = 'sessions' | 'gaps' | 'users' | 'districts' | 'facilities'

/**
 * Database name prefix, from NUXT_PUBLIC_COUCHDB_PREFIX (default `penplus`).
 *
 * A demo build sets it to `penplus_demo` so the client can present against the
 * live CouchDB URL without touching real field data. The prefix covers the
 * local PouchDB names too, so demo and real data never mix on one device.
 */
export function dbPrefix(): string {
  return (useRuntimeConfig().public.couchdbPrefix as string) || 'penplus'
}

export function dbName(kind: DbKind): string {
  return `${dbPrefix()}_${kind}`
}

// Created on first use rather than at import time, because the prefix comes
// from runtime config, which isn't available at module scope.
let dbs: {
  sessionsDb: PouchDB.Database
  gapsDb: PouchDB.Database
  usersDb: PouchDB.Database
  districtsDb: PouchDB.Database
} | null = null

export function useDb() {
  if (!dbs) {
    dbs = {
      sessionsDb: new PouchDB(dbName('sessions'), { adapter: 'idb' }),
      gapsDb: new PouchDB(dbName('gaps'), { adapter: 'idb' }),
      usersDb: new PouchDB(dbName('users'), { adapter: 'idb' }),
      districtsDb: new PouchDB(dbName('districts'), { adapter: 'idb' }),
    }
  }

  return dbs
}
