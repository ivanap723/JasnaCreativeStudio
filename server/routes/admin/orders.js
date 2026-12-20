// Admin routes of the Shop module: the order list and the order status changes.
const express = require("express");
const db = require("../../lib/db");
const { sendOrderStatusEmail } = require("../../lib/email");
const { ActionError, changeOrderStatus, removeWorkshopPlace } = require("../../lib/order-actions");
const { roundMoney } = require("../../lib/money");

const router = express.Router();

// GET /api/admin/orders -> all orders, newest first, each with its items (the cart) and total.
router.get("/api/admin/orders", (req, res) => {
  const itemsOf = db.prepare("SELECT name, price, quantity, workshop_id, cancelled FROM order_items WHERE order_id = ? ORDER BY id");
  // The people holding a workshop place in the order (each can be removed on its own).
  const peopleOf = db.prepare("SELECT id, workshop_id, name, email FROM workshop_signups WHERE order_id = ? AND status IN ('accepted', 'reserved') ORDER BY id");
  res.json(db.prepare("SELECT * FROM orders ORDER BY id DESC").all().map((order) => {
    const items = itemsOf.all(order.id);
    return { ...order, items, people: peopleOf.all(order.id), total: roundMoney(items.reduce((sum, item) => sum + item.price * item.quantity, 0)) };
  }));
});

// PUT /api/admin/orders/12/status  { "status": "ready" }
router.put("/api/admin/orders/:id/status", async (req, res) => {
  const id = Number(req.params.id);
  const newStatus = req.body?.status;

  let change;
  try {
    change = changeOrderStatus(id, newStatus);
  } catch (err) {
    if (err instanceof ActionError) return res.status(err.status).json({ error: err.message });
    throw err;
  }
  const { movedBack, alreadyTold, refundNow, refundedBefore } = change;

  // Tell the buyer about the new status (not for a correction, and not when everything was already refunded and e-mailed place by place). The status is already saved; if the email fails we say so,
  // but the status stays changed. email is "sent", "mock" (pretend mode), "failed" or "none" (moved back, no email).
  let email;
  try {
    email = movedBack || alreadyTold ? "none" : await sendOrderStatusEmail({ ...db.prepare("SELECT * FROM orders WHERE id = ?").get(id), refund_now: refundNow, refunded_before: refundedBefore }, newStatus);
  } catch (err) {
    console.error(`Order #${id}: ${newStatus}-email not sent. ${err.message}`);
    email = "failed";
  }
  res.json({ id, status: newStatus, email });
});

// DELETE /api/admin/orders/<order id>/workshops/<workshop id> -> from the order card: removes the workshop place held by that order.
router.delete("/api/admin/orders/:id/workshops/:workshopId", (req, res) => {
  const signup = db.prepare("SELECT id FROM workshop_signups WHERE order_id = ? AND workshop_id = ? AND status IN ('accepted', 'reserved')")
    .get(Number(req.params.id), req.params.workshopId);
  if (!signup) return res.status(404).json({ error: "Prijava ne postoji ili je već otkazana." });
  try {
    res.json(removeWorkshopPlace(signup.id));
  } catch (err) {
    if (err instanceof ActionError) return res.status(err.status).json({ error: err.message });
    throw err;
  }
});

module.exports = router;
