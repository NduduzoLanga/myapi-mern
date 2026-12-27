import test from "node:test";
import assert from "node:assert/strict";
import { readAssessmentApiResponse } from "./assessmentApi.mjs";

test("assessment API errors with an empty body retain the HTTP status", async () => {
  await assert.rejects(
    readAssessmentApiResponse(new Response("", { status: 422 })),
    /HTTP 422/,
  );
});

test("assessment API errors with a blank error field retain the HTTP status", async () => {
  await assert.rejects(
    readAssessmentApiResponse(new Response(JSON.stringify({ error: "  " }), { status: 409 })),
    /HTTP 409/,
  );
});

test("assessment API preserves a useful server error message", async () => {
  await assert.rejects(
    readAssessmentApiResponse(new Response(JSON.stringify({ error: "The result is already finalized." }), { status: 409 })),
    /already finalized/,
  );
});
