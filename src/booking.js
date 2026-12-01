import { randomUUID } from "node:crypto";
import { menu } from "./menu.js";

export class BookingError extends Error {
  constructor(message, status = 400) {
    super(message);
    this.status = status;
  }
}

const timePattern = /^(?:1[2-9]|20|21):(00|30)$/;
const legacyMenuNames = new Map([
  ["klappertaart", "Klappertaart"],
  ["meat-lovers", "Meat Lovers"],
  ["nasi-tumpeng", "Nasi Tumpeng"],
  ["bakwan-surabaya", "Bakwan Surabaya"],
  ["asinan-betawi", "Asinan Betawi"]
]);

function budapestNow(now = new Date()) {
  const parts = new Intl.DateTimeFormat("en-CA", {
    timeZone: "Europe/Budapest",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    hourCycle: "h23"
  }).formatToParts(now);
  return Object.fromEntries(parts.filter(part => part.type !== "literal").map(part => [part.type, part.value]));
}

function validateDate(date) {
  if (typeof date !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(date)) {
    throw new BookingError("Choose a valid reservation date.");
  }
  const parsed = new Date(`${date}T12:00:00.000Z`);
  if (Number.isNaN(parsed.valueOf()) || parsed.toISOString().slice(0, 10) !== date) {
    throw new BookingError("Choose a valid reservation date.");
  }
  const today = budapestNow();
  const todayString = `${today.year}-${today.month}-${today.day}`;
  if (date < todayString) throw new BookingError("Choose today or a future date.");
  if (parsed.getUTCDay() === 1) throw new BookingError("We are closed on Mondays.");
  return parsed;
}

export function validateSlot({ date, startTime, endTime }, now = new Date()) {
  validateDate(date);
  if (!timePattern.test(startTime ?? "") || !timePattern.test(endTime ?? "")) {
    throw new BookingError("Choose times in 30-minute increments, between 12:00 and 21:00.");
  }
  const toMinutes = value => {
    const [hour, minute] = value.split(":").map(Number);
    return hour * 60 + minute;
  };
  const start = toMinutes(startTime);
  const end = toMinutes(endTime);
  if (end <= start) throw new BookingError("Your end time must be after your arrival time.");
  if (date === (() => {
    const today = budapestNow(now);
    return `${today.year}-${today.month}-${today.day}`;
  })()) {
    const current = budapestNow(now);
    if (start <= Number(current.hour) * 60 + Number(current.minute)) {
      throw new BookingError("Choose a future arrival time.");
    }
  }
  return { start, end };
}

function findTable(db, date, start, end, guests) {
  const tables = db.prepare("SELECT id, seats FROM dining_tables WHERE active = 1 AND seats >= ? ORDER BY seats, id").all(guests);
  for (const table of tables) {
    const conflict = db.prepare(`
      SELECT 1 FROM reservations
      WHERE table_id = ? AND date = ? AND status IN ('pending', 'confirmed')
        AND start_time < ? AND end_time > ?
      LIMIT 1
    `).get(table.id, date, end, start);
    if (!conflict) return table;
  }
  return null;
}

export function checkAvailability(db, { date, startTime, endTime, guests }, now) {
  const slot = validateSlot({ date, startTime, endTime }, now);
  if (!Number.isInteger(guests) || guests < 1 || guests > 20) {
    throw new BookingError("Party size must be between 1 and 20.");
  }
  const table = findTable(db, date, startTime, endTime, guests);
  return { available: Boolean(table), tableId: table?.id ?? null, start: slot.start, end: slot.end };
}

export function createReservation(db, input, now) {
  const { start, end } = validateSlot(input, now);
  if (!Number.isInteger(input.guests) || input.guests < 1 || input.guests > 20) {
    throw new BookingError("Party size must be between 1 and 20.");
  }
  const name = typeof input.name === "string" ? input.name.trim() : "";
  const email = typeof input.email === "string" ? input.email.trim() : "";
  const phone = typeof input.phone === "string" ? input.phone.trim() : "";
  const notes = typeof input.notes === "string" ? input.notes.trim() : "";
  if (name.length < 2 || name.length > 100) throw new BookingError("Enter your name (2–100 characters).");
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) || email.length > 254) throw new BookingError("Enter a valid email address.");
  if (!/^\+?[0-9\s().-]{7,24}$/.test(phone)) throw new BookingError("Enter a valid phone number.");
  if (notes.length > 500) throw new BookingError("Your note must be 500 characters or fewer.");
  const menuItems = input.menuItems ?? [];
  if (!Array.isArray(menuItems) || menuItems.length > 8 || menuItems.some(id => !menu.some(item => item.id === id))) {
    throw new BookingError("One or more selected menu items are not available.");
  }

  db.exec("BEGIN IMMEDIATE");
  try {
    const table = findTable(db, input.date, start, end, input.guests);
    if (!table) {
      const tablesExist = db.prepare("SELECT 1 FROM dining_tables WHERE active = 1 LIMIT 1").get();
      if (!tablesExist) throw new BookingError("Online booking is not set up yet. Please call us to reserve.", 503);
      throw new BookingError("That time has just been taken. Please choose another time.", 409);
    }
    const id = randomUUID();
    db.prepare(`
      INSERT INTO reservations
        (id, name, email, phone, date, start_time, end_time, guests, menu_items, notes, status, table_id, created_at)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'pending', ?, ?)
    `).run(id, name, email, phone, input.date, input.startTime, input.endTime, input.guests,
      JSON.stringify(menuItems), notes, table.id, new Date().toISOString());
    db.exec("COMMIT");
    return { id, name, email, phone, date: input.date, startTime: input.startTime, endTime: input.endTime,
      guests: input.guests, menuItems, notes, status: "pending", tableId: table.id };
  } catch (error) {
    db.exec("ROLLBACK");
    throw error;
  }
}

