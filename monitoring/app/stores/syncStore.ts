import { defineStore } from 'pinia'
import PouchDB from 'pouchdb'
import { dbName, useDb } from '~/composables/useDb'
import { getCompetencyStatus, getLatestItemScores } from '~/composables/useCompetency'
import { getToolBySlug } from '~/data/evaluationItemData'
import type { ISession } from '~/interfaces/ISession'
import { useSessionStore } from './sessionStore'
import { useGapStore } from './gapStore'
import { useUserStore } from './userStore'
import { useDistrictStore } from './districtStore'

export type SyncState = 'idle' | 'active' | 'paused' | 'error'

export const useSyncStore = defineStore('sync', () => {
  const { sessionsDb, gapsDb, usersDb, districtsDb } = useDb()

  const sessionsState = ref<SyncState>('idle')
  const gapsState = ref<SyncState>('idle')
  const usersState = ref<SyncState>('idle')
  const districtsState = ref<SyncState>('idle')
  const sessionsError = ref<string | null>(null)
  const gapsError = ref<string | null>(null)
  const usersError = ref<string | null>(null)
  const districtsError = ref<string | null>(null)
  const lastSyncedAt = ref<number | null>(null)

  let sessionsSync: PouchDB.Replication.Sync<object> | null = null
  let gapsSync: PouchDB.Replication.Sync<object> | null = null
  let usersSync: PouchDB.Replication.Sync<object> | null = null
  let districtsSync: PouchDB.Replication.Sync<object> | null = null

  function remoteUrl(name: string): string {
    const config = useRuntimeConfig()
    return `${(config.public.couchdbUrl as string).replace(/\/$/, '')}/${name}`
  }

  // Docs are created with syncStatus: 'pending' and nothing ever flips it — once a
  // push to CouchDB is confirmed, mark the pushed docs 'synced' so the UI badge and
  // storage cleanup's syncStatus === 'synced' check both reflect reality.
  async function markPushedDocsSynced(db: PouchDB.Database<object>, info: PouchDB.Replication.SyncResult<object>) {
    if (info.direction !== 'push') return

    for (const doc of info.change.docs) {
      const pending = doc as { syncStatus?: string }
      if (pending.syncStatus !== 'pending') continue

      try {
        await db.put({ ...doc, syncStatus: 'synced', syncedAt: Date.now() })
      } catch {
        // Doc moved on (edited/deleted) since the push — next push cycle will retry.
      }
    }
  }

  // One-shot pull of users and districts from CouchDB
  async function pullAll() {
    const userStore = useUserStore()
    const districtStore = useDistrictStore()

    try {
      console.log('Pulling users from:', remoteUrl(dbName('users')))
      await usersDb.replicate.from(remoteUrl(dbName('users')), { batch_size: 200 })
      await userStore.loadUsers()
      console.log('Users loaded:', userStore.allUsers.length)
    } catch (err) {
      console.error('Failed to pull users:', err)
      throw new Error(`Failed to sync users: ${err instanceof Error ? err.message : String(err)}`)
    }

    try {
      console.log('Pulling districts from:', remoteUrl(dbName('districts')))
      await districtsDb.replicate.from(remoteUrl(dbName('districts')), { batch_size: 200 })
      await districtStore.loadAll()
      console.log('Districts loaded:', districtStore.districts.length)
      
      if (districtStore.districts.length === 0) {
        console.warn(`No districts found. Check if ${dbName('districts')} database exists on CouchDB and contains documents.`)
      }
    } catch (err) {
      console.error('Failed to pull districts:', err)
      throw new Error(`Failed to sync districts: ${err instanceof Error ? err.message : String(err)}`)
    }
  }

  function pullUsers() {
    const userStore = useUserStore()
    userStore.pullFromCouchDb(remoteUrl(dbName('users')))
  }

  function startSync() {
    const sessionStore = useSessionStore()
    const gapStore = useGapStore()
    const userStore = useUserStore()
    const districtStore = useDistrictStore()

    sessionsSync = sessionsDb
      .sync(remoteUrl(dbName('sessions')), {
        live: true,
        retry: true,
        // Storage Cleanup frees space on this device only. Its deletions are
        // marked localPurge and must never be pushed, or the server copy of
        // the session would be deleted too. User-initiated deletes still sync.
        push: { filter: (doc: { _deleted?: boolean; localPurge?: boolean }) => !(doc._deleted && doc.localPurge) },
      })
      .on('active', () => { sessionsState.value = 'active'; sessionsError.value = null })
      .on('paused', () => { sessionsState.value = 'paused'; lastSyncedAt.value = Date.now() })
      .on('error', (err: unknown) => { sessionsState.value = 'error'; sessionsError.value = err instanceof Error ? err.message : String(err) })
      .on('change', (info) => {
        sessionStore.loadAll()
        void markPushedDocsSynced(sessionsDb, info)
      })

    gapsSync = gapsDb
      .sync(remoteUrl(dbName('gaps')), { live: true, retry: true })
      .on('active', () => { gapsState.value = 'active'; gapsError.value = null })
      .on('paused', () => { gapsState.value = 'paused'; lastSyncedAt.value = Date.now() })
      .on('error', (err: unknown) => { gapsState.value = 'error'; gapsError.value = err instanceof Error ? err.message : String(err) })
      .on('change', (info) => {
        gapStore.loadAll()
        void markPushedDocsSynced(gapsDb, info)
      })

    usersSync = usersDb
      .sync(remoteUrl(dbName('users')), { live: true, retry: true })
      .on('active', () => { usersState.value = 'active'; usersError.value = null })
      .on('paused', () => { usersState.value = 'paused'; lastSyncedAt.value = Date.now() })
      .on('error', (err: unknown) => { usersState.value = 'error'; usersError.value = err instanceof Error ? err.message : String(err) })
      .on('change', (info) => {
        userStore.loadUsers()
        void markPushedDocsSynced(usersDb, info)
      })

    districtsSync = districtsDb
      .sync(remoteUrl(dbName('districts')), { live: true, retry: true })
      .on('active', () => { districtsState.value = 'active'; districtsError.value = null })
      .on('paused', () => { districtsState.value = 'paused'; lastSyncedAt.value = Date.now() })
      .on('error', (err: unknown) => { districtsState.value = 'error'; districtsError.value = err instanceof Error ? err.message : String(err) })
      .on('change', () => districtStore.loadAll())
  }

  function stopSync() {
    sessionsSync?.cancel()
    gapsSync?.cancel()
    usersSync?.cancel()
    districtsSync?.cancel()
    sessionsSync = null
    gapsSync = null
    usersSync = null
    districtsSync = null
    sessionsState.value = 'idle'
    gapsState.value = 'idle'
    usersState.value = 'idle'
    districtsState.value = 'idle'
  }

  const cleanupRunning = ref(false)
  const lastCleanupAt = ref<number | null>(null)
  const lastCleanupPurged = ref(0)

  async function runCleanup(): Promise<{ purgedSessions: number }> {
    if (cleanupRunning.value) return { purgedSessions: 0 }
    cleanupRunning.value = true

    try {
      const THIRTY_DAYS = 30 * 24 * 60 * 60 * 1000
      const cutoff = Date.now() - THIRTY_DAYS

      // Step 1: compact both DBs — removes old MVCC revision history
      await Promise.all([sessionsDb.compact(), gapsDb.compact()])

      // Step 2: load all session docs directly from PouchDB
      const result = await sessionsDb.allDocs<ISession>({ include_docs: true })
      const allSessions = result.rows
        .map(r => r.doc!)
        .filter(d => d && d.type === 'session')

      // Step 3: group by evaluationGroupId, sorted oldest-first (needed for competency check)
      const groups = new Map<string, ISession[]>()
      for (const session of allSessions) {
        const list = groups.get(session.evaluationGroupId) ?? []
        list.push(session)
        groups.set(session.evaluationGroupId, list)
      }
      for (const list of groups.values()) {
        list.sort((a, b) => a.evalDate - b.evalDate || a.createdAt - b.createdAt)
      }

      // Step 4: purge old synced sessions from closed journeys
      let purgedSessions = 0

      for (const groupSessions of groups.values()) {
        const toolSlug = groupSessions[0]?.toolSlug
        const tool = toolSlug ? getToolBySlug(toolSlug) : undefined
        const status = getCompetencyStatus(groupSessions, tool)

        // Skip journeys still in progress
        if (status === 'in_progress') continue

        // Keep the latest session, and every session that holds an item's
        // most recent score. Competency is worked out from those scores, so
        // removing them would make a closed journey look unfinished.
        const keep = new Set<string>(
          [...getLatestItemScores(groupSessions).values()].map(entry => entry.sessionId),
        )
        const latestSession = groupSessions[groupSessions.length - 1]
        if (latestSession) keep.add(latestSession._id)
        const candidates = groupSessions.filter(session => !keep.has(session._id))

        for (const session of candidates) {
          // 30-day floor: never purge recent data regardless of sync state
          if (session.createdAt > cutoff || session.updatedAt > cutoff) continue
          // Only purge what has been confirmed synced to the server
          if (session.syncStatus !== 'synced') continue

          const doc = await sessionsDb.get(session._id)
          // Local-only deletion: the push filter in startSync() skips it, so
          // the session stays on the server.
          await sessionsDb.put({ _id: doc._id, _rev: doc._rev, _deleted: true, localPurge: true })
          purgedSessions++
        }
      }

      // Step 5: reload the store so the UI reflects the purge
      if (purgedSessions > 0) {
        const sessionStore = useSessionStore()
        await sessionStore.loadAll()
      }

      lastCleanupPurged.value = purgedSessions
      lastCleanupAt.value = Date.now()
      return { purgedSessions }
    } finally {
      cleanupRunning.value = false
    }
  }

  const isOnline = computed(() =>
    sessionsState.value === 'active' ||
    sessionsState.value === 'paused' ||
    usersState.value === 'active' ||
    usersState.value === 'paused' ||
    districtsState.value === 'active' ||
    districtsState.value === 'paused'
  )

  const hasError = computed(() =>
    sessionsState.value === 'error' ||
    gapsState.value === 'error' ||
    usersState.value === 'error' ||
    districtsState.value === 'error'
  )

  return {
    sessionsState,
    gapsState,
    usersState,
    districtsState,
    sessionsError,
    gapsError,
    usersError,
    districtsError,
    lastSyncedAt,
    isOnline,
    hasError,
    cleanupRunning,
    lastCleanupAt,
    lastCleanupPurged,
    pullAll,
    pullUsers,
    startSync,
    stopSync,
    runCleanup,
  }
})
