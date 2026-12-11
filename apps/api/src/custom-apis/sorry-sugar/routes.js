const express = require("express");
const service = require("./service");

const router = express.Router();

router.post("/get-cashback", async (req, res, next) => {
  try {
    const result = await service.getSorrySugarCashback(req.body || {});
    res.json(result);
  } catch (err) {
    next(err);
  }
});

module.exports = router;
