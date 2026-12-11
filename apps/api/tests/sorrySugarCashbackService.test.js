const test = require("node:test");
const assert = require("node:assert/strict");
const {
  resolveSorrySugarCustomer,
  lookupSorrySugarFlitsBalance,
  getSorrySugarCashback
} = require("../src/custom-apis/sorry-sugar/service");

const fakeStore = {
  slug: "sorrysugar",
  flitsConfig: {
    creditLookupUrl: "https://flits.example/customer",
    creditLookupToken: "flits_sk_test",
    integrationAppName: "sorry-sugar-app"
  }
};
const loadStoreFn = async () => fakeStore;
const quietLogger = { warn() {} };
const flitsData = {
  customer_email: "a@example.com",
  loyalty_points_balance: 10.0,
  refund_store_credit_balance: 25.5,
  shopify_customer_id: 24468285555053
};

test("resolveSorrySugarCustomer throws 400 when neither phone nor customer_id is sent", async () => {
  await assert.rejects(
    () => resolveSorrySugarCustomer({}, fakeStore, { findCustomersFn: async () => [] }),
    (err) => err.status === 400 && /phone or customer_id is required/.test(err.message)
  );
});

test("resolveSorrySugarCustomer fetches the customer by customer_id without a phone search", async () => {
  let requestedGid;
  const customer = await resolveSorrySugarCustomer({ customer_id: "582001", phone: "9289641150" }, fakeStore, {
    findCustomersFn: async () => {
      throw new Error("phone search should not run");
    },
    getCustomerByGidFn: async (_store, gid) => {
      requestedGid = gid;
      return { numericId: "582001", email: "B@Example.com" };
    }
  });

  assert.equal(requestedGid, "gid://shopify/Customer/582001");
  assert.deepEqual(customer, { id: "582001", email: "b@example.com" });
});

test("resolveSorrySugarCustomer maps a missing or failed customer_id lookup to 404 and 502", async () => {
  await assert.rejects(
    () => resolveSorrySugarCustomer({ customer_id: "582001" }, fakeStore, { getCustomerByGidFn: async () => null }),
    (err) => err.status === 404 && /No customer found/.test(err.message)
  );
  await assert.rejects(
    () => resolveSorrySugarCustomer({ customer_id: "582001" }, fakeStore, {
      getCustomerByGidFn: async () => {
        throw new Error("Shopify broke");
      }
    }),
    (err) => err.status === 502 && /Shopify broke/.test(err.message)
  );
});

test("resolveSorrySugarCustomer returns id and lowercased email for the single match", async () => {
  let args;
  const findCustomersFn = async (_store, input) => {
    args = input;
    return [{ numericId: "9391685271847", phone: "+919289641150", email: " A@Example.com " }];
  };

  const customer = await resolveSorrySugarCustomer({ phone: " 9289641150 " }, fakeStore, { findCustomersFn });
  assert.deepEqual(customer, { id: "9391685271847", email: "a@example.com" });
  assert.deepEqual(args, { phone: "9289641150", limit: 20 });
});

test("resolveSorrySugarCustomer throws 404 when no customer is found", async () => {
  await assert.rejects(
    () => resolveSorrySugarCustomer({ phone: "9289641150" }, fakeStore, { findCustomersFn: async () => [] }),
    (err) => err.status === 404 && /No customer found/.test(err.message)
  );
});

test("resolveSorrySugarCustomer picks the contact phone match among multiple customers", async () => {
  const findCustomersFn = async () => [
    { numericId: "9144937087271", phone: null, email: "x@example.com" },
    { numericId: "9033826271527", phone: "+917737128689", email: "y@example.com" }
  ];

  const customer = await resolveSorrySugarCustomer({ phone: "7737128689" }, fakeStore, { findCustomersFn });
  assert.deepEqual(customer, { id: "9033826271527", email: "y@example.com" });
});

test("resolveSorrySugarCustomer throws 409 when multiple customers match without a contact phone match", async () => {
  const findCustomersFn = async () => [
    { numericId: "1", phone: null, email: "x@example.com" },
    { numericId: "2", phone: "+910000000000", email: "y@example.com" }
  ];

  await assert.rejects(
    () => resolveSorrySugarCustomer({ phone: "7737128689" }, fakeStore, { findCustomersFn }),
    (err) => err.status === 409 && /Multiple customers found/.test(err.message)
  );
});

