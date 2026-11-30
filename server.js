import "dotenv/config";
import express from "express";
import helmet from "helmet";
import nodemailer from "nodemailer";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { openDatabase } from "./src/database.js";
import {
  activeTables, BookingError, checkAvailability, configureTables, createReservation,
  listReservations, reservationMenuNames, updateReservationStatus
} from "./src/booking.js";
import { menu } from "./src/menu.js";
import { clearStaffCookie, credentialsMatch, hasStaffSession, setStaffCookie } from "./src/auth.js";

const root = path.dirname(fileURLToPath(import.meta.url));
const production = process.env.NODE_ENV === "production";
const username = process.env.ADMIN_USERNAME;
const password = process.env.ADMIN_PASSWORD;
const secret = process.env.SESSION_SECRET;
if (!username || !password || !secret || secret.length < 32) {
  throw new Error("Set ADMIN_USERNAME, ADMIN_PASSWORD and a SESSION_SECRET of at least 32 characters before starting the server.");
}

const dbPath = path.resolve(root, process.env.DATABASE_PATH || "./data/plataran.sqlite");
const db = openDatabase(dbPath);
const app = express();
app.disable("x-powered-by");
app.use(helmet({
  contentSecurityPolicy: {
    directives: {
      defaultSrc: ["'self'"],
      imgSrc: ["'self'", "data:", "https://images.unsplash.com"],
      styleSrc: ["'self'", "'unsafe-inline'", "https://fonts.googleapis.com"],
      fontSrc: ["'self'", "https://fonts.gstatic.com"],
      scriptSrc: ["'self'"],
      connectSrc: ["'self'"],
      frameAncestors: ["'none'"]
    }
  }
}));
app.use(express.json({ limit: "16kb", strict: true }));
app.use(express.static(path.join(root, "public"), { extensions: ["html"], maxAge: production ? "1h" : 0 }));

const reservationEmail = process.env.RESERVATION_EMAIL || "platarandc2022@gmail.com";
const smtpReady = Boolean(process.env.SMTP_HOST && process.env.SMTP_USER && process.env.SMTP_PASSWORD);
const mailer = smtpReady ? nodemailer.createTransport({
  host: process.env.SMTP_HOST,
  port: Number(process.env.SMTP_PORT || 465),
  secure: process.env.SMTP_SECURE !== "false",
  auth: { user: process.env.SMTP_USER, pass: process.env.SMTP_PASSWORD }
}) : null;
if (!mailer) console.warn("Email notifications are disabled. Configure SMTP_HOST, SMTP_USER and SMTP_PASSWORD.");

const attempts = new Map();
function rateLimit({ limit, windowMs, keyPrefix }) {
  return (req, res, next) => {
    const key = `${keyPrefix}:${req.ip}`;
    const now = Date.now();
    const recent = (attempts.get(key) ?? []).filter(timestamp => timestamp > now - windowMs);
    if (recent.length >= limit) return res.status(429).json({ error: "Too many attempts. Please wait a moment and try again." });
    recent.push(now);
    attempts.set(key, recent);
    next();
  };
}

function sameOrigin(req, res, next) {
  const origin = req.get("origin");
  if (!origin) return res.status(403).json({ error: "This request could not be verified. Reload the page and try again." });
  try {
    if (new URL(origin).host !== req.get("host")) return res.status(403).json({ error: "This request could not be verified." });
  } catch {
    return res.status(403).json({ error: "This request could not be verified." });
  }
  next();
}

function requireStaff(req, res, next) {
  if (!hasStaffSession(req, secret)) return res.status(401).json({ error: "Please sign in to the staff dashboard." });
  next();
}

function secureRoute(handler) {
  return async (req, res, next) => {
    try { await handler(req, res, next); }
    catch (error) {
      if (error instanceof BookingError) return res.status(error.status).json({ error: error.message });
      next(error);
    }
  };
}

function escapeHtml(value) {
  return String(value).replace(/[&<>"']/g, char => ({
    "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;"
  })[char]);
}

function formatBooking(booking) {
  const items = reservationMenuNames(booking.menuItems);
  return `<h2>New reservation request</h2>
    <p><strong>${escapeHtml(booking.name)}</strong> · ${booking.guests} guest${booking.guests === 1 ? "" : "s"}</p>
    <p>${escapeHtml(booking.date)} · ${escapeHtml(booking.startTime)}–${escapeHtml(booking.endTime)} · Table ${booking.tableId}</p>
    <p>Email: ${escapeHtml(booking.email)}<br>Phone: ${escapeHtml(booking.phone)}</p>
    ${items.length ? `<p>Menu preferences: ${items.map(escapeHtml).join(", ")}</p>` : ""}
    ${booking.notes ? `<p>Note: ${escapeHtml(booking.notes)}</p>` : ""}
    <p>Review this request in the staff dashboard.</p>`;
}

