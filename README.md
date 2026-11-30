# Plataran Indonesia — restaurant website

A standalone, responsive restaurant site with date/time availability checks, optional menu preferences, persistent reservation requests, a staff dashboard, and email alerts.

## Run locally

1. Install Node.js 22.13 or newer.
2. Copy `.env.example` to `.env`.
3. Set a strong `ADMIN_PASSWORD` and a random `SESSION_SECRET` of at least 32 characters.
4. Install dependencies with `npm install`.
5. Start with `npm start` and open `http://localhost:3000`.
6. Open `/admin`, sign in, and add each table and its seat count. Online bookings remain unavailable until tables are configured.

Reservations are stored in `data/plataran.sqlite`. Pending requests hold their assigned table until staff confirm or decline. The availability check and reservation insert are serialized in a SQLite transaction, so simultaneous requests cannot claim the same table/time.

## Email notifications

Email alerts go to `RESERVATION_EMAIL` (defaults to `platarandc2022@gmail.com`). Configure `SMTP_HOST`, `SMTP_PORT`, `SMTP_USER`, `SMTP_PASSWORD`, and optionally `SMTP_FROM`. For Gmail, create an App Password and use that instead of the account password. Do not commit `.env` or share email credentials. If SMTP isn't configured or delivery fails, the request remains visible in the dashboard and the guest is prompted to call the restaurant.

## Before launch

- Confirm the current menu, prices, address, phone, and opening hours with the restaurant; the featured dishes and prices are based on publicly listed details and may change.
- Configure real table sizes and SMTP credentials in the production environment.
- Deploy behind HTTPS and use persistent storage for `DATABASE_PATH`; set a strong, unique admin password and session secret.
- Reservation requests are pending until staff confirm them. Menu selections are preferences, not prepaid orders.

## Tests

Run `npm test` to verify availability, table-capacity, status, and opening-day behavior.