test("resolveSorrySugarCustomer throws 404 when the Shopify customer has no email", async () => {
  const findCustomersFn = async () => [{ numericId: "1", phone: "+919289641150", email: null }];

  await assert.rejects(
    () => resolveSorrySugarCustomer({ phone: "9289641150" }, fakeStore, { findCustomersFn }),
    (err) => err.status === 404 && /no email/.test(err.message)
  );
});

test("resolveSorrySugarCustomer maps Shopify errors to 502", async () => {
  const findCustomersFn = async () => {
    throw new Error("Shopify broke");
  };

  await assert.rejects(
    () => resolveSorrySugarCustomer({ phone: "9289641150" }, fakeStore, { findCustomersFn }),
    (err) => err.status === 502 && /Shopify broke/.test(err.message)
  );
});

test("lookupSorrySugarFlitsBalance sends email as a query param and the key as headers", async () => {
  let call;
  const axiosClient = {
    async get(url, options) {
      call = { url, options };
      return { data: { status: "success", message: "Customer found by email", data: flitsData } };
    }
  };

  const data = await lookupSorrySugarFlitsBalance(fakeStore, "a@example.com", { axiosClient, logger: quietLogger });
  assert.deepEqual(data, flitsData);
  assert.equal(call.url, "https://flits.example/customer");
  assert.deepEqual(call.options.params, { customer_email: "a@example.com" });
  assert.equal(call.options.headers["x-api-key"], "flits_sk_test");
  assert.equal(call.options.headers["x-integration-app-name"], "sorry-sugar-app");
});

test("lookupSorrySugarFlitsBalance throws 500 when the lookup URL or key is missing", async () => {
  for (const flitsConfig of [{ creditLookupToken: "k" }, { creditLookupUrl: "https://flits.example/customer" }]) {
    await assert.rejects(
      () => lookupSorrySugarFlitsBalance({ flitsConfig }, "a@example.com", { axiosClient: {}, logger: quietLogger }),
      (err) => err.status === 500 && /not configured/.test(err.message)
    );
  }
});

test("lookupSorrySugarFlitsBalance maps a Flits 404 to 404 and other failures to 502", async () => {
  const failWith = (status, message) => ({
    async get() {
      const error = new Error("request failed");
      error.response = { status, data: { message } };
      throw error;
    }
  });

  await assert.rejects(
    () => lookupSorrySugarFlitsBalance(fakeStore, "a@example.com", { axiosClient: failWith(404, "nope"), logger: quietLogger }),
    (err) => err.status === 404 && /not found in Flits/.test(err.message)
  );
  await assert.rejects(
    () => lookupSorrySugarFlitsBalance(fakeStore, "a@example.com", { axiosClient: failWith(401, "Bad key"), logger: quietLogger }),
    (err) => err.status === 502 && /Bad key/.test(err.message)
  );
});

test("lookupSorrySugarFlitsBalance throws 502 when the payload is not a success", async () => {
  const axiosClient = { async get() { return { data: { status: "error", message: "oops" } }; } };

  await assert.rejects(
    () => lookupSorrySugarFlitsBalance(fakeStore, "a@example.com", { axiosClient, logger: quietLogger }),
    (err) => err.status === 502 && /Invalid Flits response/.test(err.message)
  );
});

test("getSorrySugarCashback maps loyalty points and store credit balances", async () => {
  const result = await getSorrySugarCashback({ phone: "9289641150" }, {
    loadStoreFn,
    findCustomersFn: async () => [{ numericId: "9391685271847", phone: "+919289641150", email: "a@example.com" }],
    lookupBalanceFn: async (store, email) => {
      assert.equal(store, fakeStore);
      assert.equal(email, "a@example.com");
      return flitsData;
    }
  });

  assert.deepEqual(result, { customerId: "9391685271847", flits_points: 10, flits_credits: 25.5 });
});

test("getSorrySugarCashback passes through the store-not-configured error", async () => {
  await assert.rejects(
    () => getSorrySugarCashback({ phone: "9289641150" }, {
      loadStoreFn: async () => {
        const error = new Error("Sorry Sugar store is not configured");
        error.status = 500;
        throw error;
      }
    }),
    (err) => err.status === 500 && /not configured/.test(err.message)
  );
});
