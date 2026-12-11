const axios = require("axios");
const TenantStore = require("../../models/TenantStore");
const { findCustomers, getCustomerByGid, pickContactPhoneCustomer } = require("../../services/shopifyService");
const { parseCashbackLookup } = require("../cashbackInput");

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

function customerWithEmail(customer) {
  const email = String(customer.email || "").trim().toLowerCase();
  if (!email) {
    const error = new Error("Customer has no email in Shopify");
    error.status = 404;
    throw error;
  }
  return { id: String(customer.numericId), email };
}

async function resolveSorrySugarCustomer(
  requestBody,
  store,
  { findCustomersFn = findCustomers, getCustomerByGidFn = getCustomerByGid } = {}
) {
  const { customerId, phone } = parseCashbackLookup(requestBody);

  if (customerId) {
    let customer;
    try {
      customer = await getCustomerByGidFn(store, `gid://shopify/Customer/${customerId}`);
    } catch (err) {
      const error = new Error(err?.message || "Shopify customer lookup failed");
      error.status = 502;
      throw error;
    }
    if (!customer) {
      const error = new Error("No customer found");
      error.status = 404;
      throw error;
    }
    return customerWithEmail(customer);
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

  const customer = candidates.length === 1 ? candidates[0] : pickContactPhoneCustomer(candidates, phone);
  if (!customer) {
    const error = new Error("Multiple customers found for this phone");
    error.status = 409;
    throw error;
  }

  return customerWithEmail(customer);
}

// Sorry Sugar's Flits balance API looks customers up by email and takes the key
// as an x-api-key header, unlike the token-in-URL lookup the other brands use.
async function lookupSorrySugarFlitsBalance(store, email, { axiosClient = axios, logger = console } = {}) {
  const flitsConfig = store?.flitsConfig || {};
  const url = String(flitsConfig.creditLookupUrl || "").trim();
  const apiKey = String(flitsConfig.creditLookupToken || "").trim();
  const appName = String(flitsConfig.integrationAppName || "").trim();
  if (!url || !apiKey) {
    const error = new Error("Flits credit lookup is not configured for Sorry Sugar");
    error.status = 500;
    throw error;
  }

  const headers = { Accept: "application/json", "Content-Type": "application/json", "x-api-key": apiKey };
  if (appName) headers["x-integration-app-name"] = appName;

  let response;
  try {
    response = await axiosClient.get(url, { params: { customer_email: email }, headers, timeout: 15000 });
  } catch (err) {
    logger.warn?.("[sorry-sugar] Flits balance lookup failed", {
      status: err?.response?.status || null,
      message: err?.response?.data?.message || err.message
    });
    if (err?.response?.status === 404) {
      const error = new Error("Customer not found in Flits");
      error.status = 404;
      throw error;
    }
    const error = new Error(err?.response?.data?.message || err.message || "Flits lookup failed");
    error.status = 502;
    throw error;
  }

  const data = response?.data?.data;
  if (response?.data?.status !== "success" || !data || typeof data !== "object") {
    logger.warn?.("[sorry-sugar] Flits balance lookup returned no customer", {
      status: response?.data?.status || null,
      message: response?.data?.message || null
    });
    const error = new Error("Invalid Flits response");
    error.status = 502;
    throw error;
  }
  return data;
}

async function getSorrySugarCashback(requestBody, {
  loadStoreFn = loadSorrySugarStore,
  findCustomersFn = findCustomers,
  getCustomerByGidFn = getCustomerByGid,
  lookupBalanceFn = lookupSorrySugarFlitsBalance
} = {}) {
  const store = await loadStoreFn();
  const customer = await resolveSorrySugarCustomer(requestBody, store, { findCustomersFn, getCustomerByGidFn });
  const data = await lookupBalanceFn(store, customer.email);

  return {
    customerId: customer.id,
    flits_points: normalizeFlitsNumber(data.loyalty_points_balance),
    flits_credits: normalizeFlitsNumber(data.refund_store_credit_balance)
  };
}

module.exports = {
  SORRY_SUGAR_SLUG,
  loadSorrySugarStore,
  resolveSorrySugarCustomer,
  lookupSorrySugarFlitsBalance,
  getSorrySugarCashback
};
