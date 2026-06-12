# Blocks without a matching `blockType` are silently dropped instead of rejected with a validation error

## Description of the issue

When a document with a `blocks` field is created/updated through the REST API (or Local API),
any block row whose `blockType` does **not** match a configured block — including rows that omit
`blockType` entirely — is **silently discarded**. The operation returns `201 Created` / `200 OK`
with no error, and the persisted array simply does not contain the row.

This is dangerous when content is written programmatically (e.g. by an AI agent or a migration
script). A common mistake is to send the block discriminator under the wrong key, for example:

```jsonc
// WRONG — what an agent produced
{ "id": "block-wholesale-hero", "blockName": "hero-alpha", /* ...fields... */ }

// CORRECT
{ "id": "block-wholesale-hero", "blockType": "hero-alpha", /* ...fields... */ }
```

Because Payload accepts this without complaint, the caller has no signal that the data was invalid.
The result is documents with empty/missing layout content — broken pages — that look like they were
saved successfully.

The inconsistency is the core problem: when `blockType` **is** valid, the block's own field
validation runs and is enforced (a missing required field returns `400`). When `blockType` is
**missing or unknown**, all of that validation — including the requiredness of the block's fields —
is skipped, and the row is dropped without error. The "block could not be matched to a configured
block" condition is strictly worse than a normal validation failure, yet it is the only one that
does not produce an error.

### Root cause

In the `beforeChange` field hook, each block row is matched to a block config and only validated/kept
when a match is found. There is no `else` branch for the unmatched case:

`packages/payload/src/fields/hooks/beforeChange/promise.ts` (built output
`node_modules/payload/dist/fields/hooks/beforeChange/promise.js`):

```js
rows.forEach((row, rowIndex) => {
  const rowSiblingDoc = getExistingRowDoc(row, siblingDoc[field.name])
  const blockTypeToMatch = row.blockType || rowSiblingDoc.blockType
  const block =
    req.payload.blocks[blockTypeToMatch] ??
    (field.blockReferences ?? field.blocks).find(
      (curBlock) => typeof curBlock !== 'string' && curBlock.slug === blockTypeToMatch,
    )

  if (block) {
    // field traversal + validation only happens here
    promises.push(traverseFields({ /* ... fields: block.fields ... */ }))
  }
  // no `else` → an unmatched row is never validated and is dropped silently
})
```

Correspondingly, the blocks field validator filters out rows without a `blockType` before doing
anything, so a missing discriminator never registers as invalid
(`packages/payload/src/fields/validations.ts`):

```js
const allBlockSlugs = Array.isArray(value)
  ? value.map((b) => b.blockType).filter((s) => Boolean(s))
  : []
```

## Link to the code

Reproduction repository:

https://github.com/jhb-software/payload-rest-blocks-missing-blocktype

Relevant Payload source:
- `packages/payload/src/fields/hooks/beforeChange/promise.ts` — block row matching with no `else` for unmatched rows
- `packages/payload/src/fields/validations.ts` — `blocks` validator filters out rows without a `blockType`

## Reproduction Steps

1. Clone the reproduction repository and run the development server (`pnpm dev`).
2. The config defines a `pages` collection with a `layout` blocks field containing a single block
   `hero` that has a **required** `heading` text field. The collection has open access so the calls
   below need no auth.
3. **Case A — block with no `blockType` (the real-world mistake: `blockName` instead of `blockType`):**

   ```bash
   curl -i -X POST http://localhost:3000/api/pages \
     -H "Content-Type: application/json" \
     -d '{"title":"Wholesale","layout":[{"id":"block-wholesale-hero","blockName":"hero-alpha"}]}'
   ```

   - **Expected**: `400` with a validation error indicating the block is invalid / `blockType` is
     missing / the required `heading` is missing.
   - **Actual**: `201 Created`, and the block is silently dropped:

     ```json
     {
       "doc": { "title": "Wholesale", "layout": [], "id": "..." },
       "message": "Page successfully created."
     }
     ```

4. **Case B — control, valid `blockType` but missing the required `heading`:**

   ```bash
   curl -i -X POST http://localhost:3000/api/pages \
     -H "Content-Type: application/json" \
     -d '{"title":"Retail","layout":[{"id":"block-retail-hero","blockType":"hero"}]}'
   ```

   - Returns `400` as expected — proving validation *does* run when `blockType` matches:

     ```json
     {
       "errors": [
         {
           "name": "ValidationError",
           "message": "The following field is invalid: Layout > Block 1 (Hero) > Heading",
           "data": { "errors": [ { "message": "This field is required.", "path": "layout.0.heading" } ] }
         }
       ]
     }
     ```

5. **Case C — unknown `blockType` carrying real field data (data loss):**

   ```bash
   curl -i -X POST http://localhost:3000/api/pages \
     -H "Content-Type: application/json" \
     -d '{"title":"Catalog","layout":[{"blockType":"hero-alpha","heading":"Our Catalog"}]}'
   ```

   - **Expected**: `400` (unknown block type).
   - **Actual**: `201 Created`, `"layout": []` — the `"Our Catalog"` content is silently discarded.

A `GET /api/pages` afterwards confirms both invalid pages were persisted with empty layouts:

```
Catalog   -> layout: []
Wholesale -> layout: []
```

## Suggested Fix

In the `beforeChange` block traversal, when a row cannot be matched to a configured block, push a
validation error instead of silently skipping it — e.g.:

```js
if (block) {
  promises.push(traverseFields({ /* ... */ }))
} else {
  errors.push({
    message: req.t('validation:invalidBlock', { /* block label */ }),
    path: `${path}.${rowIndex}.blockType`,
  })
}
```

At minimum, a missing/unknown `blockType` on a blocks-field row should surface as a `ValidationError`
(`400`) rather than a successful response with dropped content, so that programmatic callers receive a
clear signal that the data was invalid.

## Environment Info

```
Binaries:
  Node: 22.19.0
  npm: 10.9.3
  Yarn: N/A
  pnpm: 11.5.1
Relevant Packages:
  payload: 3.85.1
  next: 16.2.6
  @payloadcms/db-mongodb: 3.85.1
  @payloadcms/graphql: 3.85.1
  @payloadcms/next/utilities: 3.85.1
  @payloadcms/richtext-lexical: 3.85.1
  @payloadcms/translations: 3.85.1
  @payloadcms/ui/shared: 3.85.1
  react: 19.2.6
  react-dom: 19.2.6
Operating System:
  Platform: darwin
  Arch: arm64
  Version: Darwin Kernel Version 24.6.0
  Available memory (MB): 24576
  Available CPU cores: 14
```
