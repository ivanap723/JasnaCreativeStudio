// Small middleware shared by the admin routes.
const db = require("./db");

// Answers 404 when the row `:id` of `table` does not exist. `table` is always written in the code (never from a request).
function requireRow(table, notFoundText) {
  const find = db.prepare(`SELECT 1 FROM ${table} WHERE id = ?`);
  return (req, res, next) => {
    if (!find.get(Number(req.params.id))) return res.status(404).json({ error: notFoundText });
    next();
  };
}

module.exports = { requireRow };
