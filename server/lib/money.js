// Money is kept in euros with two decimals: this removes floating point dust (0.1 + 0.2).
function roundMoney(amount) {
  return Math.round(amount * 100) / 100;
}

module.exports = { roundMoney };
