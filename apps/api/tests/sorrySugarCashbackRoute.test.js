const test = require("node:test");
const assert = require("node:assert/strict");
const http = require("http");
const express = require("express");

function buildApp(mockCashbackHandler) {
  delete require.cache[require.resolve("../src/custom-apis/sorry-sugar/service")];
  delete require.cache[require.resolve("../src/custom-apis/sorry-sugar/routes")];

  const service = require("../src/custom-apis/sorry-sugar/service");
  service.getSorrySugarCashback = mockCashbackHandler;
  const router = require("../src/custom-apis/sorry-sugar/routes");
  const { errorHandler } = require("../src/middleware/errorHandler");

  const app = express();
  app.use(express.json());
  app.use("/api/custom-apis/sorry-sugar", router);
  app.use(errorHandler);
  return app;
}

async function requestJson(app, body) {
  const server = http.createServer(app);
  await new Promise((resolve) => server.listen(0, resolve));
  const port = server.address().port;

  try {
    const response = await fetch(`http://127.0.0.1:${port}/api/custom-apis/sorry-sugar/get-cashback`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(body)
    });
    return { status: response.status, body: await response.json() };
  } finally {
    await new Promise((resolve, reject) => server.close((err) => (err ? reject(err) : resolve())));
  }
}

function failingHandler(status, message) {
  return async () => {
    const error = new Error(message);
    error.status = status;
    throw error;
  };
}

test("POST /get-cashback returns 200 with points and credits", async () => {
  const app = buildApp(async (body) => {
    assert.deepEqual(body, { phone: "+919289641150" });
    return { customerId: "9391685271847", flits_points: 42, flits_credits: 9 };
  });

  const result = await requestJson(app, { phone: "+919289641150" });
  assert.equal(result.status, 200);
  assert.deepEqual(result.body, { customerId: "9391685271847", flits_points: 42, flits_credits: 9 });
});

for (const [status, message] of [
  [400, "phone is required"],
  [404, "No customer found"],
  [409, "Multiple customers found for this phone"],
  [502, "Invalid Flits response"]
]) {
  test(`POST /get-cashback returns ${status} when the service fails with it`, async () => {
    const app = buildApp(failingHandler(status, message));
    const result = await requestJson(app, { phone: "+919289641150" });
    assert.equal(result.status, status);
    assert.deepEqual(result.body, { error: message });
  });
}
