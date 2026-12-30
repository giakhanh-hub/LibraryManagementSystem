// Fills an empty database from seed.json and keeps its dates meaningful for a returning visitor.
import { addDays, daysBetween, showDay, stamp, ymd } from './text.js'
import { TABLES } from './store.js'

/** Dates in seed.json are distances from the day it was exported; they become distances from today. */
export function fill(db, seed, now) {
  const today = ymd(now)
  for (const [table, { columns, dates, rows }] of Object.entries(seed.tables)) {
    for (const values of rows) {
      const row = {}
      columns.forEach((column, index) => {
        const value = values[index]
        row[column] = value === null || !dates[column] ? value
          : dates[column] === 'd' ? addDays(today, value) : stamp(new Date(now.getTime() + value * 1000))
      })
      db.put(table, row)
    }
  }
  db.setMeta('seed', { version: seed.version, seededOn: today, seenOn: today })
}

const DAY = /\d{4}-\d{2}-\d{2}/g
const SHOWN = /(\d{2})\/(\d{2})\/(\d{4})/g

/**
 * A visitor who comes back after more than AWAY days would find every loan months overdue.
 * Every date then moves forward by the time they were away, so the library looks as they left it.
 */
export const AWAY = 7
export function keepCurrent(db, seed, now) {
  const today = ymd(now)
  const state = db.meta.seed
  const gap = daysBetween(state.seenOn, today)
  if (gap === 0) return false
  if (gap > AWAY) {
    for (const table of Object.keys(TABLES)) {
      const columns = Object.keys(seed.tables[table]?.dates ?? {}).concat(table === 'notifications' ? ['created_at', 'read_at'] : [])
      if (!columns.length) continue
      for (const row of db.all(table)) {
        const moved = { ...row }
        // only the calendar day moves, the time of day stays
        for (const column of columns) if (moved[column]) moved[column] = moved[column].replace(DAY, value => addDays(value, gap))
        if (table === 'notifications') {
          moved.message = moved.message.replace(SHOWN, (_, d, m, y) => showDay(addDays(`${y}-${m}-${d}`, gap)))
          moved.dedupe_key = moved.dedupe_key.replace(DAY, value => addDays(value, gap))
        }
        db.put(table, moved)
      }
    }
  }
  db.setMeta('seed', { ...state, seenOn: today })
  return gap > AWAY
}
