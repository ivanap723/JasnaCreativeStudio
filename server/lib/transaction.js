// Runs `work` as ONE unit of work in the database: either everything it does is saved, or (when it throws) nothing is.
// BEGIN IMMEDIATE takes the write lock right away, so nobody else changes stock or places in between.
const db = require("./db");

function inTransaction(work) {
  db.exec("BEGIN IMMEDIATE");
  try {
    const result = work();
    db.exec("COMMIT");
    return result;
  } catch (err) {
    db.exec("ROLLBACK");
    throw err;
  }
}

module.exports = { inTransaction };
