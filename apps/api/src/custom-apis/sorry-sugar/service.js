const TenantStore = require("../../models/TenantStore");
const { findCustomers, pickContactPhoneCustomer } = require("../../services/shopifyService");
const { lookupFlitsCredits } = require("../../services/flitsLookupService");

const SORRY_SUGAR_SLUG = "sorrysugar";

async function loadSorrySugarStore() {
  const store = await TenantStore.findOne({ slug: SORRY_SUGAR_SLUG, enabled: true, deletedAt: null });
  if (!store) {
    const error = new Error("Sorry Sugar store is not configured");
    error.status = 500;
    throw error;
  }
  return store;
}

function normalizeFlitsNumber(value) {
  const parsed = Number(value);
  return Number.isFinite(parsed) ? parsed : 0;
}

async function resolveSorrySugarCustomerId(requestBody, store, { findCustomersFn = findCustomers } = {}) {
  const phone = String(requestBody?.phone || "").trim();
  if (!phone) {
    const error = new Error("phone is required");
    error.status = 400;
    throw error;
  }

  let candidates;
  try {
    candidates = await findCustomersFn(store, { phone, limit: 20 });
  } catch (err) {
    const error = new Error(err?.message || "Shopify customer lookup failed");
    error.status = 502;
    throw error;
  }

  if (!candidates?.length) {
    const error = new Error("No customer found");
    error.status = 404;
    throw error;
  }
  if (candidates.length === 1) {
    return candidates[0].numericId;
  }

  const contactMatch = pickContactPhoneCustomer(candidates, phone);
  if (contactMatch) {
    return contactMatch.numericId;
  }

  const error = new Error("Multiple customers found for this phone");
  error.status = 409;
  throw error;
}

async function getSorrySugarCashback(requestBody, {
  loadStoreFn = loadSorrySugarStore,
  findCustomersFn = findCustomers,
  lookupFlitsCreditsFn = lookupFlitsCredits
} = {}) {
  const store = await loadStoreFn();
  const customerId = await resolveSorrySugarCustomerId(requestBody, store, { findCustomersFn });

  let customer;
  try {
    ({ customer } = await lookupFlitsCreditsFn(store, { shopifyCustomerId: customerId }));
  } catch (err) {
    const error = new Error(err?.response?.data?.message || err.message || "Flits lookup failed");
    error.status = 502;
    throw error;
  }

  if (!customer || typeof customer !== "object") {
    const error = new Error("Invalid Flits response");
    error.status = 502;
    throw error;
  }

  return {
    customerId: String(customerId),
    flits_points: normalizeFlitsNumber(customer.points),
    flits_credits: normalizeFlitsNumber(customer.credits)
  };
}

module.exports = {
  SORRY_SUGAR_SLUG,
  loadSorrySugarStore,
  resolveSorrySugarCustomerId,
  getSorrySugarCashback
};
