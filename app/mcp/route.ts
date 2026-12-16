import { createMcpHandler, withMcpAuth } from 'mcp-handler'
import { verifyMcpToken } from '@/lib/mcp/auth'
import { RESOURCE_METADATA_PATH } from '@/lib/mcp/resource'

const handler = createMcpHandler(
  (server) => {
    server.registerTool(
      'whoami',
      {
        title: 'Quién soy',
        description: 'Devuelve el email del administrador autenticado en la agenda de Chile Ventures.',
      },
      async (ctx) => {
        const email = ctx.http?.authInfo?.extra?.email
        return {
          content: [{ type: 'text', text: typeof email === 'string' ? email : 'desconocido' }],
        }
      },
    )
  },
  { serverInfo: { name: 'agenda-chileventures', version: '0.1.0' } },
)

const authHandler = withMcpAuth(handler, verifyMcpToken, {
  required: true,
  resourceMetadataPath: RESOURCE_METADATA_PATH,
})

export { authHandler as GET, authHandler as POST, authHandler as DELETE }
