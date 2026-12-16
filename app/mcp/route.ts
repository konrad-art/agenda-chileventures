import { createMcpHandler, withMcpAuth } from 'mcp-handler'
import { verifyMcpToken } from '@/lib/mcp/auth'
import { registerAgendaTools } from '@/lib/mcp/tools'
import { RESOURCE_METADATA_PATH } from '@/lib/mcp/resource'

const handler = createMcpHandler(
  (server) => {
    registerAgendaTools(server)
  },
  { serverInfo: { name: 'agenda-chileventures', version: '0.1.0' } },
)

const authHandler = withMcpAuth(handler, verifyMcpToken, {
  required: true,
  resourceMetadataPath: RESOURCE_METADATA_PATH,
})

export { authHandler as GET, authHandler as POST, authHandler as DELETE }
