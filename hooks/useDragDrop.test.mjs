import assert from "node:assert/strict";
import test from "node:test";
import { createJiti } from "jiti";

const { hasFilePayload, hasImagePayload } = await createJiti(import.meta.url)
  .import("./useDragDrop.ts");

function transfer({ types = [], items = [], files = [] } = {}) {
  return { types, items, files };
}

test("recognizes all file drags while keeping the visual target image-only", () => {
  const pdf = transfer({
    types: ["Files"],
    items: [{ kind: "file", type: "application/pdf" }],
    files: [{ type: "application/pdf" }],
  });
  const image = transfer({
    types: ["Files"],
    items: [{ kind: "file", type: "image/png" }],
    files: [{ type: "image/png" }],
  });

  assert.equal(hasFilePayload(pdf), true);
  assert.equal(hasImagePayload(pdf), false);
  assert.equal(hasFilePayload(image), true);
  assert.equal(hasImagePayload(image), true);
});
