// What the admin can do to an order, in one place: change its status (cancelling gives stock and money back) and remove ONE workshop place.
// The routes (server/routes/admin/orders.js, workshops.js) only read the request and answer; the rules and the money are here.
const db = require("./db");
const { inTransaction } = require("./transaction");
const { roundMoney } = require("./money");
const { notifyRestocked } = require("./restock");
const { sendCancellationEmail, sendBuyerPlaceRemovedEmail } = require("./workshop-email");
const { refundCard } = require("../routes/payment");
const { WORKSHOPS, releasePlaces, takenPlaces, workshopStatus } = require("../routes/workshops");

// An action that cannot be done. `status` is the HTTP status the route answers with.
class ActionError extends Error {
  constructor(message, status) {
    super(message);
    this.status = status;
  }
}

// Order status flow. Cancelled and completed are final.
//   pending (Poručeno) <-> ready (Spremno) -> completed (Dostavljeno)
//   pending or ready     -> cancelled (Otkazano), which gives the stock back
const ALLOWED_STATUS_CHANGES = {
  pending: ["ready", "cancelled"],
  ready: ["pending", "completed", "cancelled"],
  completed: [],
  cancelled: [],
};

// The card was not charged (yet): the buyer has not paid.
const isAwaitingPayment = (order) => ["unpaid", "failed"].includes(order.payment_status);

// What the order is worth: its lines (cancelled lines keep the price, their refund is in orders.refunded_amount).
function orderTotal(orderId) {
  return db.prepare("SELECT COALESCE(SUM(price * quantity), 0) AS total FROM order_items WHERE order_id = ?").get(orderId).total;
}

// The payment status of an order that is cancelled now: paid -> refunded, not paid yet -> expired, the rest stays.
function paymentStatusAfterCancel(order) {
  if (order.payment_status === "paid") return "refunded";
  return isAwaitingPayment(order) ? "expired" : order.payment_status;
}

// Everything a cancelled order gives back, inside the status change transaction. Returns what the buyer e-mail needs.
function cancelOrderEffects(order) {
  releasePlaces(order.id);   // workshop places held or taken by the order are free again
  // Give back what the order used up (nothing happens for products that were deleted since, for workshop places, or for old color/base orders).
  const giveBack = db.prepare("UPDATE products SET quantity = quantity + ? WHERE id = ?");
  for (const item of db.prepare("SELECT product_id, quantity FROM order_items WHERE order_id = ?").all(order.id)) {
    giveBack.run(item.quantity, item.product_id);
  }

  const payment = paymentStatusAfterCancel(order);
  if (payment === "refunded") {
    // Refund only what was not already given back: places removed one by one on the workshop board were refunded then.
    const total = orderTotal(order.id);
    const remaining = roundMoney(total - order.refunded_amount);
    try {
      if (remaining > 0) refundCard(order, remaining);   // with a real gateway, the refund request is sent here
    } catch (err) {
      throw new ActionError(`Povraćaj novca nije uspeo: ${err.message}. Porudžbina nije otkazana.`, 502);
    }
    db.prepare("UPDATE orders SET payment_status = 'refunded', refunded_amount = ? WHERE id = ?").run(Math.max(total, order.refunded_amount), order.id);
    return {
      refundNow: Math.max(remaining, 0),
      refundedBefore: order.refunded_amount,
      alreadyTold: remaining <= 0 && order.refunded_amount > 0,   // every place was refunded and e-mailed before: nothing new to tell
    };
  }
  if (payment !== order.payment_status) db.prepare("UPDATE orders SET payment_status = ? WHERE id = ?").run(payment, order.id);
  return {};
}

// Moves an order to `newStatus`. Returns { movedBack, alreadyTold, refundNow, refundedBefore } (the buyer e-mail is the caller's job),
// or throws ActionError. Nothing is changed when it throws.
function changeOrderStatus(id, newStatus) {
  const result = inTransaction(() => {
    const order = db.prepare("SELECT * FROM orders WHERE id = ?").get(id);
    if (!order) throw new ActionError("Porudžbina ne postoji.", 404);
    // A finished order with only workshop places can still be cancelled (to refund it and free the place).
    const allowed = order.delivery === "radionica" && order.status === "completed" ? ["cancelled"] : ALLOWED_STATUS_CHANGES[order.status] || [];
    if (!allowed.includes(newStatus)) throw new ActionError("Ova promena statusa nije dozvoljena.", 400);
    // An order that is not paid yet cannot be prepared (it is cancelled by itself if the buyer does not pay in time).
    if (newStatus === "ready" && isAwaitingPayment(order)) throw new ActionError("Porudžbina još nije plaćena.", 400);

    db.prepare("UPDATE orders SET status = ? WHERE id = ?").run(newStatus, id);
    return {
      movedBack: order.status === "ready" && newStatus === "pending",   // a correction: the buyer is not told
      alreadyTold: false, refundNow: 0, refundedBefore: 0,
      ...(newStatus === "cancelled" ? cancelOrderEffects(order) : {}),
    };
  });
  if (newStatus === "cancelled") notifyRestocked();   // the pieces are back: tell the people waiting for them
  return result;
}

