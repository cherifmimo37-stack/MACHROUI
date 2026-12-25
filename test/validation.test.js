const test = require("node:test");
const assert = require("node:assert/strict");
const { cleanText, normalizePhone, validateRegistration } = require("../utils/validation");

test("cleanText normalizes whitespace and removes control characters", () => {
  assert.equal(cleanText("  مشروع\n\t  جديد\u0000 ", 40), "مشروع جديد");
});

test("normalizePhone accepts valid Algerian mobile formats", () => {
  assert.equal(normalizePhone("0550 123 456"), "0550123456");
  assert.equal(normalizePhone("+213550123456"), "0550123456");
  assert.equal(normalizePhone("00213550123456"), "0550123456");
});

test("normalizePhone rejects invalid and landline numbers", () => {
  assert.equal(normalizePhone("021123456"), "");
  assert.equal(normalizePhone("055012345"), "");
  assert.equal(normalizePhone("05501234567"), "");
});

test("validateRegistration accepts complete seller data", () => {
  const result = validateRegistration({
    fullName: "محمد أمين",
    projectName: "حلويات الأمل",
    phone: "0550123456",
    wilaya: "الشلف",
    commune: "الشلف",
    category: "food",
    password: "StrongPass123"
  });
  assert.equal(result.valid, true);
  assert.equal(result.data.phone, "0550123456");
});

test("validateRegistration rejects weak or incomplete data", () => {
  const result = validateRegistration({
    fullName: "م",
    projectName: "",
    phone: "123",
    wilaya: "",
    commune: "",
    category: "",
    password: "123"
  });
  assert.equal(result.valid, false);
  assert.ok(result.message);
});
