import type { Block, CollectionConfig } from 'payload'

// A single block type with a REQUIRED field. The whole point of the
// reproduction is that this `required` constraint (and the block's identity
// itself) is silently ignored when a row arrives without a matching
// `blockType`.
const Hero: Block = {
  slug: 'hero',
  fields: [
    {
      name: 'heading',
      type: 'text',
      required: true,
    },
  ],
}

export const Pages: CollectionConfig = {
  slug: 'pages',
  admin: {
    useAsTitle: 'title',
  },
  // Open access so the reproduction can be triggered with a plain, unauthenticated
  // `curl` (no JWT needed). This is the same code path an agent hits when it
  // POSTs content through the REST API.
  access: {
    read: () => true,
    create: () => true,
    update: () => true,
    delete: () => true,
  },
  fields: [
    {
      name: 'title',
      type: 'text',
      required: true,
    },
    {
      name: 'layout',
      type: 'blocks',
      blocks: [Hero],
    },
  ],
}