// The database part of removing ONE workshop place (see removeWorkshopPlace). Returns { signup, refund, orderCancelled, order } or throws ActionError.
function cancelPlaceInDatabase(signupId) {
  return inTransaction(() => {
    const signup = db.prepare("SELECT * FROM workshop_signups WHERE id = ? AND status IN ('accepted', 'reserved')").get(signupId);
    if (!signup || !Object.hasOwn(WORKSHOPS, signup.workshop_id)) throw new ActionError("Prijava ne postoji ili je već otkazana.", 404);

    const order = signup.order_id ? db.prepare("SELECT * FROM orders WHERE id = ?").get(signup.order_id) : null;
    const item = order
      ? db.prepare("SELECT id, name, price, quantity FROM order_items WHERE order_id = ? AND workshop_id = ? AND cancelled = 0").get(order.id, signup.workshop_id)
      : null;

    // Paid by card: the price of this one place goes back to the card (nothing for pay-in-person orders).
    let refund = 0;
    if (order && item && order.payment_status === "paid") {
      refund = item.price;
      if (Math.round((order.refunded_amount + refund) * 100) > Math.round(orderTotal(order.id) * 100)) {
        throw new ActionError("Iznos za ovo mesto je već vraćen.", 409);
      }
      try {
        refundCard(order, refund);
      } catch (err) {
        throw new ActionError(`Povraćaj novca nije uspeo: ${err.message}. Osoba nije uklonjena.`, 502);
      }
    }

    db.prepare("UPDATE workshop_signups SET status = 'cancelled' WHERE id = ?").run(signup.id);
    let orderCancelled = false;
    if (order && item) {
      if (item.quantity > 1) {
        // The line holds several people: one place leaves it and becomes its own crossed-out line (the order total stays the same).
        db.prepare("UPDATE order_items SET quantity = quantity - 1 WHERE id = ?").run(item.id);
        db.prepare("INSERT INTO order_items (order_id, product_id, workshop_id, name, price, quantity, cancelled) VALUES (?, NULL, ?, ?, ?, 1, 1)")
          .run(order.id, signup.workshop_id, item.name, item.price);
      } else {
        db.prepare("UPDATE order_items SET cancelled = 1 WHERE id = ?").run(item.id);
      }
      if (refund > 0) db.prepare("UPDATE orders SET refunded_amount = refunded_amount + ? WHERE id = ?").run(refund, order.id);
      // No line left (a workshop-only order): there is nothing more to deliver, so the order is cancelled.
      const left = db.prepare("SELECT COUNT(*) AS n FROM order_items WHERE order_id = ? AND cancelled = 0").get(order.id).n;
      if (left === 0 && order.status !== "cancelled") {
        db.prepare("UPDATE orders SET status = 'cancelled', payment_status = ? WHERE id = ?").run(paymentStatusAfterCancel(order), order.id);
        orderCancelled = true;
      }
    }
    return { signup, refund, orderCancelled, order };
  });
}

// Removes ONE workshop place (she cancelled). Used by both admin pages (the workshop board and the order card), so they behave the same:
// the place is free again, the order line is marked cancelled, the price of that one place goes back to the card (only once: the total
// given back can never be more than what was paid) and she gets an e-mail. If it was the last line of the order, the order is cancelled too;
// if the order also holds products, it stays open. Returns what the page needs, or throws ActionError.
function removeWorkshopPlace(signupId) {
  const { signup, refund, orderCancelled, order } = cancelPlaceInDatabase(signupId);
  const workshop = WORKSHOPS[signup.workshop_id];
  sendCancellationEmail({ workshopId: signup.workshop_id, workshop, person: signup, refund })
    .catch((err) => console.error(`Signup #${signup.id}: e-mail not sent. ${err.message}`));
  // The card owner (the buyer) hears about the refund too, unless they are the removed person (that e-mail already says it).
  if (refund > 0 && order && order.buyer_email.toLowerCase() !== String(signup.email).toLowerCase()) {
    sendBuyerPlaceRemovedEmail({
      workshopId: signup.workshop_id, workshop, person: signup, refund,
      buyer: { name: order.buyer_name, email: order.buyer_email, orderId: order.id },
    }).catch((err) => console.error(`Signup #${signup.id}: buyer e-mail not sent. ${err.message}`));
  }
  notifyRestocked();   // a place is free again: tell the people waiting for this workshop
  return { id: signup.id, refund, order_cancelled: orderCancelled, taken: takenPlaces(signup.workshop_id), status: workshopStatus(signup.workshop_id) };
}

module.exports = { ActionError, changeOrderStatus, removeWorkshopPlace };
