// Admin page "Analiza podataka": read-only numbers worked out from the orders, order lines and workshop signups.
// Nothing is stored here; every request counts again. Mounted inside the admin router (server/routes/admin/index.js), so the login is required.
//
// What counts as what:
//   sale       = an order that is not cancelled and was paid by card, is paid on the spot ("cod"), or is an old order without online payment.
//   cancelled  = an order you cancelled (or one that lost its last workshop place); orders never paid in time ("expired") are NOT cancelled
//                orders, they are counted apart as "unpaid".
//   Workshop places are order lines too ("workshop_id" set); a place removed from an order counts as cancelled.
//   Orders still waiting for the card (unpaid, failed) are not counted yet.
const express = require("express");
const db = require("../lib/db");
const { WORKSHOPS, currentRound, roundDate, workshopStatus } = require("./workshops");
const { TIME_ZONE } = require("../lib/config");
const { roundMoney } = require("../lib/money");

const router = express.Router();

const isSale = (order) => order.status !== "cancelled" && ["paid", "cod", "none"].includes(order.payment_status);
const isCancelled = (order) => order.status === "cancelled" && order.payment_status !== "expired";
const isUnpaid = (order) => order.status === "cancelled" && order.payment_status === "expired";

// The day an order was placed, "2026-12-13", in Serbian time (the database keeps UTC): sales belong to the day the owner sees.
function localDay(utcText) {
  return new Date(utcText.replace(" ", "T") + "Z").toLocaleDateString("sv-SE", { timeZone: TIME_ZONE });
}

// GET /api/admin/analytics/workshops -> every workshop with all its rounds (newest first) and every person who applied in each.
// Not included: people who never paid (the order expired or was cancelled unpaid).
router.get("/api/admin/analytics/workshops", (req, res) => {
  const signups = db.prepare(`
    SELECT s.id, s.workshop_id, s.round, s.name, s.email, s.phone, s.status, s.order_id, s.created_at, o.payment_status
    FROM workshop_signups s LEFT JOIN orders o ON o.id = s.order_id
    WHERE s.status IN ('accepted', 'reserved', 'cancelled') ORDER BY s.id
  `).all().filter((s) => !(s.status === "cancelled" && ["expired", "unpaid", "failed"].includes(s.payment_status)));

  res.json(Object.entries(WORKSHOPS).map(([id, workshop]) => {
    const rounds = [];
    for (let round = currentRound(id); round >= 1; round--) {
      rounds.push({
        round,
        date: roundDate(id, round),
        current: round === currentRound(id),
        people: signups.filter((s) => s.workshop_id === id && s.round === round)
          .map(({ id: signupId, name, email, phone, status, order_id, created_at }) => ({ id: signupId, name, email, phone, status, order_id, created_at })),
      });
    }
    return { id, title: workshop.title, status: workshopStatus(id), rounds };
  }));
});