export function listReservations(db, status = "all") {
  const rows = status === "all"
    ? db.prepare("SELECT * FROM reservations ORDER BY date, start_time").all()
    : db.prepare("SELECT * FROM reservations WHERE status = ? ORDER BY date, start_time").all(status);
  return rows.map(row => ({ ...row, menu_items: JSON.parse(row.menu_items) }));
}

export function updateReservationStatus(db, id, status) {
  if (!["confirmed", "rejected", "cancelled"].includes(status)) {
    throw new BookingError("Choose a valid reservation status.");
  }
  const result = db.prepare("UPDATE reservations SET status = ? WHERE id = ? AND status IN ('pending', 'confirmed')").run(status, id);
  if (result.changes === 0) throw new BookingError("This reservation was not found or is already closed.", 404);
}

export function configureTables(db, tables) {
  if (!Array.isArray(tables) || tables.length > 30) throw new BookingError("Add between 0 and 30 tables.");
  const ids = new Set();
  for (const table of tables) {
    if (table.id !== null && (!Number.isInteger(table.id) || table.id < 1)) throw new BookingError("Invalid table identifier.");
    if (table.id !== null && ids.has(table.id)) throw new BookingError("A table appears more than once.");
    if (table.id !== null) ids.add(table.id);
    if (!Number.isInteger(table.seats) || table.seats < 1 || table.seats > 20) throw new BookingError("Each table must seat 1–20 guests.");
  }

  db.exec("BEGIN IMMEDIATE");
  try {
    const active = db.prepare("SELECT id FROM dining_tables WHERE active = 1").all().map(row => row.id);
    const submittedIds = new Set(tables.filter(table => table.id !== null).map(table => table.id));
    const removed = active.filter(id => !submittedIds.has(id));
    for (const id of removed) {
      const booked = db.prepare("SELECT 1 FROM reservations WHERE table_id = ? AND status IN ('pending', 'confirmed') AND date >= ? LIMIT 1")
        .get(id, `${budapestNow().year}-${budapestNow().month}-${budapestNow().day}`);
      if (booked) throw new BookingError("A table with upcoming reservations cannot be removed. Close or move those bookings first.", 409);
      db.prepare("UPDATE dining_tables SET active = 0 WHERE id = ?").run(id);
    }
    const today = budapestNow();
    const todayString = `${today.year}-${today.month}-${today.day}`;
    const nextId = db.prepare("SELECT COALESCE(MAX(id), 0) + 1 AS id FROM dining_tables").get().id;
    let newId = nextId;
    const save = db.prepare("INSERT INTO dining_tables (id, seats, active) VALUES (?, ?, 1) ON CONFLICT(id) DO UPDATE SET seats = excluded.seats, active = 1");
    for (const table of tables) {
      if (table.id !== null) {
        const upcoming = db.prepare(`
          SELECT MAX(guests) AS guests FROM reservations
          WHERE table_id = ? AND status IN ('pending', 'confirmed') AND date >= ?
        `).get(table.id, todayString).guests;
        if (upcoming !== null && table.seats < upcoming) {
          throw new BookingError("A table’s capacity cannot be reduced below the size of an upcoming booking.", 409);
        }
      }
      save.run(table.id ?? newId++, table.seats);
    }
    db.exec("COMMIT");
  } catch (error) {
    db.exec("ROLLBACK");
    throw error;
  }
}

export function activeTables(db) {
  return db.prepare("SELECT id, seats FROM dining_tables WHERE active = 1 ORDER BY id").all();
}

export function reservationMenuNames(ids) {
  return ids.map(id => menu.find(item => item.id === id)?.name ?? legacyMenuNames.get(id)).filter(Boolean);
}