async function notifyRestaurant(booking) {
  if (!mailer) return false;
  await mailer.sendMail({
    from: process.env.SMTP_FROM || process.env.SMTP_USER,
    to: reservationEmail,
    replyTo: booking.email,
    subject: `Reservation request · ${booking.date} at ${booking.startTime} · ${booking.name}`,
    text: [
      `New reservation request from ${booking.name}`,
      `${booking.guests} guest(s) · ${booking.date} · ${booking.startTime}–${booking.endTime}`,
      `Phone: ${booking.phone}`,
      `Email: ${booking.email}`,
      booking.menuItems.length ? `Menu preferences: ${reservationMenuNames(booking.menuItems).join(", ")}` : "",
      booking.notes ? `Note: ${booking.notes}` : "",
      `Assigned table: ${booking.tableId}`
    ].filter(Boolean).join("\n"),
    html: formatBooking(booking)
  });
  return true;
}

app.get("/api/menu", (req, res) => res.json(menu));

app.get("/api/availability", secureRoute((req, res) => {
  const guests = Number(req.query.guests);
  const result = checkAvailability(db, {
    date: req.query.date, startTime: req.query.startTime, endTime: req.query.endTime, guests
  });
  const configured = activeTables(db).length > 0;
  res.json({ available: configured && result.available, configured, message: !configured
    ? "Online booking is being set up. Please call the restaurant."
    : result.available ? "A table is available for that time." : "No suitable table is available for that time." });
}));

app.post("/api/reservations", sameOrigin, rateLimit({ limit: 6, windowMs: 60_000, keyPrefix: "booking" }), secureRoute(async (req, res) => {
  const booking = createReservation(db, req.body);
  let emailSent = false;
  let emailError = "";
  try {
    emailSent = await notifyRestaurant(booking);
    if (!emailSent) emailError = "Email alerts are not set up yet.";
  } catch (error) {
    console.error("Could not email reservation request:", error);
    emailError = "The restaurant email alert could not be sent.";
  }
  res.status(201).json({
    id: booking.id, emailSent, emailError,
    message: emailSent ? "Your request is with the restaurant. We’ll confirm it by email or phone."
      : "Your request is saved, but the restaurant was not notified by email. Please call to make sure they see it."
  });
}));

app.post("/api/admin/login", sameOrigin, rateLimit({ limit: 8, windowMs: 15 * 60_000, keyPrefix: "login" }), (req, res) => {
  if (!credentialsMatch(req.body?.username, req.body?.password, username, password)) {
    return res.status(401).json({ error: "The username or password is incorrect." });
  }
  setStaffCookie(res, secret, production);
  res.json({ authenticated: true });
});

app.get("/api/admin/session", (req, res) => res.json({ authenticated: hasStaffSession(req, secret) }));
app.post("/api/admin/logout", sameOrigin, requireStaff, (req, res) => {
  clearStaffCookie(res, production);
  res.json({ authenticated: false });
});

app.get("/api/admin/reservations", requireStaff, secureRoute((req, res) => {
  res.json(listReservations(db, req.query.status || "all"));
}));
app.patch("/api/admin/reservations/:id", sameOrigin, requireStaff, secureRoute((req, res) => {
  updateReservationStatus(db, req.params.id, req.body?.status);
  res.json({ updated: true });
}));
app.get("/api/admin/tables", requireStaff, (req, res) => res.json(activeTables(db)));
app.put("/api/admin/tables", sameOrigin, requireStaff, secureRoute((req, res) => {
  configureTables(db, req.body?.tables);
  res.json(activeTables(db));
}));
app.get("/admin", (req, res) => res.sendFile(path.join(root, "public", "admin.html")));
app.use("/api", (req, res) => res.status(404).json({ error: "Not found." }));
app.use((error, req, res, next) => {
  if (res.headersSent) return next(error);
  console.error("Request failed:", error);
  res.status(500).json({ error: "Something went wrong. Please try again or call the restaurant." });
});

const port = Number(process.env.PORT || 3000);
const server = app.listen(port, () => console.log(`Plataran site running at http://localhost:${port}`));

function shutdown() {
  server.close(() => {
    db.close();
    process.exit(0);
  });
}
process.on("SIGINT", shutdown);
process.on("SIGTERM", shutdown);