// GET /api/admin/analytics/sales?year=2026&month=12&day=13 -> sales of products and of workshop places: per item and totals of the chosen
// period (a year, or one month of it; without year: everything), the places per workshop round, the money per month of ALL time
// (the page draws the chosen year) and, when a month is chosen, the money per day of that month.
router.get("/api/admin/analytics/sales", (req, res) => {
  const { year = "", month = "", day: dayParam = "" } = req.query;
  if ((year && !/^\d{4}$/.test(year)) || (month && (!year || !/^(0?[1-9]|1[0-2])$/.test(month))) || (dayParam && (!month || !/^(0?[1-9]|[12]\d|3[01])$/.test(dayParam)))) return res.status(400).json({ error: "Period nije ispravan." });
  const monthPeriod = month ? `${year}-${month.padStart(2, "0")}` : year;   // "", "2026" or "2026-12": the start of the day text "2026-12-13"
  const period = dayParam ? `${monthPeriod}-${dayParam.padStart(2, "0")}` : monthPeriod;   // a chosen day narrows the items and totals only

  const orders = new Map(db.prepare("SELECT id, status, payment_status, created_at FROM orders").all().map((o) => [o.id, o]));
  const stock = new Map(db.prepare("SELECT id, quantity FROM products").all().map((p) => [p.id, p]));
  const lines = db.prepare("SELECT order_id, product_id, workshop_id, name, price, quantity, cancelled FROM order_items ORDER BY id").all();

  const products = new Map();
  const workshops = new Map();
  const months = new Map();   // "2026-12" -> { products: euros, workshops: euros }, all time
  const days = new Map();     // "2026-12-13" -> the same, only when a month is chosen
  for (const line of lines) {
    const order = orders.get(line.order_id);
    if (!order) continue;
    const day = localDay(order.created_at);
    const monthKey = day.slice(0, 7);
    if (isSale(order) && !line.cancelled) {
      if (!months.has(monthKey)) months.set(monthKey, { products: 0, workshops: 0 });
      months.get(monthKey)[line.workshop_id ? "workshops" : "products"] += line.price * line.quantity;
      if (month && day.startsWith(monthPeriod)) {
        if (!days.has(day)) days.set(day, { products: 0, workshops: 0 });
        days.get(day)[line.workshop_id ? "workshops" : "products"] += line.price * line.quantity;
      }
    }
    if (!day.startsWith(period)) continue;   // the items and totals are only for the chosen period
    const isWorkshop = !!line.workshop_id;
    const group = isWorkshop ? workshops : products;
    const key = isWorkshop ? line.workshop_id : line.product_id ? `p${line.product_id}` : `n${line.name}`;
    if (!group.has(key)) group.set(key, { id: line.workshop_id, product_id: line.product_id, name: line.name, sold: 0, revenue: 0, orders: 0, cancelled: 0 });
    const entry = group.get(key);
    entry.name = line.name;   // the newest name
    if (isSale(order) && !line.cancelled) {
      entry.sold += line.quantity;
      entry.revenue += line.price * line.quantity;
      entry.orders += 1;
    } else if (isCancelled(order) || (isSale(order) && line.cancelled)) {
      entry.cancelled += line.quantity;   // a cancelled order, or a workshop place removed from an order that stays
    }
  }

  // "Most asked for": how many people asked to be told when a sold-out product is back, per product (all time).
  const asked = db.prepare(`
    SELECT i.product_id, p.name, p.quantity, COUNT(*) AS asked, SUM(i.notified_at IS NULL) AS waiting
    FROM product_interest i JOIN products p ON p.id = i.product_id GROUP BY i.product_id ORDER BY asked DESC, p.name
  `).all().map((row) => ({ product_id: row.product_id, name: row.name, in_stock: row.quantity, asked: row.asked, waiting: row.waiting }));

  // The same for workshops: requests per workshop (all time), with where the workshop is now (active, full or finished).
  const askedWorkshops = db.prepare(`
    SELECT workshop_id, COUNT(*) AS asked, SUM(notified_at IS NULL) AS waiting FROM workshop_interest GROUP BY workshop_id ORDER BY asked DESC
  `).all().filter((row) => WORKSHOPS[row.workshop_id])
    .map((row) => ({ workshop_id: row.workshop_id, name: WORKSHOPS[row.workshop_id].title, asked: row.asked, waiting: row.waiting, status: workshopStatus(row.workshop_id) }))
    .sort((a, b) => b.asked - a.asked || a.name.localeCompare(b.name, "sr"));

  const sorted = (group) => [...group.values()].map((e) => ({ ...e, revenue: roundMoney(e.revenue) }))
    .sort((a, b) => b.sold - a.sold || a.name.localeCompare(b.name, "sr"));
  const productList = sorted(products).map((p) => {
    const now = p.product_id ? stock.get(p.product_id) : null;
    return { ...p, in_stock: now ? now.quantity : null, deleted: !now };
  });
  const workshopList = sorted(workshops).map((w) => ({ ...w, name: WORKSHOPS[w.id] ? WORKSHOPS[w.id].title : w.name }));
  const totals = (list) => ({ pieces: list.reduce((n, e) => n + e.sold, 0), revenue: roundMoney(list.reduce((n, e) => n + e.revenue, 0)) });

  // Paid places per round of every workshop (newest round first).
  const paidIn = db.prepare("SELECT COUNT(*) AS n FROM workshop_signups WHERE workshop_id = ? AND round = ? AND status = 'accepted'");
  const rounds = [];
  for (const [id, workshop] of Object.entries(WORKSHOPS)) {
    for (let round = currentRound(id); round >= 1; round--) {
      rounds.push({ id, title: workshop.title, round, date: roundDate(id, round), paid: paidIn.get(id, round).n, places: workshop.places, current: round === currentRound(id) });
    }
  }

  res.json({
    products: { totals: totals(productList), list: productList, asked },
    workshops: { totals: totals(workshopList), list: workshopList, rounds, asked: askedWorkshops },
    per_day: month ? daysOfMonth(year, Number(month), days) : [],
    per_month: [...months.entries()].sort(([a], [b]) => a.localeCompare(b))
      .map(([month, m]) => ({ month, products: roundMoney(m.products), workshops: roundMoney(m.workshops) })),
  });
});

