import assert from "node:assert/strict";
import { mkdtempSync, rmSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import test from "node:test";
import { openDatabase } from "../src/database.js";
import { menu } from "../src/menu.js";
import {
  BookingError, checkAvailability, configureTables, createReservation, listReservations, reservationMenuNames, updateReservationStatus
} from "../src/booking.js";

function fixture(t) {
  const directory = mkdtempSync(path.join(os.tmpdir(), "plataran-test-"));
  const db = openDatabase(path.join(directory, "test.sqlite"));
  t.after(() => {
    db.close();
    rmSync(directory, { recursive: true, force: true });
  });
  return db;
}

const futureTuesday = () => {
  const date = new Date();
  date.setDate(date.getDate() + 1);
  while (date.getDay() !== 2) date.setDate(date.getDate() + 1);
  return date.toISOString().slice(0, 10);
};

function booking(date, overrides = {}) {
  return {
    name: "Test Guest", email: "guest@example.com", phone: "+3612345678",
    date, startTime: "14:00", endTime: "15:30", guests: 2, menuItems: [], notes: "", ...overrides
  };
}

test("availability reflects configured table sizes and overlapping pending requests", t => {
  const db = fixture(t);
  configureTables(db, [{ id: null, seats: 2 }]);
  const date = futureTuesday();
  assert.equal(checkAvailability(db, { date, startTime: "14:00", endTime: "15:00", guests: 2 }).available, true);
  createReservation(db, booking(date));
  assert.equal(checkAvailability(db, { date, startTime: "14:30", endTime: "15:00", guests: 2 }).available, false);
  assert.equal(checkAvailability(db, { date, startTime: "15:30", endTime: "16:00", guests: 2 }).available, true);
  assert.equal(checkAvailability(db, { date, startTime: "14:30", endTime: "15:00", guests: 3 }).available, false);
});

test("a declined request releases its table and Monday is rejected", t => {
  const db = fixture(t);
  configureTables(db, [{ id: null, seats: 4 }]);
  const date = futureTuesday();
  const request = createReservation(db, booking(date));
  updateReservationStatus(db, request.id, "rejected");
  assert.equal(checkAvailability(db, { date, startTime: "14:00", endTime: "15:00", guests: 4 }).available, true);
  assert.throws(() => checkAvailability(db, { date: "2030-01-07", startTime: "14:00", endTime: "15:00", guests: 2 }), BookingError);
});

test("a booking cannot be created before table inventory is configured", t => {
  const db = fixture(t);
  assert.throws(() => createReservation(db, booking(futureTuesday())), error => error instanceof BookingError && error.status === 503);
});

test("table capacity cannot be reduced below an upcoming confirmed reservation", t => {
  const db = fixture(t);
  configureTables(db, [{ id: null, seats: 4 }]);
  const request = createReservation(db, booking(futureTuesday(), { guests: 3 }));
  updateReservationStatus(db, request.id, "confirmed");
  assert.throws(
    () => configureTables(db, [{ id: request.tableId, seats: 2 }]),
    error => error instanceof BookingError && error.status === 409
  );
});

test("multiple optional menu preferences are retained with the request", t => {
  const db = fixture(t);
  configureTables(db, [{ id: null, seats: 2 }]);
  createReservation(db, booking(futureTuesday(), { menuItems: ["nasi-kuning", "sate-ayam", "gado-gado", "cendol"] }));
  assert.deepEqual(listReservations(db)[0].menu_items, ["nasi-kuning", "sate-ayam", "gado-gado", "cendol"]);
});

test("retired menu items stay readable on existing reservations", () => {
  assert.deepEqual(
    reservationMenuNames(["klappertaart", "meat-lovers", "nasi-tumpeng", "bakwan-surabaya", "asinan-betawi", "sate-ayam"]),
    ["Klappertaart", "Meat Lovers", "Nasi Tumpeng", "Bakwan Surabaya", "Asinan Betawi", "Sate Ayam"]
  );
});

test("the menu reflects the requested dishes and categories", () => {
  const namesIn = category => menu.filter(item => item.category === category).map(item => item.name);
  assert.deepEqual(namesIn("Finger bites"), ["Veggies"]);
  assert.deepEqual(namesIn("Signatures"), ["Nasi Kuning", "Nasi Rames Padang", "Nasi Rames Manado"]);
  assert.deepEqual(namesIn("Salad"), ["Gado Gado", "Ketoprak"]);
  assert.deepEqual(namesIn("Desserts"), ["Cendol", "Ketan Hitam", "Dadar Gulung"]);
  assert.equal(menu.length, 28);
});
