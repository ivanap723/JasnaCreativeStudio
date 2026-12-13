// Shared by the order page: the order limit (minPreparationHours) comes from the server
// (server/lib/config.js), so it is written only there. Asked once per page.
let orderRulesRequest;
function loadOrderRules() {
  orderRulesRequest ??= fetch("/api/order-rules").then((response) => {
    if (!response.ok) throw new Error(`Order rules request failed: ${response.status}`);
    return response.json();
  });
  return orderRulesRequest;
}