// Every day of a month with its money (days without sales are 0): [{ day: 1, products, workshops }].
function daysOfMonth(year, month, days) {
  const count = new Date(Number(year), month, 0).getDate();
  return Array.from({ length: count }, (_, i) => {
    const row = days.get(`${year}-${String(month).padStart(2, "0")}-${String(i + 1).padStart(2, "0")}`);
    return { day: i + 1, products: roundMoney(row ? row.products : 0), workshops: roundMoney(row ? row.workshops : 0) };
  });
}

// GET /api/admin/analytics/buyers -> one row per e-mail address with what the buyer bought and cancelled (the page sorts them).
router.get("/api/admin/analytics/buyers", (req, res) => {
  const orders = db.prepare("SELECT id, buyer_name, buyer_email, buyer_phone, status, payment_status, refunded_amount, created_at FROM orders ORDER BY id").all();
  const lines = db.prepare("SELECT order_id, price, quantity, cancelled FROM order_items").all();
  const linesOf = new Map();
  for (const line of lines) {
    if (!linesOf.has(line.order_id)) linesOf.set(line.order_id, []);
    linesOf.get(line.order_id).push(line);
  }
  const sum = (list, onlyOpen) => (list || []).filter((l) => !onlyOpen || !l.cancelled).reduce((n, l) => n + l.price * l.quantity, 0);

  const buyers = new Map();
  for (const order of orders) {
    const key = order.buyer_email.trim().toLowerCase();
    if (!buyers.has(key)) buyers.set(key, { email: order.buyer_email, name: "", phone: "", orders: 0, spent: 0, cancelled: 0, cancelled_value: 0, unpaid: 0, refunded: 0, last_order: "", order_list: [] });
    const buyer = buyers.get(key);
    buyer.name = order.buyer_name;   // the newest order wins
    buyer.phone = order.buyer_phone;
    if (order.created_at > buyer.last_order) buyer.last_order = order.created_at;
    buyer.refunded += order.refunded_amount || 0;
    buyer.order_list.push({ id: order.id, created_at: order.created_at, status: order.status });
    if (isSale(order)) {
      buyer.orders += 1;
      buyer.spent += sum(linesOf.get(order.id), true);
    } else if (isCancelled(order)) {
      buyer.cancelled += 1;
      buyer.cancelled_value += sum(linesOf.get(order.id), false);
    } else if (isUnpaid(order)) {
      buyer.unpaid += 1;
    }
  }
  res.json([...buyers.values()].map((b) => ({
    ...b, spent: roundMoney(b.spent), cancelled_value: roundMoney(b.cancelled_value), refunded: roundMoney(b.refunded),
  })));
});

// The city of a delivery address typed as "Street 5, 21000 Novi Sad" (what "Pronađi adresu" writes; buyers may type anything):
// the last part after a comma, without the postal code and the country. No comma, or a last part without letters = the city is not known.
function cityOf(address) {
  const parts = String(address || "").split(",").map((part) => part.trim()).filter(Boolean);
  if (parts.length < 2) return "";
  let city = parts[parts.length - 1];
  if (/^(srbija|serbia)$/i.test(city) && parts.length > 2) city = parts[parts.length - 2];
  city = city.replace(/^\d{4,6}\s*/, "").trim();
  return /\p{L}/u.test(city) ? city : "";   // only digits (e.g. "Resavska 2, 152") is not a city
}

// GET /api/admin/analytics/cities -> how many sold orders with delivery went to each city (the most first); "" = city not recognised.
router.get("/api/admin/analytics/cities", (req, res) => {
  const orders = db.prepare("SELECT id, status, payment_status, address FROM orders WHERE delivery = 'dostava'").all().filter(isSale);
  const cities = new Map();   // lower case without accents -> { city, orders }
  for (const order of orders) {
    const city = cityOf(order.address);
    const key = city.toLowerCase().replace(/đ/g, "d").normalize("NFD").replace(/[̀-ͯ]/g, "");
    if (!cities.has(key)) cities.set(key, { city, orders: 0 });
    cities.get(key).orders += 1;
  }
  res.json([...cities.values()].sort((a, b) => b.orders - a.orders || a.city.localeCompare(b.city, "sr")));
});

// GET /api/admin/analytics/payment-ways -> sold orders by how they are paid: online with a card, in person / on delivery ("cod"), or old orders without online payment.
router.get("/api/admin/analytics/payment-ways", (req, res) => {
  const orders = db.prepare("SELECT id, status, payment_status FROM orders").all().filter(isSale);
  const count = (status) => orders.filter((order) => order.payment_status === status).length;
  res.json({ online: count("paid"), in_person: count("cod"), old: count("none") });
});

module.exports = router;
