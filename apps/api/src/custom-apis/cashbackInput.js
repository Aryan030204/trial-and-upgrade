// Shared request parsing for the brand get-cashback APIs: the body carries either
// a Shopify customer_id (used directly) or a phone (resolved through Shopify).
// customer_id wins when both are sent.
function parseCashbackLookup(requestBody) {
  const customerId = String(requestBody?.customer_id ?? "").trim();
  if (customerId) {
    if (!/^\d+$/.test(customerId)) {
      const error = new Error("customer_id must be a numeric Shopify customer ID");
      error.status = 400;
      throw error;
    }
    return { customerId, phone: "" };
  }

  const phone = String(requestBody?.phone ?? "").trim();
  if (!phone) {
    const error = new Error("phone or customer_id is required");
    error.status = 400;
    throw error;
  }
  return { customerId: "", phone };
}

module.exports = { parseCashbackLookup };
