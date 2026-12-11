const test = require("node:test");
const assert = require("node:assert/strict");
const { resolveSorrySugarCustomerId, getSorrySugarCashback } = require("../src/custom-apis/sorry-sugar/service");

const fakeStore = { slug: "sorrysugar", flitsConfig: {} };
const loadStoreFn = async () => fakeStore;

test("resolveSorrySugarCustomerId throws 400 when phone is missing", async () => {
  await assert.rejects(
    () => resolveSorrySugarCustomerId({}, fakeStore, { findCustomersFn: async () => [] }),
    (err) => err.status === 400 && /phone is required/.test(err.message)
  );
});

test("resolveSorrySugarCustomerId searches Shopify by phone and returns the single match", async () => {
  let query;
  const findCustomersFn = async (store, args) => {
    query = { store, args };
    return [{ numericId: "9391685271847", phone: "+919289641150" }];
  };

  const customerId = await resolveSorrySugarCustomerId({ phone: " +919289641150 " }, fakeStore, { findCustomersFn });
  assert.equal(customerId, "9391685271847");
  assert.equal(query.store, fakeStore);
  assert.deepEqual(query.args, { phone: "+919289641150", limit: 20 });
});

test("resolveSorrySugarCustomerId throws 404 when no customer is found", async () => {
  await assert.rejects(
    () => resolveSorrySugarCustomerId({ phone: "+919289641150" }, fakeStore, { findCustomersFn: async () => [] }),
    (err) => err.status === 404 && /No customer found/.test(err.message)
  );
});

test("resolveSorrySugarCustomerId picks the contact phone match among multiple customers", async () => {
  const findCustomersFn = async () => [
    { numericId: "9144937087271", phone: null },
    { numericId: "9033826271527", phone: "+917737128689" }
  ];

  const customerId = await resolveSorrySugarCustomerId({ phone: "+917737128689" }, fakeStore, { findCustomersFn });
  assert.equal(customerId, "9033826271527");
});

test("resolveSorrySugarCustomerId throws 409 when multiple customers match without a contact phone match", async () => {
  const findCustomersFn = async () => [
    { numericId: "1", phone: null },
    { numericId: "2", phone: "+910000000000" }
  ];

  await assert.rejects(
    () => resolveSorrySugarCustomerId({ phone: "+917737128689" }, fakeStore, { findCustomersFn }),
    (err) => err.status === 409 && /Multiple customers found/.test(err.message)
  );
});

test("resolveSorrySugarCustomerId maps Shopify errors to 502", async () => {
  const findCustomersFn = async () => {
    throw new Error("Shopify broke");
  };

  await assert.rejects(
    () => resolveSorrySugarCustomerId({ phone: "+919289641150" }, fakeStore, { findCustomersFn }),
    (err) => err.status === 502 && /Shopify broke/.test(err.message)
  );
});

test("getSorrySugarCashback returns points and credits from Flits", async () => {
  const result = await getSorrySugarCashback({ phone: "+919289641150" }, {
    loadStoreFn,
    findCustomersFn: async () => [{ numericId: "9391685271847", phone: "+919289641150" }],
    lookupFlitsCreditsFn: async (store, { shopifyCustomerId }) => {
      assert.equal(store, fakeStore);
      assert.equal(shopifyCustomerId, "9391685271847");
      return { customer: { points: "42", credits: 9 } };
    }
  });

  assert.deepEqual(result, { customerId: "9391685271847", flits_points: 42, flits_credits: 9 });
});

test("getSorrySugarCashback throws 502 when Flits payload is unusable", async () => {
  await assert.rejects(
    () => getSorrySugarCashback({ phone: "+919289641150" }, {
      loadStoreFn,
      findCustomersFn: async () => [{ numericId: "1", phone: "+919289641150" }],
      lookupFlitsCreditsFn: async () => ({ customer: null })
    }),
    (err) => err.status === 502 && /Invalid Flits response/.test(err.message)
  );
});

test("getSorrySugarCashback maps Flits request failures to 502", async () => {
  await assert.rejects(
    () => getSorrySugarCashback({ phone: "+919289641150" }, {
      loadStoreFn,
      findCustomersFn: async () => [{ numericId: "1", phone: "+919289641150" }],
      lookupFlitsCreditsFn: async () => {
        const error = new Error("timeout");
        error.response = { data: { message: "Flits down" } };
        throw error;
      }
    }),
    (err) => err.status === 502 && /Flits down/.test(err.message)
  );
});

test("getSorrySugarCashback passes through the store-not-configured error", async () => {
  await assert.rejects(
    () => getSorrySugarCashback({ phone: "+919289641150" }, {
      loadStoreFn: async () => {
        const error = new Error("Sorry Sugar store is not configured");
        error.status = 500;
        throw error;
      }
    }),
    (err) => err.status === 500 && /not configured/.test(err.message)
  );
});
