const test = require("node:test");
const assert = require("node:assert/strict");

process.env.TMC_FLITS_USERID ||= "tmc-user";
process.env.BBB_FLITS_USERID ||= "bbb-user";
const { parseCashbackLookup } = require("../src/custom-apis/cashbackInput");
const { getTmcCashback } = require("../src/custom-apis/the-man-company/service");
const { getBbbCashback } = require("../src/custom-apis/bbb/service");

test("parseCashbackLookup prefers customer_id, falls back to phone and validates both", () => {
  assert.deepEqual(parseCashbackLookup({ customer_id: " 582001 ", phone: "9289641150" }), { customerId: "582001", phone: "" });
  assert.deepEqual(parseCashbackLookup({ customer_id: 582001 }), { customerId: "582001", phone: "" });
  assert.deepEqual(parseCashbackLookup({ phone: " 9289641150 " }), { customerId: "", phone: "9289641150" });
  assert.deepEqual(parseCashbackLookup({ customer_id: "", phone: "9289641150" }), { customerId: "", phone: "9289641150" });

  assert.throws(() => parseCashbackLookup({}), (err) => err.status === 400 && /phone or customer_id is required/.test(err.message));
  assert.throws(() => parseCashbackLookup(undefined), (err) => err.status === 400);
  assert.throws(
    () => parseCashbackLookup({ customer_id: "gid://shopify/Customer/1" }),
    (err) => err.status === 400 && /customer_id must be a numeric/.test(err.message)
  );
});

const noShopify = {
  async post() {
    throw new Error("Shopify phone search should not run");
  }
};

function flitsReturning(expectedCustomerId) {
  return {
    async get(url) {
      assert.match(url, new RegExp(`/${expectedCustomerId}/credit/get_credit`));
      return { data: { customer: { points: 7, credits: 3 } } };
    }
  };
}

for (const [name, getCashback] of [["TMC", getTmcCashback], ["BBB", getBbbCashback]]) {
  test(`${name} get-cashback uses customer_id directly and skips the Shopify phone search`, async () => {
    const result = await getCashback({ customer_id: "582001" }, { shopify: noShopify, flits: flitsReturning("582001") });
    assert.deepEqual(result, { customerId: "582001", flits_points: 7, flits_credits: 3 });
  });

  test(`${name} get-cashback rejects a request with neither phone nor customer_id`, async () => {
    await assert.rejects(
      () => getCashback({}, { shopify: noShopify, flits: flitsReturning("x") }),
      (err) => err.status === 400 && /phone or customer_id is required/.test(err.message)
    );
  });
}
