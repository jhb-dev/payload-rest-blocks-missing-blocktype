import type { Payload } from 'payload'

// Creates a default admin user so you can log into the admin panel and inspect
// the broken documents created via the REST API. Not required to reproduce the
// bug itself (the REST calls below use open access), only for convenience.
export const seed = async (payload: Payload): Promise<void> => {
  const existing = await payload.find({
    collection: 'users',
    limit: 1,
  })

  if (existing.totalDocs > 0) {
    return
  }

  await payload.create({
    collection: 'users',
    data: {
      email: 'demo@payloadcms.com',
      password: 'demo',
    },
  })

  payload.logger.info('Seeded admin user: demo@payloadcms.com / demo')
}
