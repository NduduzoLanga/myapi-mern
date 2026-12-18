import test from "node:test";
import assert from "node:assert/strict";
import { getPrimaryChoiceApplicationId } from "./primaryChoice.js";

const group = [
  { id: "app-a", applicantUid: "learner-1" },
  { id: "app-b", applicantUid: "learner-1" },
];

test("linked application cards resolve primary choice to the shared assessment owner", () => {
  assert.equal(
    getPrimaryChoiceApplicationId(group[1], [group[0]], group[0].id),
    "app-a",
  );
});

test("admin session application is the stable fallback when no assessment marker exists", () => {
  assert.equal(
    getPrimaryChoiceApplicationId(group[1], [group[0]], "", group[0].id),
    "app-a",
  );
});

test("does not resolve a primary-choice document through an unclaimed sibling", () => {
  const unclaimedSibling = { id: "app-a", applicantUid: null };
  assert.equal(
    getPrimaryChoiceApplicationId(group[1], [unclaimedSibling], unclaimedSibling.id),
    "app-b",
  );
});
