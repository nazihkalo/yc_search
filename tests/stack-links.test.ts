import assert from "node:assert/strict";
import test from "node:test";

import { companyToken, idFromToken } from "../sites/stack/links";

test("a company's token leads back to its id, however long the id is", () => {
  for (const id of [1, 810, -638, -20741, 999_999_999, -1_197_169_242, 2_147_483_647, -2_147_483_647]) {
    assert.equal(idFromToken(companyToken({ id, name: "Notion" })), id);
  }
});

test("a token without a usable id is rejected", () => {
  for (const token of ["", "notion", "notion-", "notion-2147483648", "notion-x9999999999", "notion-12345678901"]) assert.equal(idFromToken(token), null);
});
